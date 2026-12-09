import { describe, it, expect } from "vitest";
import {
    CODE_ALPHABET,
    computeCost,
    computeInvoice,
    formatInvoiceNumber,
    generateInvoiceCode,
    normalizeCode,
    profitSummary,
} from "../../convex/invoiceMath";

const hoodie = (qty, extra = {}) => ({ name: "Hoodie", qty, price: 15000, ...extra });

describe("computeInvoice", () => {
    it("matches the spec's worked example", () => {
        const orders = [
            { total: 300000 + 6500 - 2000, deliveryFee: 0, logoFees: 6500, referralDiscount: 2000, items: [hoodie(20)] },
            { total: 15000, deliveryFee: 0, items: [{ name: "T-shirt", qty: 2, price: 7500 }] },
        ];
        const r = computeInvoice(orders, [
            { id: "a", label: "Bulk discount", kind: "discount", mode: "percent", value: 10 },
            { id: "b", label: "Delivery to Ngor", kind: "fee", mode: "fixed", value: 5000 },
        ]);
        expect(r.lines).toEqual([
            { name: "Hoodie", unitPrice: 15000, qty: 20, amount: 300000 },
            { name: "T-shirt", unitPrice: 7500, qty: 2, amount: 15000 },
        ]);
        expect(r.merchandiseBase).toBe(319500);
        expect(r.adjustmentLines.map((l) => l.amount)).toEqual([-31950, 5000]);
        expect(r.total).toBe(292550);
        expect(r.itemCount).toBe(22);
        expect(r.reconciliation).toBe(0);
    });

    it("merges equal items across orders and keeps different prices apart", () => {
        const orders = [
            { total: 45000, deliveryFee: 0, items: [hoodie(3)] },
            { total: 30000, deliveryFee: 0, items: [hoodie(2)] },
            { total: 12000, deliveryFee: 0, items: [hoodie(1, { price: 12000 })] },
        ];
        const r = computeInvoice(orders, []);
        expect(r.lines).toHaveLength(2);
        expect(r.lines.map((l) => l.qty)).toEqual([5, 1]);
    });

    it("names product-set lines by productSetName", () => {
        const orders = [
            {
                total: 20000,
                deliveryFee: 0,
                items: [{ name: "Cap", qty: 1, price: 20000, isProductSet: true, productSetName: "Starter Set" }],
            },
        ];
        expect(computeInvoice(orders, []).lines[0].name).toBe("Starter Set");
    });

    it("percent discount excludes order delivery fees", () => {
        const orders = [{ total: 10500, deliveryFee: 500, items: [{ name: "Cap", qty: 1, price: 10000 }] }];
        const r = computeInvoice(orders, [
            { id: "a", label: "Off", kind: "discount", mode: "percent", value: 10 },
        ]);
        expect(r.adjustmentLines[0].amount).toBe(-1000);
    });

    it("rounds percent adjustments to whole CFA", () => {
        const orders = [{ total: 10005, deliveryFee: 0, items: [{ name: "Cap", qty: 1, price: 10005 }] }];
        const r = computeInvoice(orders, [
            { id: "a", label: "Off", kind: "discount", mode: "percent", value: 10 },
        ]);
        expect(r.adjustmentLines[0].amount).toBe(-1001);
    });

    it("adds an Other order adjustments line when orders do not reconcile", () => {
        const orders = [{ total: 16000, deliveryFee: 0, items: [{ name: "Cap", qty: 1, price: 15000 }] }];
        const r = computeInvoice(orders, []);
        expect(r.reconciliation).toBe(1000);
        expect(r.total).toBe(16000);
    });

    it("lines always sum to total", () => {
        for (let i = 0; i < 50; i++) {
            const rnd = (n) => Math.floor(Math.random() * n);
            const orders = Array.from({ length: 1 + rnd(4) }, () => {
                const items = Array.from({ length: 1 + rnd(3) }, () => ({
                    name: ["A", "B", "C"][rnd(3)],
                    qty: 1 + rnd(5),
                    price: (1 + rnd(3)) * 1000,
                }));
                const logoFees = rnd(3) * 500;
                const referralDiscount = rnd(2) * 300;
                const couponDiscount = rnd(2) * 200;
                const deliveryFee = rnd(2) * 500;
                const sum = items.reduce((s, it) => s + it.qty * it.price, 0);
                const drift = rnd(3) === 0 ? rnd(700) : 0;
                return {
                    total: sum + logoFees - referralDiscount - couponDiscount + deliveryFee + drift,
                    deliveryFee,
                    logoFees,
                    referralDiscount,
                    couponDiscount,
                    items,
                };
            });
            const r = computeInvoice(orders, [
                { id: "a", label: "D", kind: "discount", mode: "percent", value: 7 },
                { id: "b", label: "F", kind: "fee", mode: "fixed", value: 1234 },
            ]);
            const sum =
                r.lines.reduce((s, l) => s + l.amount, 0) +
                r.logoFees -
                r.memberDiscounts +
                r.deliveryFees +
                r.reconciliation +
                r.adjustmentsTotal;
            expect(sum).toBe(r.total);
        }
    });
});

describe("computeCost / profitSummary", () => {
    it("sums known costs and counts unknown items", () => {
        expect(
            computeCost([
                { qty: 20, unitCost: 9000 },
                { qty: 2, unitCost: null },
            ])
        ).toEqual({ cost: 180000, unknownItems: 2 });
    });

    it("computes profit and margin", () => {
        expect(profitSummary(292550, { cost: 180000, unknownItems: 0 })).toEqual({
            profit: 112550,
            margin: 112550 / 292550,
            complete: true,
        });
    });

    it("flags incomplete costs and null margin on zero total", () => {
        expect(profitSummary(1000, { cost: 100, unknownItems: 1 }).complete).toBe(false);
        expect(profitSummary(0, { cost: 0, unknownItems: 0 }).margin).toBeNull();
    });
});

describe("invoice codes and numbers", () => {
    it("generates a code from the first 6 bytes", () => {
        expect(generateInvoiceCode(new Uint8Array([0, 1, 2, 3, 30, 31]))).toBe("ABCD9A");
    });

    it("only uses alphabet characters and has length 6", () => {
        const bytes = new Uint8Array(6).map((_, i) => 40 + i * 37);
        const code = generateInvoiceCode(bytes);
        expect(code).toHaveLength(6);
        for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    });

    it("throws on fewer than 6 bytes", () => {
        expect(() => generateInvoiceCode(new Uint8Array(5))).toThrow();
    });

    it("normalizes codes", () => {
        expect(normalizeCode(" ab3-k9q ")).toBe("AB3K9Q");
    });

    it("formats invoice numbers", () => {
        expect(formatInvoiceNumber(2026, 1)).toBe("INV-2026-0001");
        expect(formatInvoiceNumber(2026, 12345)).toBe("INV-2026-12345");
    });
});
