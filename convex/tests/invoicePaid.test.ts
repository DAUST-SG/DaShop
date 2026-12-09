// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));

async function seed(perms = ["invoices", "orders", "dashboard"]) {
    const t = setup();
    const adminToken = await makeAdmin(t, perms);
    const { id } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
    return { t, adminToken, invoiceId: id };
}

let counter = 0;
async function insertOrder(t: any, status: string, extra: Record<string, unknown> = {}) {
    counter++;
    return await t.run(async (ctx: any) =>
        await ctx.db.insert("orders", {
            orderId: `ORD-P${counter}`,
            customer: { name: "Aminata Diop", phone: "770000000", location: "DAUST Campus" },
            items: [{ productId: "p", name: "Tee", qty: 2, price: 5000 }],
            subtotal: 10000, logoFees: 0, deliveryFee: 0, total: 10000,
            paymentMethod: "invoice", status,
            statusHistory: [{ status, timestamp: 1 }],
            createdAt: 1, referralTracked: false,
            ...extra,
        }),
    );
}
const getOrder = (t: any, id: any) => t.run((ctx: any) => ctx.db.get(id));
const getInvoice = (t: any, id: any) => t.run((ctx: any) => ctx.db.get(id));

describe("markPaid", () => {
    it("promotes Invoiced orders, snapshots totals and is idempotent-safe", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const a = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await t.mutation(api.invoices.update, {
            adminToken, id: invoiceId,
            adjustments: [{ id: "a1", label: "Fee", kind: "fee", mode: "fixed", value: 500 }],
        });
        await t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId });

        const order = await getOrder(t, a);
        expect(order.status).toBe("Paid");
        expect(order.statusHistory.at(-1).status).toBe("Paid");
        expect(order.referralTracked).toBe(true);
        const inv = await getInvoice(t, invoiceId);
        expect(inv.status).toBe("paid");
        expect(inv.issuedAt).toBeTypeOf("number");
        expect(inv.paidAt).toBeTypeOf("number");
        expect(inv.paidSnapshot).toEqual({ ordersTotal: 10000, adjustmentsTotal: 500, total: 10500 });
        const audit = await t.run((ctx: any) => ctx.db.query("auditLogs").collect());
        expect(audit.some((l: any) => l.action === "invoice.paid")).toBe(true);

        const got = await t.query(api.invoices.get, { adminToken, id: invoiceId });
        expect(got!.canEdit).toBe(false);
        await expect(t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId })).rejects.toThrow();
    });

    it("markPaid refuses an empty invoice and a non-positive total", async () => {
        const { t, adminToken, invoiceId } = await seed();
        await expect(t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId })).rejects.toThrow(/Add at least one order first/);
        await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await t.mutation(api.invoices.update, {
            adminToken, id: invoiceId,
            adjustments: [{ id: "d", label: "All free", kind: "discount", mode: "percent", value: 100 }],
        });
        await expect(t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId })).rejects.toThrow();
        expect((await getInvoice(t, invoiceId)).status).toBe("open");
    });

    it("markPaid runs referral tracking for a manually linked order with a referral code", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const referrer = await t.run((ctx: any) =>
            ctx.db.insert("users", {
                name: "R", email: "r@x.com", passwordHash: "x", referral_code: "REFCODE1",
                referral_count: 0, coupon_percent: 0, coupon_used: false,
            }),
        );
        const a = await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "manual", preInvoiceStatus: "Expired", referralCode: "REFCODE1" });
        await t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId });
        expect((await getOrder(t, a)).referralTracked).toBe(true);
        const user = await t.run((ctx: any) => ctx.db.get(referrer));
        expect(user.referral_count).toBe(1);
    });
});

describe("dashboardSummary", () => {
    it("returns paid adjustments and unpaid invoice ids; requires dashboard", async () => {
        const { t, adminToken, invoiceId } = await seed();
        await insertOrder(t, "Invoiced", { invoiceId, invoiceSource: "code" });
        await t.mutation(api.invoices.update, {
            adminToken, id: invoiceId,
            adjustments: [{ id: "d", label: "Disc", kind: "discount", mode: "fixed", value: 1000 }],
        });
        const other = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Other" } });
        await t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId });

        const res = await t.query(api.invoices.dashboardSummary, { adminToken });
        expect(res.paid).toHaveLength(1);
        expect(res.paid[0].adjustmentsTotal).toBe(-1000);
        expect(res.paid[0].paidAt).toBeTypeOf("number");
        expect(res.unpaidInvoiceIds).toEqual([other.id]);

        const noDash = await makeAdmin(t, ["invoices"]);
        await expect(t.query(api.invoices.dashboardSummary, { adminToken: noDash })).rejects.toThrow();
    });
});
