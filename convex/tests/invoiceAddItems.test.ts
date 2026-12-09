// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { makeAdmin } from "./helpers";

async function seed(maxItems?: number) {
    const t = convexTest(schema, import.meta.glob("../**/*.ts"));
    const adminToken = await makeAdmin(t, ["invoices", "orders"]);
    const productId = await t.run(async (ctx) =>
        await ctx.db.insert("products", {
            name: "Hoodie", category: "Hoodies", price: 12000, salePrice: 10000, rating: 5, image: "x",
            stock: 100, isActive: true,
        }),
    );
    const { id } = await t.mutation(api.invoices.create, {
        adminToken,
        entity: { name: "Robotics Club", phone: "770000000" },
        ...(maxItems ? { maxItems } : {}),
    });
    return { t, adminToken, productId: productId as string, invoiceId: id };
}

describe("invoices.addItems", () => {
    it("adds server-priced items to the invoice as an admin order", async () => {
        const { t, adminToken, productId, invoiceId } = await seed();
        const res = await t.mutation(api.invoices.addItems, {
            adminToken,
            invoiceId,
            items: [{ productId, qty: 5, color: "Black", size: "M" }],
        });
        expect(res.added).toBe(5);

        const data = await t.query(api.invoices.get, { adminToken, id: invoiceId });
        expect(data!.orders).toHaveLength(1);
        const order = data!.orders[0];
        expect(order).toMatchObject({
            status: "Invoiced",
            invoiceSource: "admin",
            paymentMethod: "invoice",
            subtotal: 50000,
            deliveryFee: 0,
            total: 50000,
            customer: { name: "Robotics Club", phone: "770000000", location: "Group order" },
        });
        expect(order.items[0]).toMatchObject({ name: "Hoodie", qty: 5, price: 10000, color: "Black", size: "M" });
    });

    it("uses the label as the order name when given", async () => {
        const { t, adminToken, productId, invoiceId } = await seed();
        await t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 1 }], label: "Spare stock" });
        const data = await t.query(api.invoices.get, { adminToken, id: invoiceId });
        expect(data!.orders[0].customer.name).toBe("Spare stock");
    });

    it("respects the item limit and issues the invoice when it is reached", async () => {
        const { t, adminToken, productId, invoiceId } = await seed(5);
        await expect(
            t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 6 }] }),
        ).rejects.toThrow(/item limit of 5/);
        await t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 5 }] });
        const data = await t.query(api.invoices.get, { adminToken, id: invoiceId });
        expect(data!.invoice.status).toBe("issued");
    });

    it("refuses paid or cancelled invoices, bad quantities and admins without the invoices permission", async () => {
        const { t, adminToken, productId, invoiceId } = await seed();
        const ordersOnly = await makeAdmin(t, ["orders"]);
        await expect(
            t.mutation(api.invoices.addItems, { adminToken: ordersOnly, invoiceId, items: [{ productId, qty: 1 }] }),
        ).rejects.toThrow();
        await expect(
            t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 0 }] }),
        ).rejects.toThrow();

        await t.mutation(api.invoices.cancel, { adminToken, id: invoiceId });
        await expect(
            t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 1 }] }),
        ).rejects.toThrow(/cancelled invoice/);
    });

    it("removing the added items from the invoice cancels that order", async () => {
        const { t, adminToken, productId, invoiceId } = await seed();
        await t.mutation(api.invoices.addItems, { adminToken, invoiceId, items: [{ productId, qty: 2 }] });
        const data = await t.query(api.invoices.get, { adminToken, id: invoiceId });
        await t.mutation(api.invoices.removeOrder, { adminToken, invoiceId, orderId: data!.orders[0]._id });
        const order = await t.run((ctx) => ctx.db.get(data!.orders[0]._id));
        expect(order!.status).toBe("Cancelled");
        expect(order!.invoiceId).toBeUndefined();
    });
});
