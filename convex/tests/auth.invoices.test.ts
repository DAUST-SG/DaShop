// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { makeAdmin } from "./helpers";

const OLD_NINE = [
    "dashboard", "products", "product_sets", "collections", "orders",
    "media", "hero", "delete", "users",
];

describe("invoices permission", () => {
    it("grantInvoicesToFullAdmins upgrades holders of all old permissions only", async () => {
        const t = convexTest(schema, import.meta.glob("../**/*.ts"));
        await makeAdmin(t, OLD_NINE);
        await makeAdmin(t, ["orders"]);
        const count = await t.mutation(internal.auth.grantInvoicesToFullAdmins, {});
        expect(count).toBe(1);
        const all = await t.run((ctx) => ctx.db.query("adminUsers").collect());
        const full = all.find((u) => u.permissions.length > 1)!;
        expect(full.permissions).toContain("invoices");
        expect(all.find((u) => u.permissions.length === 1)!.permissions).toEqual(["orders"]);
    });

    it("verifyToken reports partner for a named orders-only account and manager for a full one", async () => {
        const t = convexTest(schema, import.meta.glob("../**/*.ts"));
        const partner = await makeAdmin(t, ["orders"]);
        const manager = await makeAdmin(t, [...OLD_NINE, "invoices"]);
        const p = await t.query(api.auth.verifyToken, { token: partner });
        const m = await t.query(api.auth.verifyToken, { token: manager });
        expect(p.role).toBe("partner");
        expect(m.role).toBe("manager");
    });
});
