// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));
const base = { name: "Awa", password: "longenough1", permissions: ["orders"] };

describe("admin account emails", () => {
    it("accepts any email domain, not only daust addresses", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["users"]);
        await t.mutation(api.auth.createAdminUser, { ...base, email: "Awa@Gmail.com", adminToken });
        await t.mutation(api.auth.createAdminUser, { ...base, email: "ops@uniwear.sn", adminToken });
        const users = await t.query(api.auth.listAdminUsers, { adminToken });
        const emails = users.map((u: any) => u.email);
        expect(emails).toContain("awa@gmail.com");
        expect(emails).toContain("ops@uniwear.sn");
    });

    it("rejects strings that are not email addresses", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["users"]);
        for (const email of ["awa", "awa@", "awa@gmail", "a b@c.com"]) {
            await expect(t.mutation(api.auth.createAdminUser, { ...base, email, adminToken }))
                .rejects.toThrow(/valid email/);
        }
    });

    it("a non-daust admin can log in", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["users"]);
        await t.mutation(api.auth.createAdminUser, { ...base, email: "ops@uniwear.sn", adminToken });
        const res = await t.mutation(api.auth.login, { email: "ops@uniwear.sn", password: base.password });
        expect(res.token).toBeTruthy();
        expect(res.permissions).toEqual(["orders"]);
    });
});
