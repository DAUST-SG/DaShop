// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { makeAdmin } from "./helpers";

const setup = () => convexTest(schema, import.meta.glob("../**/*.ts"));
const entity = { name: "Class of 2027" };

describe("invoices lifecycle", () => {
    it("create returns a 6-char code and sequential numbers", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["invoices"]);
        const a = await t.mutation(api.invoices.create, { adminToken, entity });
        const b = await t.mutation(api.invoices.create, { adminToken, entity });
        const year = new Date().getUTCFullYear();
        expect(a.code).toMatch(/^[A-HJKMN-Z2-9]{6}$/);
        expect(a.number).toBe(`INV-${year}-0001`);
        expect(b.number).toBe(`INV-${year}-0002`);
    });

    it("an orders-only admin can list and get but not create or update", async () => {
        const t = setup();
        const full = await makeAdmin(t, ["invoices"]);
        const ordersOnly = await makeAdmin(t, ["orders"]);
        const { id } = await t.mutation(api.invoices.create, { adminToken: full, entity });
        await expect(t.mutation(api.invoices.create, { adminToken: ordersOnly, entity })).rejects.toThrow(/Unauthorized/);
        await expect(t.mutation(api.invoices.update, { adminToken: ordersOnly, id, notes: "x" })).rejects.toThrow(/Unauthorized/);
        expect(await t.query(api.invoices.list, { adminToken: ordersOnly })).toHaveLength(1);
        const got = await t.query(api.invoices.get, { adminToken: ordersOnly, id });
        expect(got!.costLines).toBeNull();
        expect(got!.canEdit).toBe(false);
    });

    it("the group code is only returned to admins with the invoices permission", async () => {
        const t = setup();
        const full = await makeAdmin(t, ["invoices"]);
        const ordersOnly = await makeAdmin(t, ["orders"]);
        const { id, code } = await t.mutation(api.invoices.create, { adminToken: full, entity });

        const [mine] = await t.query(api.invoices.list, { adminToken: full });
        expect(mine.code).toBe(code);
        expect((await t.query(api.invoices.get, { adminToken: full, id }))!.invoice.code).toBe(code);

        const [theirs] = await t.query(api.invoices.list, { adminToken: ordersOnly });
        expect(theirs).not.toHaveProperty("code");
        const got = await t.query(api.invoices.get, { adminToken: ordersOnly, id });
        expect(got!.invoice).not.toHaveProperty("code");
        expect(JSON.stringify(got)).not.toContain(code);
    });

    it("close sets issuedAt and a 14-day default due date; reopen returns to open", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["invoices"]);
        const { id } = await t.mutation(api.invoices.create, { adminToken, entity });
        await t.mutation(api.invoices.close, { adminToken, id });
        const inv = (await t.query(api.invoices.get, { adminToken, id }))!.invoice;
        expect(inv.status).toBe("issued");
        expect(inv.dueDate).toBe(inv.issuedAt! + 14 * 86400000);
        await t.mutation(api.invoices.reopen, { adminToken, id });
        expect((await t.query(api.invoices.get, { adminToken, id }))!.invoice.status).toBe("open");
    });

    it("update rejects adjustments with negative value or percent over 100", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["invoices"]);
        const { id } = await t.mutation(api.invoices.create, { adminToken, entity });
        const adj = (over: object) => ({ id: "a", label: "Promo", kind: "discount" as const, mode: "fixed" as const, value: 100, ...over });
        await expect(t.mutation(api.invoices.update, { adminToken, id, adjustments: [adj({ value: -5 })] })).rejects.toThrow();
        await expect(t.mutation(api.invoices.update, { adminToken, id, adjustments: [adj({ mode: "percent", value: 101 })] })).rejects.toThrow();
        await expect(t.mutation(api.invoices.update, { adminToken, id, adjustments: [adj({ value: 1.5 })] })).rejects.toThrow();
        await t.mutation(api.invoices.update, { adminToken, id, adjustments: [adj({})] });
        expect((await t.query(api.invoices.get, { adminToken, id }))!.invoice.adjustments).toHaveLength(1);
    });

    it("update is refused on paid or cancelled invoices", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["invoices"]);
        const { id } = await t.mutation(api.invoices.create, { adminToken, entity });
        for (const status of ["paid", "cancelled"]) {
            await t.run((ctx) => ctx.db.patch(id, { status }));
            await expect(t.mutation(api.invoices.update, { adminToken, id, notes: "x" })).rejects.toThrow();
        }
    });

    it("closeExpiredInvoices issues only open invoices past closesAt", async () => {
        const t = setup();
        const adminToken = await makeAdmin(t, ["invoices"]);
        const past = await t.mutation(api.invoices.create, { adminToken, entity, closesAt: Date.now() - 1000 });
        const future = await t.mutation(api.invoices.create, { adminToken, entity, closesAt: Date.now() + 86400000 });
        const none = await t.mutation(api.invoices.create, { adminToken, entity });
        await t.mutation(internal.invoices.closeExpiredInvoices, {});
        const status = async (id: typeof past.id) => (await t.query(api.invoices.get, { adminToken, id }))!.invoice.status;
        expect(await status(past.id)).toBe("issued");
        expect(await status(future.id)).toBe("open");
        expect(await status(none.id)).toBe("open");
    });
});
