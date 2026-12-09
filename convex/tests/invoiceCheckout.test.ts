// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));
const CLOSED = "This group order is closed.";

async function seed() {
    const t = setup();
    const adminToken = await makeAdmin(t, ["invoices"]);
    const productId = await t.run(async (ctx) =>
        await ctx.db.insert("products", {
            name: "Tee", category: "Apparel", price: 5000, rating: 5, badge: "", image: "x",
            colors: [], sizes: [], collection: "c", description: "d", stock: 100, isActive: true,
        } as any),
    );
    return { t, adminToken, productId: productId as string };
}

const cartArgs = (productId: string, qty: number, extra: object = {}) => ({
    customer: { name: "Aminata Diop", phone: `77${Math.floor(1000000 + Math.random() * 8999999)}`, location: "DAUST Campus" },
    items: [{ productId, qty }],
    ...extra,
});

afterEach(() => vi.useRealTimers());

describe("checkCode", () => {
    it("accepts a lowercase code with a dash and returns the entity name", async () => {
        const { t, adminToken } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Class of 2027" } });
        const res = await t.mutation(api.invoices.checkCode, { code: `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase() });
        expect(res).toEqual({ entityName: "Class of 2027" });
    });

    it("rejects unknown codes and issued invoices", async () => {
        const { t, adminToken } = await seed();
        const { id, code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        expect(await t.mutation(api.invoices.checkCode, { code: "ZZZZZZ" })).toEqual({ error: "This group order code isn't valid." });
        await t.mutation(api.invoices.close, { adminToken, id });
        expect(await t.mutation(api.invoices.checkCode, { code })).toEqual({ error: CLOSED });
    });

    it("after 50 failed codes even a valid code is refused for the hour", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
        const { t, adminToken } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        for (let i = 0; i < 50; i++) await t.mutation(api.invoices.checkCode, { code: "ZZZZZZ" });
        expect(await t.mutation(api.invoices.checkCode, { code })).toEqual({ error: "Too many attempts. Please try again later." });
        vi.setSystemTime(new Date("2026-12-09T11:00:01Z"));
        expect(await t.mutation(api.invoices.checkCode, { code })).toEqual({ entityName: "Club" });
    });
});

describe("createOrder with a group code", () => {
    it("creates an Invoiced order linked to the invoice", async () => {
        const { t, adminToken, productId } = await seed();
        const { id, code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        const res = await t.mutation(internal.orders.createOrder, cartArgs(productId, 2, { invoiceCode: code.toLowerCase() }));
        expect(res.invoiced).toBe(true);
        expect(res.paymentLines).toEqual([]);
        const order = await t.run(async (ctx) => await ctx.db.query("orders").first());
        expect(order).toMatchObject({ status: "Invoiced", paymentMethod: "invoice", invoiceId: id, invoiceSource: "code" });
        expect(order!.statusHistory!.map((s) => s.status)).toEqual(["Invoiced"]);
    });

    it("rejects a code order combined with a referral code or coupon", async () => {
        const { t, adminToken, productId } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        await expect(t.mutation(internal.orders.createOrder, cartArgs(productId, 1, { invoiceCode: code, referralCode: "ABC" })))
            .rejects.toThrow("Referral codes and coupons can't be used on a group order.");
        await expect(t.mutation(internal.orders.createOrder, cartArgs(productId, 1, { invoiceCode: code, couponApplied: true })))
            .rejects.toThrow("Referral codes and coupons can't be used on a group order.");
    });

    it("rejects a code order when the cart would exceed maxItems", async () => {
        const { t, adminToken, productId } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" }, maxItems: 3 });
        await t.mutation(internal.orders.createOrder, cartArgs(productId, 2, { invoiceCode: code }));
        await expect(t.mutation(internal.orders.createOrder, cartArgs(productId, 2, { invoiceCode: code })))
            .rejects.toThrow("This group order is full.");
    });

    it("reaching maxItems exactly issues the invoice", async () => {
        const { t, adminToken, productId } = await seed();
        const { id, code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" }, maxItems: 3 });
        await t.mutation(internal.orders.createOrder, cartArgs(productId, 2, { invoiceCode: code }));
        expect((await t.run((ctx) => ctx.db.get(id)))!.status).toBe("open");
        await t.mutation(internal.orders.createOrder, cartArgs(productId, 1, { invoiceCode: code }));
        const inv = await t.run((ctx) => ctx.db.get(id));
        expect(inv!.status).toBe("issued");
        expect(inv!.issuedAt).toBeTypeOf("number");
    });

    it("rejects a non-positive-integer maxItems on create", async () => {
        const { t, adminToken } = await seed();
        await expect(t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" }, maxItems: 0 })).rejects.toThrow();
        await expect(t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" }, maxItems: 2.5 })).rejects.toThrow();
    });

    it("expireStaleOrders leaves Invoiced orders alone", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
        const { t, adminToken, productId } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        await t.mutation(internal.orders.createOrder, cartArgs(productId, 1, { invoiceCode: code }));
        vi.setSystemTime(new Date("2026-12-09T14:00:00Z"));
        await t.mutation(internal.orders.expireStaleOrders, {});
        expect((await t.run((ctx) => ctx.db.query("orders").first()))!.status).toBe("Invoiced");
    });

    it("getByOrderIdPublic reports the group entity", async () => {
        const { t, adminToken, productId } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        const res = await t.mutation(internal.orders.createOrder, cartArgs(productId, 1, { invoiceCode: code }));
        expect((await t.query(api.orders.getByOrderIdPublic, { orderId: res.orderId }))!.groupOrder).toEqual({ entityName: "Club" });
        const plain = await t.mutation(internal.orders.createOrder, cartArgs(productId, 1));
        expect((await t.query(api.orders.getByOrderIdPublic, { orderId: plain.orderId }))!.groupOrder).toBeNull();
    });

    it("placeOrder with a code returns invoiced without NabooPay", async () => {
        const { t, adminToken, productId } = await seed();
        const { code } = await t.mutation(api.invoices.create, { adminToken, entity: { name: "Club" } });
        const res = await t.action(api.checkout.placeOrder, cartArgs(productId, 1, { invoiceCode: code }));
        expect(res.invoiced).toBe(true);
        expect(res.checkoutUrl).toBeUndefined();
    });
});
