import { describe, it, expect } from "vitest";
import {
    assertValidQty,
    computeTotals,
    deliveryFeeFor,
    logoFeePerUnit,
    normalizePhone,
    unitPrice,
} from "../../convex/pricing";

describe("server pricing rules", () => {
    it("uses the sale price only when it is lower", () => {
        expect(unitPrice({ price: 10000, salePrice: 8000 })).toBe(8000);
        expect(unitPrice({ price: 10000, salePrice: 12000 })).toBe(10000);
        expect(unitPrice({ price: 10000, salePrice: null })).toBe(10000);
        expect(unitPrice({ price: 10000 })).toBe(10000);
    });

    it("charges 500 per billable logo beyond two, ignoring free logos and sets", () => {
        expect(logoFeePerUnit({ frontLogo: "A", backLogo: "B" })).toBe(0);
        expect(logoFeePerUnit({ frontLogo: "A", backLogo: "B", sideLogo: "C" })).toBe(500);
        expect(logoFeePerUnit({ frontLogo: "A, B", backLogo: "C, D" })).toBe(1000);
        expect(logoFeePerUnit({ frontLogo: "A", backLogo: "B", sideLogo: "DAUSTIAN+ENGINEERS" })).toBe(0);
        expect(logoFeePerUnit({ isProductSet: true, frontLogo: "A", backLogo: "B", sideLogo: "C" })).toBe(0);
    });

    it("rejects zero, negative, fractional and oversized quantities", () => {
        for (const bad of [0, -1, 1.5, 100, NaN]) {
            expect(() => assertValidQty(bad)).toThrow();
        }
        expect(() => assertValidQty(1)).not.toThrow();
        expect(() => assertValidQty(99)).not.toThrow();
    });

    it("rejects unknown delivery locations", () => {
        expect(deliveryFeeFor("DAUST Campus")).toBe(0);
        expect(() => deliveryFeeFor("Anywhere")).toThrow();
        expect(() => deliveryFeeFor("constructor")).toThrow();
    });

    it("applies discounts to item prices only, excluding quarter zips", () => {
        const totals = computeTotals(
            [
                { name: "Hoodie", price: 10000, qty: 2, logoFeePerUnit: 500 },
                { name: "Quarter Zip", price: 20000, qty: 1, logoFeePerUnit: 0 },
            ],
            0,
            7,
            0,
        );
        expect(totals.subtotal).toBe(40000);
        expect(totals.logoFees).toBe(1000);
        expect(totals.referralDiscount).toBe(1400); // 7% of 20,000
        expect(totals.total).toBe(40000 + 1000 - 1400);
    });

    it("normalizes Senegalese phone numbers and rejects junk", () => {
        expect(normalizePhone("77 123 45 67")).toBe("+221771234567");
        expect(normalizePhone("+33 6 12 34 56 78")).toBe("+33612345678");
        expect(() => normalizePhone("hello")).toThrow();
    });
});
