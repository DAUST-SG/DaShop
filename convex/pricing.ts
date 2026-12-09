// Pricing rules for the server checkout. Pure functions, unit-tested in
// src/test/pricing.test.js. Keep in step with the cart preview in
// src/context/CartContext.jsx. ConvexError messages are shown to the customer.
import { ConvexError } from "convex/values";

export const LOGO_FEE = 500;
export const FREE_LOGOS = ["DAUSTIAN+ENGINEERS"];
export const INCLUDED_LOGOS = 2;
export const MAX_QTY = 99;
export const REFERRAL_PERCENT = 7;

// Delivery fee per checkout location. Anything else is rejected.
export const DELIVERY_LOCATIONS: Record<string, number> = {
    "DAUST Campus": 0,
    "Other Location (Calculated on arrival)": 0,
};

const QUARTER_ZIP_RE = /quarter.?zip/i;

export function isQuarterZip(name: string): boolean {
    return QUARTER_ZIP_RE.test(name);
}

export function deliveryFeeFor(location: string): number {
    if (!Object.prototype.hasOwnProperty.call(DELIVERY_LOCATIONS, location)) {
        throw new ConvexError("Please choose a valid delivery location.");
    }
    return DELIVERY_LOCATIONS[location];
}

export function assertValidQty(qty: number): void {
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
        throw new ConvexError(`Quantity must be a whole number between 1 and ${MAX_QTY}.`);
    }
}

export function unitPrice(product: { price: number; salePrice?: number | null }): number {
    return product.salePrice != null && product.salePrice < product.price
        ? product.salePrice
        : product.price;
}

function countBillableLogos(value?: string | null): number {
    if (!value) return 0;
    return value.split(", ").filter((name) => name && !FREE_LOGOS.includes(name)).length;
}

// Logo fee for one unit of a regular product: LOGO_FEE per billable logo beyond the
// first INCLUDED_LOGOS. Product sets carry no logo fee.
export function logoFeePerUnit(item: {
    isProductSet?: boolean;
    frontLogo?: string | null;
    backLogo?: string | null;
    sideLogo?: string | null;
}): number {
    if (item.isProductSet) return 0;
    const total =
        countBillableLogos(item.frontLogo) +
        countBillableLogos(item.backLogo) +
        countBillableLogos(item.sideLogo);
    return Math.max(0, total - INCLUDED_LOGOS) * LOGO_FEE;
}

export interface PricedLine {
    name: string;
    price: number; // server unit price, before logo fees
    qty: number;
    logoFeePerUnit: number;
}

export interface OrderTotals {
    subtotal: number;
    logoFees: number;
    deliveryFee: number;
    referralDiscount: number;
    couponDiscount: number;
    total: number;
}

// Discounts apply to item prices only (not logo fees or delivery), and never to quarter zips.
export function computeTotals(
    lines: PricedLine[],
    deliveryFee: number,
    referralPercent: number,
    couponPercent: number,
): OrderTotals {
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const logoFees = lines.reduce((s, l) => s + l.logoFeePerUnit * l.qty, 0);
    const eligible = lines
        .filter((l) => !isQuarterZip(l.name))
        .reduce((s, l) => s + l.price * l.qty, 0);
    const referralDiscount = Math.round(eligible * (referralPercent / 100));
    const couponDiscount = Math.round(eligible * (couponPercent / 100));
    const total = subtotal + logoFees + deliveryFee - referralDiscount - couponDiscount;
    return { subtotal, logoFees, deliveryFee, referralDiscount, couponDiscount, total };
}

// Senegal numbers are entered as 9 digits; anything starting with + is kept as given.
export function normalizePhone(phone: string): string {
    const compact = phone.replace(/[\s.-]/g, "");
    const normalized = compact.startsWith("+") ? compact : `+221${compact}`;
    if (!/^\+\d{8,15}$/.test(normalized)) {
        throw new ConvexError("Please enter a valid phone number.");
    }
    return normalized;
}
