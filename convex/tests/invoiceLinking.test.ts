// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));

async function seed() {
    const t = setup();
    const adminToken = await makeAdmin(t, ["invoices", "orders", "delete"]);
    const productId = await t.run(async (ctx) =>
        await ctx.db.insert("products", {
            name: "Tee", category: "Apparel", price: 5000, rating: 5, badge: "", image: "x",
            colors: [], sizes: [], collection: "c", description: "d", stock: 100, isActive: true,
        } as any),
    );
    const { id, code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
    return { t, adminToken, productId: productId as string, invoiceId: id, code };
}

let counter = 0;
async function insertOrder(t: any, status: string, extra: Record<string, unknown> = {}) {
    counter++;
    return await t.run(async (ctx: any) =>
        await ctx.db.insert("orders", {
            orderId: `ORD-T${counter}`,
            customer: { name: "Aminata Diop", phone: "770000000", location: "DAUST Campus" },
            items: [{ productId: "p", name: "Tee", qty: 2, price: 5000 }],
            subtotal: 10000, logoFees: 0, deliveryFee: 0, total: 10000,
            paymentMethod: "naboopay", status,
            statusHistory: [{ status, timestamp: 1 }],
            createdAt: 1, referralTracked: false,
            ...extra,
        }),
    );
}
const getOrder = (t: any, id: any) => t.run((ctx: any) => ctx.db.get(id));

afterEach(() => vi.useRealTimers());

describe("linkOrders", () => {
    it("accepts Expired/Pending Payment/Failed and refuses Paid or already linked orders", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const a = await insertOrder(t, "Pending Payment", { naboopayOrderId: "nb1" });
        const b = await insertOrder(t, "Expired");
        const c = await insertOrder(t, "Failed");
        const paid = await insertOrder(t, "Paid");
        const res = await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a, b, c] });
        expect(res).toEqual({ linked: 3 });
        expect(await getOrder(t, a)).toMatchObject({ status: "Invoiced", preInvoiceStatus: "Pending Payment", invoiceSource: "manual", invoiceId });
        expect((await getOrder(t, b)).preInvoiceStatus).toBe("Expired");
        expect((await getOrder(t, a)).statusHistory.at(-1).status).toBe("Invoiced");

        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [paid] })).rejects.toThrow(/ORD-T4/);
        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a] })).rejects.toThrow(/ORD-T1/);
        // whole call is atomic: a good order alongside a bad one is not linked
        const d = await insertOrder(t, "Failed");
        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [d, paid] })).rejects.toThrow();
        expect((await getOrder(t, d)).status).toBe("Failed");
    });

    it("requires an open invoice", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const a = await insertOrder(t, "Expired");
        await t.mutation(api.invoices.close, { adminToken, id: invoiceId });
        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a] })).rejects.toThrow();
    });
});

describe("removeOrder and cancel", () => {
    it("removeOrder restores a manual order's previous status and cancels a code order", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const m = await insertOrder(t, "Expired");
        const c = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code", paymentMethod: "invoice" });
        await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [m] });
        await t.mutation(api.invoices.removeOrder, { adminToken, invoiceId, orderId: m });
        await t.mutation(api.invoices.removeOrder, { adminToken, invoiceId, orderId: c });
        const mo = await getOrder(t, m);
        expect(mo.status).toBe("Expired");
        expect(mo.invoiceId).toBeUndefined();
        expect(mo.invoiceSource).toBeUndefined();
        expect(mo.preInvoiceStatus).toBeUndefined();
        const co = await getOrder(t, c);
        expect(co.status).toBe("Cancelled");
        expect(co.invoiceId).toBeUndefined();
        const audits = await t.run((ctx: any) => ctx.db.query("auditLogs").collect());
        expect(audits.filter((a: any) => a.action === "invoice.remove_order")).toHaveLength(2);
    });

    it("removeOrder refuses a paid invoice", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const c = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await t.run((ctx: any) => ctx.db.patch(invoiceId, { status: "paid" }));
        await expect(t.mutation(api.invoices.removeOrder, { adminToken, invoiceId, orderId: c })).rejects.toThrow();
    });

    it("cancel unlinks every order using the same rules", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const m = await insertOrder(t, "Failed");
        const c = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [m] });
        await t.mutation(api.invoices.cancel, { adminToken, id: invoiceId });
        expect((await t.run((ctx: any) => ctx.db.get(invoiceId))).status).toBe("cancelled");
        expect((await t.run((ctx: any) => ctx.db.get(invoiceId))).cancelledAt).toBeTypeOf("number");
        expect((await getOrder(t, m)).status).toBe("Failed");
        expect((await getOrder(t, m)).invoiceId).toBeUndefined();
        expect((await getOrder(t, c)).status).toBe("Cancelled");
        const audit = (await t.run((ctx: any) => ctx.db.query("auditLogs").collect())).find((a: any) => a.action === "invoice.cancel");
        expect(audit.details).toContain("ORD-T");
        await expect(t.mutation(api.invoices.cancel, { adminToken, id: invoiceId })).rejects.toThrow();
    });
});

describe("guards", () => {
    it("updateStatus to Processing is refused while the invoice is unpaid and allowed after paid", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const o = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await expect(t.mutation(api.orders.updateStatus, { adminToken, id: o, status: "Processing" }))
            .rejects.toThrow(/This order belongs to invoice INV-\d{4}-\d{4}; change it from the invoice\./);
        await t.run((ctx: any) => ctx.db.patch(invoiceId, { status: "paid" }));
        await t.mutation(api.orders.updateStatus, { adminToken, id: o, status: "Processing" });
        expect((await getOrder(t, o)).status).toBe("Processing");
        await expect(t.mutation(api.orders.updateStatus, { adminToken, id: o, status: "Cancelled" })).rejects.toThrow();
    });

    it("bulkUpdateStatus refuses the whole batch if any order is locked", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const free = await insertOrder(t, "Paid");
        const locked = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await expect(t.mutation(api.orders.bulkUpdateStatus, { adminToken, ids: [free, locked], status: "Processing" })).rejects.toThrow();
        expect((await getOrder(t, free)).status).toBe("Paid");
    });

    it("toggleGift and deleteOrder are refused on linked orders; clearAllOrders keeps them", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const locked = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        const free = await insertOrder(t, "Paid");
        await expect(t.mutation(api.orders.toggleGift, { adminToken, id: locked, isGift: true })).rejects.toThrow();
        await expect(t.mutation(api.orders.deleteOrder, { adminToken, id: locked })).rejects.toThrow();
        await t.mutation(api.orders.clearAllOrders, { adminToken });
        expect(await getOrder(t, locked)).not.toBeNull();
        expect(await getOrder(t, free)).toBeNull();
        const audit = (await t.run((ctx: any) => ctx.db.query("auditLogs").collect())).find((a: any) => a.action === "order.clear_all");
        expect(audit.details).toContain("1 linked orders kept");
    });

    it("updateOrderItems keeps logo fees in the total", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const o = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code", deliveryFee: 1000, total: 11000 });
        const item = { productId: "p", name: "Tee", qty: 2, price: 5000, frontLogo: "Logo A", backLogo: "Logo B", sideLogo: "Logo C" };
        await t.mutation(api.orders.updateOrderItems, { adminToken, id: o, items: [item] });
        const after = await getOrder(t, o);
        expect(after.logoFees).toBe(1000);
        expect(after.total).toBe(10000 + 1000 + 1000);
        // paid invoice refuses item edits
        await t.run((ctx: any) => ctx.db.patch(invoiceId, { status: "paid" }));
        await expect(t.mutation(api.orders.updateOrderItems, { adminToken, id: o, items: [item] })).rejects.toThrow();
    });
});

describe("webhook", () => {
    it("webhook paid for a linked order on an unpaid invoice unlinks it and marks it Paid", async () => {
        const { t, invoiceId } = await seed();
        const o = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "manual", preInvoiceStatus: "Pending Payment", naboopayOrderId: "nb9" });
        await t.mutation(internal.orders.updateByNabooPayId, { naboopayOrderId: "nb9", status: "paid" });
        const after = await getOrder(t, o);
        expect(after.status).toBe("Paid");
        expect(after.invoiceId).toBeUndefined();
        expect(after.referralTracked).toBe(true);
        const audits = await t.run((ctx: any) => ctx.db.query("auditLogs").collect());
        expect(audits.some((a: any) => a.action === "invoice.order_paid_directly")).toBe(true);
    });

    it("ignores non-paid statuses for a linked order", async () => {
        const { t, invoiceId } = await seed();
        const o = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "manual", naboopayOrderId: "nb8" });
        await t.mutation(internal.orders.updateByNabooPayId, { naboopayOrderId: "nb8", status: "cancelled" });
        expect((await getOrder(t, o)).status).toBe("Invoiced");
    });

    it("webhook paid after the invoice is paid keeps the order and logs paid_twice", async () => {
        const { t, invoiceId } = await seed();
        const o = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "manual", naboopayOrderId: "nb7" });
        await t.run((ctx: any) => ctx.db.patch(invoiceId, { status: "paid" }));
        await t.mutation(internal.orders.updateByNabooPayId, { naboopayOrderId: "nb7", status: "paid" });
        const after = await getOrder(t, o);
        expect(after.status).toBe("Invoiced");
        expect(after.invoiceId).toBe(invoiceId);
        const audit = (await t.run((ctx: any) => ctx.db.query("auditLogs").collect())).find((a: any) => a.action === "invoice.paid_twice");
        expect(audit.details).toContain("refund the member");
    });
});

describe("placeOrder code check", () => {
    it("an invalid code is refused through checkout and counts toward the rate limit", async () => {
        const { t, productId } = await seed();
        await expect(t.action(api.checkout.placeOrder, {
            customer: { name: "Aminata Diop", phone: "771234567", location: "DAUST Campus" },
            items: [{ productId, qty: 1 }],
            invoiceCode: "ZZZZZZ",
        })).rejects.toThrow("This group order code isn't valid.");
        const row = await t.run((ctx: any) => ctx.db.query("invoiceCodeAttempts").first());
        expect(row.failures).toBe(1);
    });
});
