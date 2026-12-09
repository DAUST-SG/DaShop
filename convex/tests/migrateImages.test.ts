// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import schema from "../schema";
import { internal } from "../_generated/api";

const modules = import.meta.glob("../**/*.ts");
const OLD = "https://dependable-octopus-848.convex.cloud/api/storage/";

afterEach(() => vi.unstubAllGlobals());

describe("migrateImages", () => {
    test("copies old-deployment files and rewrites every reference", async () => {
        const t = convexTest(schema, modules);
        const productId = await t.run((ctx) =>
            ctx.db.insert("products", {
                name: "Hoodie", category: "Hoodies", price: 10000, rating: 5,
                image: `${OLD}a`,
                logos: [{ id: "l1", name: "Logo", image: `${OLD}b` }],
                logoCombinations: [{ logoIds: ["l1"], image: `${OLD}a` }],
                images: ["https://other.example/keep.png"],
            }),
        );
        const fetchMock = vi.fn(async () => new Response(new Blob(["img"], { type: "image/png" })));
        vi.stubGlobal("fetch", fetchMock);

        const dry = await t.action(internal.migrateImages.run, { dryRun: true });
        expect(dry).toMatchObject({ dryRun: true, documents: 1, files: 2 });
        expect(fetchMock).not.toHaveBeenCalled();

        const result = await t.action(internal.migrateImages.run, {});
        expect(result).toMatchObject({ copied: 2, rewritten: 1, failed: [] });
        expect(fetchMock).toHaveBeenCalledTimes(2);

        const product = await t.run((ctx) => ctx.db.get(productId));
        const all = JSON.stringify(product);
        expect(all).not.toContain("dependable-octopus-848");
        expect(product!.image).toBe(product!.logoCombinations![0].image);
        expect(product!.images).toEqual(["https://other.example/keep.png"]);

        const again = await t.action(internal.migrateImages.run, { dryRun: true });
        expect(again).toMatchObject({ documents: 0 });
    });

    test("leaves a reference untouched when its file cannot be fetched", async () => {
        const t = convexTest(schema, modules);
        const productId = await t.run((ctx) =>
            ctx.db.insert("products", { name: "Tee", category: "Tees", price: 5000, rating: 5, image: `${OLD}gone` }),
        );
        vi.stubGlobal("fetch", vi.fn(async () => new Response("missing", { status: 404 })));
        const result = await t.action(internal.migrateImages.run, {});
        expect(result).toMatchObject({ copied: 0, rewritten: 0 });
        expect((result as { failed: unknown[] }).failed).toHaveLength(1);
        expect((await t.run((ctx) => ctx.db.get(productId)))!.image).toBe(`${OLD}gone`);
    });
});
