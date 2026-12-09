import { describe, it, expect } from "vitest";
import { buildInvoicePdfModel } from "./invoicePdf.js";

const adjustments = [
    { id: "a1", label: "Bulk discount", kind: "discount", mode: "percent", value: 10 },
    { id: "a2", label: "Delivery to Ngor", kind: "fee", mode: "fixed", value: 5000 },
];
const summary = {
    lines: [
        { name: "Hoodie", unitPrice: 15000, qty: 20, amount: 300000 },
        { name: "T-shirt", unitPrice: 7500, qty: 2, amount: 15000 },
    ],
    logoFees: 6500,
    memberDiscounts: 2000,
    deliveryFees: 0,
    reconciliation: 0,
    adjustmentLines: [
        { id: "a1", label: "Bulk discount", amount: -31950 },
        { id: "a2", label: "Delivery to Ngor", amount: 5000 },
    ],
    total: 292550,
};
const invoice = {
    number: "INV-2026-0001",
    status: "issued",
    entity: { name: "Robotics Club (DAUST)", contactName: "Awa", phone: "770000000", email: "" },
    adjustments,
    issuedAt: Date.UTC(2026, 11, 9, 12),
    dueDate: Date.UTC(2026, 11, 23, 12),
    notes: "Thanks",
};
const build = (over = {}) =>
    buildInvoicePdfModel({ invoice: { ...invoice, ...over.invoice }, summary: { ...summary, ...over.summary }, paymentInfo: "Wave 77", ...over.extra });

describe("buildInvoicePdfModel", () => {
    it("builds rows and total from the spec example", () => {
        const m = build();
        expect(m.rows[0]).toEqual(["Hoodie", "20", "15,000 CFA", "300,000 CFA"]);
        expect(m.rows).toContainEqual(["Additional logo fees", "", "", "6,500 CFA"]);
        expect(m.rows).toContainEqual(["Member discounts", "", "", "-2,000 CFA"]);
        expect(m.rows.slice(-2)).toEqual([
            ["Bulk discount (10%)", "", "", "-31,950 CFA"],
            ["Delivery to Ngor", "", "", "5,000 CFA"],
        ]);
        expect(m.total).toBe("292,550 CFA");
        expect(m.paymentInfo).toBe("Wave 77");
        expect(m.notes).toBe("Thanks");
    });

    it("omits optional rows when zero", () => {
        const m = build({ summary: { memberDiscounts: 0, reconciliation: 0, logoFees: 0 } });
        const labels = m.rows.map((r) => r[0]);
        expect(labels).not.toContain("Additional logo fees");
        expect(labels).not.toContain("Member discounts");
        expect(labels).not.toContain("Other order adjustments");
        expect(labels).not.toContain("Delivery");
    });

    it("puts the order Delivery row before the adjustment rows", () => {
        const m = build({ summary: { deliveryFees: 3000 } });
        const labels = m.rows.map((r) => r[0]);
        expect(m.rows).toContainEqual(["Delivery", "", "", "3,000 CFA"]);
        expect(labels.indexOf("Delivery")).toBeLessThan(labels.indexOf("Bulk discount (10%)"));
        expect(labels.slice(-2)).toEqual(["Bulk discount (10%)", "Delivery to Ngor"]);
    });

    it("adds an Other order adjustments row when reconciliation is nonzero", () => {
        const m = build({ summary: { reconciliation: -1500 } });
        expect(m.rows).toContainEqual(["Other order adjustments", "", "", "-1,500 CFA"]);
    });

    it("no row or total contains U+2212, U+202F or U+00A0", () => {
        const m = build({ summary: { total: -5, reconciliation: -3 } });
        const text = [...m.rows.flat(), m.total].join("");
        expect(text).not.toMatch(/[\u2212\u202f\u00a0]/);
    });

    it("sets the watermark per status", () => {
        expect(build({ invoice: { status: "open" } }).watermark).toBe("DRAFT");
        expect(build({ invoice: { status: "paid" } }).watermark).toBe("PAID");
        expect(build({ invoice: { status: "cancelled" } }).watermark).toBe("CANCELLED");
        expect(build({ invoice: { status: "issued" } }).watermark).toBeNull();
    });

    it("formats header dates, billedTo and file name", () => {
        const m = build();
        expect(m.header).toEqual({ number: "INV-2026-0001", issued: "9 Dec 2026", due: "23 Dec 2026" });
        expect(m.billedTo).toEqual(["Robotics Club (DAUST)", "Awa", "770000000"]);
        expect(m.fileName).toBe("INV-2026-0001_robotics-club-daust.pdf");
        expect(build({ invoice: { issuedAt: undefined, dueDate: undefined } }).header).toMatchObject({ issued: null, due: null });
    });
});
