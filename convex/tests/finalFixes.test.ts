// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));

async function seed(args: Record<string, unknown> = {}) {
    const t = setup();
    const adminToken = await makeAdmin(t, ["invoices", "orders"]);
    const { id } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" }, ...args } as any);
    return { t, adminToken, invoiceId: id };
}

let counter = 0;
async function insertOrder(t: any, status: string, extra: Record<string, unknown> = {}, qty = 2) {
    counter++;
    return await t.run(async (ctx: any) =>
        await ctx.db.insert("orders", {
            orderId: `ORD-F${counter}`,
            customer: { name: "Aminata Diop", phone: "770000000", location: "DAUST Campus" },
            items: [{ productId: "p", name: "Tee", qty, price: 5000 }],
            subtotal: 5000 * qty, logoFees: 0, deliveryFee: 0, total: 5000 * qty,
            paymentMethod: "naboopay", status,
            statusHistory: [{ status, timestamp: 1 }],
            createdAt: 1, referralTracked: false,
            ...extra,
        }),
    );
}
const getOrder = (t: any, id: any) => t.run((ctx: any) => ctx.db.get(id));
const getInvoice = (t: any, id: any) => t.run((ctx: any) => ctx.db.get(id));

describe("invoices.update settings", () => {
    it("clears maxItems and closesAt with null", async () => {
        const { t, adminToken, invoiceId } = await seed({ maxItems: 10, closesAt: Date.now() + 1e9 });
        await t.mutation(api.invoices.update, { adminToken, id: invoiceId, maxItems: null, closesAt: null } as any);
        const inv = await getInvoice(t, invoiceId);
        expect(inv.maxItems).toBeUndefined();
        expect(inv.closesAt).toBeUndefined();
    });

    it("enforces length limits", async () => {
        const { t, adminToken, invoiceId } = await seed();
        await expect(t.mutation(api.invoices.update, { adminToken, id: invoiceId, notes: "x".repeat(1001) })).rejects.toThrow(/1000/);
        await expect(t.mutation(api.invoices.update, { adminToken, id: invoiceId, entity: { name: "Club", contactName: "x".repeat(101) } })).rejects.toThrow(/100/);
        await expect(t.mutation(api.invoices.update, { adminToken, id: invoiceId, entity: { name: "Club", email: "x".repeat(201) } })).rejects.toThrow(/200/);
        await expect(t.mutation(api.invoices.create, { adminToken, entity: { name: "Club", phone: "9".repeat(101) } })).rejects.toThrow(/100/);
    });

    it("issues an open invoice when maxItems is lowered to the current item count", async () => {
        const { t, adminToken, invoiceId } = await seed({ maxItems: 10 });
        const a = await insertOrder(t, "Expired", {}, 3);
        await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a] });
        await t.mutation(api.invoices.update, { adminToken, id: invoiceId, maxItems: 2 });
        const inv = await getInvoice(t, invoiceId);
        expect(inv.status).toBe("issued");
        expect(inv.maxItems).toBe(2);
        expect(inv.dueDate).toBeGreaterThan(Date.now());
    });
});

describe("markPaid from open", () => {
    it("sets issuedAt and the default due date", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const a = await insertOrder(t, "Expired");
        await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a] });
        await t.mutation(api.invoices.markPaid, { adminToken, id: invoiceId });
        const inv = await getInvoice(t, invoiceId);
        expect(inv.status).toBe("paid");
        expect(inv.issuedAt).toBeDefined();
        expect(inv.dueDate).toBe(inv.issuedAt + 14 * 86400000);
    });
});

describe("linkOrders guards", () => {
    it("rejects gift orders", async () => {
        const { t, adminToken, invoiceId } = await seed();
        const a = await insertOrder(t, "Expired", { isGift: true });
        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a] })).rejects.toThrow(/gift/i);
    });

    it("refuses to exceed maxItems and issues when reached exactly", async () => {
        const { t, adminToken, invoiceId } = await seed({ maxItems: 4 });
        const a = await insertOrder(t, "Expired", {}, 3);
        const b = await insertOrder(t, "Expired", {}, 2);
        await expect(t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [a, b] })).rejects.toThrow(/limit|full/i);
        expect((await getOrder(t, a)).status).toBe("Expired");
        const c = await insertOrder(t, "Expired", {}, 4);
        await t.mutation(api.invoices.linkOrders, { adminToken, invoiceId, orderIds: [c] });
        expect((await getInvoice(t, invoiceId)).status).toBe("issued");
    });
});

describe("Invoiced status", () => {
    it("cannot be set by updateStatus or bulkUpdateStatus", async () => {
        const { t, adminToken } = await seed();
        const a = await insertOrder(t, "Pending Payment");
        await expect(t.mutation(api.orders.updateStatus, { adminToken, id: a, status: "Invoiced" })).rejects.toThrow(/only by joining an invoice/);
        await expect(t.mutation(api.orders.bulkUpdateStatus, { adminToken, ids: [a], status: "Invoiced" })).rejects.toThrow(/only by joining an invoice/);
        expect((await getOrder(t, a)).status).toBe("Pending Payment");
    });
});
