// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, it, expect } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { makeAdmin } from "./helpers";

const modules = import.meta.glob("../**/*.ts");

async function seed(t: ReturnType<typeof convexTest>) {
    return await t.run(async (ctx) => {
        const hoodie = await ctx.db.insert("products", {
            name: "Hoodie", category: "Hoodies", price: 15000, rating: 5, buyingPrice: 9000,
            image: "", colors: [], sizes: [],
        } as any);
        const cap = await ctx.db.insert("products", {
            name: "Cap", category: "Caps", price: 5000, rating: 5,
            image: "", colors: [], sizes: [],
        } as any);
        const setId = await ctx.db.insert("productSets", {
            name: "Pack", description: "", specialPrice: 18000, image: "",
            products: [{ productId: hoodie, quantity: 1 }, { productId: cap, quantity: 1 }],
        } as any);
        return { hoodie, cap, setId };
    });
}

describe("product cost prices are private", () => {
    it("public product queries never return buying prices", async () => {
        const t = convexTest(schema, modules);
        const { hoodie, setId } = await seed(t);

        const list = await t.query(api.products.list, {});
        expect(list.length).toBe(2);
        for (const p of list) expect(p).not.toHaveProperty("buyingPrice");

        const one = await t.query(api.products.getById, { id: hoodie });
        expect(one).not.toHaveProperty("buyingPrice");

        const sets = await t.query(api.products.listProductSets, {});
        const json = JSON.stringify(sets) + JSON.stringify(await t.query(api.products.getProductSetById, { id: setId }));
        expect(json).not.toMatch(/buyingPrice|BuyingPrice|costOfGoods|netProfit|9000/i);
    });

    it("buyingPrices returns cost prices to admins and refuses others", async () => {
        const t = convexTest(schema, modules);
        const { hoodie } = await seed(t);

        const token = await makeAdmin(t, ["products"]);
        expect(await t.query(api.products.buyingPrices, { adminToken: token })).toEqual({ [hoodie]: 9000 });

        const mediaOnly = await makeAdmin(t, ["media"]);
        await expect(t.query(api.products.buyingPrices, { adminToken: mediaOnly })).rejects.toThrow(/Unauthorized/);
        await expect(t.query(api.products.buyingPrices, { adminToken: "nope" })).rejects.toThrow(/Unauthorized/);
    });
});
