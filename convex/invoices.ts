import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { getActorInfo, logAudit, requirePermission, verifyAnyPermission } from "./auth";
import { checkoutItemValidator, generateOrderId, priceCheckoutItems, runPostPaymentHooks } from "./orders";
import { computeTotals } from "./pricing";
import { computeInvoice, formatInvoiceNumber, generateInvoiceCode, normalizeCode } from "./invoiceMath";

const DAY_MS = 86400000;
const EDITABLE = ["open", "issued"];

const adjustmentValidator = v.object({
    id: v.string(),
    label: v.string(),
    kind: v.union(v.literal("discount"), v.literal("fee")),
    mode: v.union(v.literal("fixed"), v.literal("percent")),
    value: v.number(),
});

function cleanEntityName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
        throw new ConvexError("Entity name must be 2-100 characters.");
    }
    return trimmed;
}

function assertMaxLength(value: string | undefined, max: number, label: string) {
    if (value !== undefined && value.length > max) throw new ConvexError(`${label} must be at most ${max} characters.`);
}

function cleanEntity(entity: { name: string; contactName?: string; phone?: string; email?: string }) {
    assertMaxLength(entity.contactName, 100, "Contact name");
    assertMaxLength(entity.phone, 100, "Phone");
    assertMaxLength(entity.email, 200, "Email");
    return { ...entity, name: cleanEntityName(entity.name) };
}

const NOTES_MAX = 1000;

function countItems(orders: any[]): number {
    return orders.reduce((sum, o) => sum + o.items.reduce((s: number, i: any) => s + i.qty, 0), 0);
}

// Shared by close, the hourly cron and the pay/cancel flows: open -> issued.
export async function issueInvoice(ctx: any, invoice: any, now: number) {
    const patch: Record<string, number> = { issuedAt: now };
    if (invoice.dueDate === undefined) patch.dueDate = now + 14 * DAY_MS;
    await ctx.db.patch(invoice._id, { status: "issued", ...patch });
}

function assertValidMaxItems(maxItems: number | null | undefined) {
    if (maxItems !== undefined && maxItems !== null && (!Number.isInteger(maxItems) || maxItems < 1)) {
        throw new ConvexError("Max items must be a positive whole number.");
    }
}

const CODE_INVALID = "This group order code isn't valid.";
const CODE_CLOSED = "This group order is closed.";
const CODE_LOCKED = "Too many attempts. Please try again later.";
const MAX_CODE_FAILURES = 50;
const ATTEMPT_WINDOW_MS = 60 * 60 * 1000;

// Looks a code up and records failures against one global hourly counter (there is no
// client IP in a mutation). Returns the error instead of throwing so a caller that
// wants the failure count to persist can commit the write.
async function lookupOpenInvoice(ctx: any, rawCode: string, now: number) {
    const row = await ctx.db.query("invoiceCodeAttempts").first();
    const windowActive = row && now - row.windowStart < ATTEMPT_WINDOW_MS;
    if (windowActive && row.failures >= MAX_CODE_FAILURES) {
        return { error: CODE_LOCKED } as const;
    }

    const invoice = await ctx.db
        .query("invoices")
        .withIndex("by_code", (q: any) => q.eq("code", normalizeCode(rawCode)))
        .first();
    let error: string | null = null;
    if (!invoice) error = CODE_INVALID;
    else if (invoice.status !== "open" || (invoice.closesAt !== undefined && invoice.closesAt < now)) error = CODE_CLOSED;
    if (!error) return { invoice } as const;

    if (!row) await ctx.db.insert("invoiceCodeAttempts", { windowStart: now, failures: 1 });
    else if (windowActive) await ctx.db.patch(row._id, { failures: row.failures + 1 });
    else await ctx.db.patch(row._id, { windowStart: now, failures: 1 });
    return { error } as const;
}

// Throws the same errors as checkCode. The failure count is rolled back with the
// thrown error, which is acceptable: the order is rejected anyway.
export async function findOpenInvoiceByCode(ctx: any, rawCode: string, now: number) {
    const res = await lookupOpenInvoice(ctx, rawCode, now);
    if ("error" in res) throw new ConvexError(res.error);
    return res.invoice;
}

export const checkCode = mutation({
    args: { code: v.string() },
    handler: async (ctx, args): Promise<{ entityName: string } | { error: string }> => {
        const res = await lookupOpenInvoice(ctx, args.code, Date.now());
        if ("error" in res) return { error: res.error };
        return { entityName: res.invoice.entity.name };
    },
});

async function loadOrders(ctx: any, invoiceId: any) {
    return await ctx.db.query("orders").withIndex("by_invoice", (q: any) => q.eq("invoiceId", invoiceId)).collect();
}

export const create = mutation({
    args: {
        adminToken: v.string(),
        entity: v.object({
            name: v.string(),
            contactName: v.optional(v.string()),
            phone: v.optional(v.string()),
            email: v.optional(v.string()),
        }),
        maxItems: v.optional(v.number()),
        closesAt: v.optional(v.number()),
        dueDate: v.optional(v.number()),
        notes: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        assertValidMaxItems(args.maxItems);
        assertMaxLength(args.notes, NOTES_MAX, "Notes");
        const entity = cleanEntity(args.entity);
        const now = Date.now();

        let code = "";
        for (let attempt = 0; attempt < 10; attempt++) {
            const candidate = generateInvoiceCode(crypto.getRandomValues(new Uint8Array(6)));
            const clash = await ctx.db.query("invoices").withIndex("by_code", (q) => q.eq("code", candidate)).first();
            if (!clash) {
                code = candidate;
                break;
            }
        }
        if (!code) throw new ConvexError("Could not generate a unique invoice code. Try again.");

        const year = new Date(now).getUTCFullYear();
        const prefix = `INV-${year}-`;
        const last = await ctx.db
            .query("invoices")
            .withIndex("by_number", (q) => q.gte("number", prefix).lt("number", `INV-${year + 1}-`))
            .order("desc")
            .first();
        const seq = last ? parseInt(last.number.slice(prefix.length), 10) + 1 : 1;
        const number = formatInvoiceNumber(year, seq);

        const { actor } = await getActorInfo(ctx, args.adminToken);
        const id = await ctx.db.insert("invoices", {
            number,
            code,
            status: "open",
            entity,
            adjustments: [],
            maxItems: args.maxItems,
            closesAt: args.closesAt,
            dueDate: args.dueDate,
            notes: args.notes,
            createdAt: now,
            createdBy: actor,
        });
        await logAudit(ctx, args.adminToken, "invoice.create", number, `Created for "${entity.name}"`);
        return { id, number, code };
    },
});

export const update = mutation({
    args: {
        adminToken: v.string(),
        id: v.id("invoices"),
        entity: v.optional(v.object({
            name: v.string(),
            contactName: v.optional(v.string()),
            phone: v.optional(v.string()),
            email: v.optional(v.string()),
        })),
        // null clears the field.
        maxItems: v.optional(v.union(v.number(), v.null())),
        closesAt: v.optional(v.union(v.number(), v.null())),
        dueDate: v.optional(v.number()),
        notes: v.optional(v.string()),
        adjustments: v.optional(v.array(adjustmentValidator)),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (!EDITABLE.includes(invoice.status)) throw new ConvexError(`A ${invoice.status} invoice can no longer be edited.`);
        assertValidMaxItems(args.maxItems);

        const patch: Record<string, unknown> = {};
        assertMaxLength(args.notes, NOTES_MAX, "Notes");
        if (args.entity) patch.entity = cleanEntity(args.entity);
        if (args.maxItems !== undefined) patch.maxItems = args.maxItems === null ? undefined : args.maxItems;
        if (args.closesAt !== undefined) patch.closesAt = args.closesAt === null ? undefined : args.closesAt;
        if (args.dueDate !== undefined) patch.dueDate = args.dueDate;
        if (args.notes !== undefined) patch.notes = args.notes;
        if (args.adjustments) {
            patch.adjustments = args.adjustments.map((a) => {
                const label = a.label.trim();
                if (label.length < 1 || label.length > 60) throw new ConvexError("Adjustment label must be 1-60 characters.");
                if (!Number.isInteger(a.value) || a.value < 0) throw new ConvexError("Adjustment value must be a non-negative whole number.");
                if (a.mode === "percent" && a.value > 100) throw new ConvexError("A percent adjustment cannot exceed 100.");
                return { ...a, label };
            });
        }
        await ctx.db.patch(args.id, patch);
        await logAudit(ctx, args.adminToken, "invoice.update", invoice.number, `Updated: ${Object.keys(patch).join(", ") || "nothing"}`);
        // Lowering the limit to or below what is already ordered closes the group, as
        // createOrder does when the limit is reached.
        const maxItems = patch.maxItems as number | undefined;
        if (invoice.status === "open" && maxItems !== undefined && countItems(await loadOrders(ctx, args.id)) >= maxItems) {
            await issueInvoice(ctx, { ...invoice, ...patch }, Date.now());
            await logAudit(ctx, args.adminToken, "invoice.close", invoice.number, "Item limit reached");
        }
    },
});

export const close = mutation({
    args: { adminToken: v.string(), id: v.id("invoices") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (invoice.status !== "open") throw new ConvexError("Only an open invoice can be closed.");
        await issueInvoice(ctx, invoice, Date.now());
        await logAudit(ctx, args.adminToken, "invoice.close", invoice.number);
    },
});

export const reopen = mutation({
    args: { adminToken: v.string(), id: v.id("invoices") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (invoice.status !== "issued") throw new ConvexError("Only an issued invoice can be reopened.");
        await ctx.db.patch(args.id, { status: "open" });
        await logAudit(ctx, args.adminToken, "invoice.reopen", invoice.number);
    },
});

const LINKABLE = ["Pending Payment", "Expired", "Failed"];

// Detaches an order from its invoice: code orders are cancelled, manual orders go back
// to the status they had before they were linked.
async function unlinkOrder(ctx: any, order: any, now: number) {
    const restored = order.invoiceSource === "manual" && order.preInvoiceStatus ? order.preInvoiceStatus : "Cancelled";
    await ctx.db.patch(order._id, {
        status: restored,
        statusHistory: [...(order.statusHistory ?? []), { status: restored, timestamp: now }],
        invoiceId: undefined,
        invoiceSource: undefined,
        preInvoiceStatus: undefined,
    });
}

export const linkOrders = mutation({
    args: { adminToken: v.string(), invoiceId: v.id("invoices"), orderIds: v.array(v.id("orders")) },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.invoiceId);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (invoice.status !== "open") throw new ConvexError("Orders can only be added to an open invoice.");

        const orders = [];
        for (const id of new Set(args.orderIds)) {
            const order = await ctx.db.get(id);
            if (!order) throw new ConvexError("Order not found.");
            if (order.invoiceId) throw new ConvexError(`Order ${order.orderId} is already on an invoice.`);
            if (order.isGift) throw new ConvexError(`Order ${order.orderId} is a gift order and cannot be added to an invoice.`);
            if (!LINKABLE.includes(order.status)) {
                throw new ConvexError(`Order ${order.orderId} is ${order.status}; only Pending Payment, Expired or Failed orders can be added.`);
            }
            orders.push(order);
        }

        if (invoice.maxItems !== undefined) {
            const total = countItems(await loadOrders(ctx, args.invoiceId)) + countItems(orders);
            if (total > invoice.maxItems) {
                throw new ConvexError(`Adding these orders would exceed the invoice's item limit of ${invoice.maxItems}.`);
            }
        }

        const now = Date.now();
        for (const order of orders) {
            await ctx.db.patch(order._id, {
                preInvoiceStatus: order.status,
                invoiceSource: "manual",
                invoiceId: args.invoiceId,
                status: "Invoiced",
                statusHistory: [...(order.statusHistory ?? []), { status: "Invoiced", timestamp: now }],
            });
            if (order.naboopayOrderId) {
                await ctx.scheduler.runAfter(0, internal.naboopay.deleteTransactionInternal, { naboopayOrderId: order.naboopayOrderId });
            }
            await logAudit(ctx, args.adminToken, "invoice.add_order", invoice.number, `Added ${order.orderId}`);
        }
        if (invoice.maxItems !== undefined && countItems(await loadOrders(ctx, args.invoiceId)) === invoice.maxItems) {
            await issueInvoice(ctx, invoice, now);
        }
        return { linked: orders.length };
    },
});

// Adds items straight to an invoice (e.g. "+5 black hoodies, size M") without a member
// placing an order. They are stored as one admin-created order on the invoice, priced on
// the server like a checkout, so the invoice, packing slips and profit all include them.
export const addItems = mutation({
    args: {
        adminToken: v.string(),
        invoiceId: v.id("invoices"),
        items: v.array(checkoutItemValidator),
        label: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.invoiceId);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (!EDITABLE.includes(invoice.status)) {
            throw new ConvexError(`Items cannot be added to a ${invoice.status} invoice.`);
        }
        if (args.items.length === 0 || args.items.length > 50) {
            throw new ConvexError("Add between 1 and 50 lines at a time.");
        }
        const label = args.label?.trim() || invoice.entity.name;
        assertMaxLength(label, 100, "Label");

        const priced = await priceCheckoutItems(ctx, args.items);
        const addedQty = priced.reduce((sum, p) => sum + p.stored.qty, 0);
        const linkedQty = countItems(await loadOrders(ctx, args.invoiceId));
        if (invoice.maxItems !== undefined && linkedQty + addedQty > invoice.maxItems) {
            throw new ConvexError(
                `Adding ${addedQty} items would exceed the invoice's item limit of ${invoice.maxItems}. Raise the limit in the invoice settings first.`,
            );
        }

        // Delivery for the group is charged through the invoice's adjustments, not per order.
        const totals = computeTotals(
            priced.map((p) => ({ name: p.stored.name, price: p.stored.price, qty: p.stored.qty, logoFeePerUnit: p.logoFeePerUnit })),
            0,
            0,
            0,
        );
        const orderId = generateOrderId();
        const now = Date.now();
        await ctx.db.insert("orders", {
            orderId,
            customer: { name: label, phone: invoice.entity.phone ?? "", location: "Group order" },
            items: priced.map((p) => p.stored),
            subtotal: totals.subtotal,
            logoFees: totals.logoFees,
            deliveryFee: 0,
            total: totals.total,
            paymentMethod: "invoice",
            status: "Invoiced",
            statusHistory: [{ status: "Invoiced", timestamp: now }],
            createdAt: now,
            referralTracked: false,
            invoiceId: invoice._id,
            invoiceSource: "admin",
        });
        await logAudit(
            ctx,
            args.adminToken,
            "invoice.add_items",
            invoice.number,
            priced.map((p) => `${p.stored.qty}x ${p.stored.name}`).join(", ").slice(0, 300),
        );
        if (invoice.status === "open" && invoice.maxItems !== undefined && linkedQty + addedQty === invoice.maxItems) {
            await issueInvoice(ctx, invoice, now);
        }
        return { orderId, added: addedQty };
    },
});

export const removeOrder = mutation({
    args: { adminToken: v.string(), invoiceId: v.id("invoices"), orderId: v.id("orders") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.invoiceId);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (!EDITABLE.includes(invoice.status)) throw new ConvexError(`Orders cannot be removed from a ${invoice.status} invoice.`);
        const order = await ctx.db.get(args.orderId);
        if (!order || order.invoiceId !== args.invoiceId) throw new ConvexError("This order is not on the invoice.");
        await unlinkOrder(ctx, order, Date.now());
        await logAudit(ctx, args.adminToken, "invoice.remove_order", invoice.number, `Removed ${order.orderId}`);
    },
});

export const cancel = mutation({
    args: { adminToken: v.string(), id: v.id("invoices") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (!EDITABLE.includes(invoice.status)) throw new ConvexError(`A ${invoice.status} invoice cannot be cancelled.`);
        const now = Date.now();
        const orders = await loadOrders(ctx, args.id);
        for (const order of orders) await unlinkOrder(ctx, order, now);
        await ctx.db.patch(args.id, { status: "cancelled", cancelledAt: now });
        await logAudit(ctx, args.adminToken, "invoice.cancel", invoice.number, `Orders released: ${orders.map((o: any) => o.orderId).join(", ") || "none"}`);
    },
});

export const markPaid = mutation({
    args: { adminToken: v.string(), id: v.id("invoices") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) throw new ConvexError("Invoice not found.");
        if (!EDITABLE.includes(invoice.status)) throw new ConvexError(`A ${invoice.status} invoice cannot be marked as paid.`);
        const orders = await loadOrders(ctx, args.id);
        if (orders.length === 0) throw new ConvexError("Add at least one order first.");
        const summary = computeInvoice(orders, invoice.adjustments);
        if (summary.total <= 0) throw new ConvexError("The invoice total must be greater than zero.");

        const now = Date.now();
        if (invoice.status === "open") await issueInvoice(ctx, invoice, now);
        for (const order of orders) {
            if (order.status !== "Invoiced") continue;
            await ctx.db.patch(order._id, {
                status: "Paid",
                statusHistory: [...(order.statusHistory ?? []), { status: "Paid", timestamp: now }],
            });
            await runPostPaymentHooks(ctx, order);
        }
        await ctx.db.patch(args.id, {
            status: "paid",
            paidAt: now,
            paidSnapshot: { ordersTotal: summary.ordersTotal, adjustmentsTotal: summary.adjustmentsTotal, total: summary.total },
        });
        await logAudit(ctx, args.adminToken, "invoice.paid", invoice.number, `Total ${summary.total}`);
    },
});

export const dashboardSummary = query({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "dashboard");
        const paid: { paidAt: number; adjustmentsTotal: number }[] = [];
        for (const inv of await ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "paid")).collect()) {
            if (inv.paidAt === undefined || !inv.paidSnapshot) continue;
            paid.push({ paidAt: inv.paidAt, adjustmentsTotal: inv.paidSnapshot.adjustmentsTotal });
        }
        const unpaidInvoiceIds: string[] = [];
        for (const status of EDITABLE) {
            for (const inv of await ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", status as any)).collect()) {
                unpaidInvoiceIds.push(inv._id);
            }
        }
        return { paid, unpaidInvoiceIds };
    },
});

export const list = query({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices", "orders");
        // The group code is only for people who manage invoices (Uniwear can view, not share).
        const showCode = await verifyAnyPermission(ctx, args.adminToken, ["invoices"]);
        const invoices = await ctx.db.query("invoices").order("desc").collect();
        return await Promise.all(invoices.map(async (inv) => {
            const orders = await loadOrders(ctx, inv._id);
            const summary = computeInvoice(orders, inv.adjustments);
            return {
                _id: inv._id,
                number: inv.number,
                entity: inv.entity,
                status: inv.status,
                ...(showCode ? { code: inv.code } : {}),
                createdAt: inv.createdAt,
                orderCount: orders.length,
                itemCount: summary.itemCount,
                total: summary.total,
            };
        }));
    },
});

export const get = query({
    args: { adminToken: v.string(), id: v.id("invoices") },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "invoices", "orders");
        const invoice = await ctx.db.get(args.id);
        if (!invoice) return null;
        const orders = await loadOrders(ctx, args.id);
        const summary = computeInvoice(orders, invoice.adjustments);
        const hasInvoices = await verifyAnyPermission(ctx, args.adminToken, ["invoices"]);
        const canEdit = hasInvoices && EDITABLE.includes(invoice.status);

        let costLines: { qty: number; unitCost: number | null }[] | null = null;
        if (hasInvoices) {
            const productCost = new Map<string, number | null>();
            const unitCostOf = async (rawId: string | undefined): Promise<number | null> => {
                if (!rawId) return null;
                const cached = productCost.get(rawId);
                if (cached !== undefined) return cached;
                let cost: number | null = null;
                const productId = ctx.db.normalizeId("products", rawId);
                const setId = productId ? null : ctx.db.normalizeId("productSets", rawId);
                if (productId) {
                    const product = await ctx.db.get(productId);
                    cost = product?.buyingPrice ?? null;
                } else if (setId) {
                    const set = await ctx.db.get(setId);
                    if (set && set.products.length > 0) {
                        let sum = 0;
                        for (const part of set.products) {
                            const product = await ctx.db.get(part.productId);
                            if (product?.buyingPrice == null) {
                                sum = NaN;
                                break;
                            }
                            sum += product.buyingPrice * part.quantity;
                        }
                        cost = Number.isNaN(sum) ? null : sum;
                    }
                }
                productCost.set(rawId, cost);
                return cost;
            };
            costLines = [];
            for (const order of orders) {
                for (const item of order.items) {
                    costLines.push({ qty: item.qty, unitCost: await unitCostOf(item.productId) });
                }
            }
        }
        const { code: _code, ...rest } = invoice;
        return { invoice: hasInvoices ? invoice : rest, orders, summary, costLines, canEdit };
    },
});

export const closeExpiredInvoices = internalMutation({
    args: {},
    handler: async (ctx) => {
        const now = Date.now();
        const open = await ctx.db.query("invoices").withIndex("by_status", (q) => q.eq("status", "open")).collect();
        let count = 0;
        for (const invoice of open) {
            if (invoice.closesAt !== undefined && invoice.closesAt < now) {
                await issueInvoice(ctx, invoice, now);
                count++;
            }
        }
        return count;
    },
});
