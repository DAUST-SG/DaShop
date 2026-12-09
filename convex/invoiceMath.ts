// Pure invoice math for group invoices. No Convex imports: used by the server
// functions and the admin UI. Unit-tested in src/test/invoiceMath.test.js.
// All amounts are whole CFA.

export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function generateInvoiceCode(randomBytes: Uint8Array): string {
    if (randomBytes.length < CODE_LENGTH) {
        throw new Error(`Need at least ${CODE_LENGTH} random bytes.`);
    }
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[randomBytes[i] % CODE_ALPHABET.length];
    }
    return code;
}

export function normalizeCode(input: string): string {
    return input.toUpperCase().replace(/[\s-]/g, "");
}

export function formatInvoiceNumber(year: number, seq: number): string {
    return `INV-${year}-${String(seq).padStart(4, "0")}`;
}

export type Adjustment = {
    id: string;
    label: string;
    kind: "discount" | "fee";
    mode: "fixed" | "percent";
    value: number;
};

export type InvoiceOrderInput = {
    total: number;
    deliveryFee: number;
    logoFees?: number;
    referralDiscount?: number;
    couponDiscount?: number;
    items: {
        name: string;
        qty: number;
        price: number;
        isProductSet?: boolean;
        productSetName?: string;
    }[];
};

export function computeInvoice(orders: InvoiceOrderInput[], adjustments: Adjustment[]) {
    const grouped = new Map<string, { name: string; unitPrice: number; qty: number; amount: number }>();
    let itemCount = 0;
    let logoFees = 0;
    let memberDiscounts = 0;
    let deliveryFees = 0;
    let ordersTotal = 0;

    for (const order of orders) {
        ordersTotal += order.total;
        deliveryFees += order.deliveryFee;
        logoFees += order.logoFees ?? 0;
        memberDiscounts += (order.referralDiscount ?? 0) + (order.couponDiscount ?? 0);
        for (const item of order.items) {
            const name = item.isProductSet ? item.productSetName ?? item.name : item.name;
            const key = JSON.stringify([name, item.price]);
            const line = grouped.get(key) ?? { name, unitPrice: item.price, qty: 0, amount: 0 };
            line.qty += item.qty;
            line.amount += item.qty * item.price;
            grouped.set(key, line);
            itemCount += item.qty;
        }
    }

    const lines = [...grouped.values()].sort((a, b) => b.amount - a.amount);
    const linesTotal = lines.reduce((sum, l) => sum + l.amount, 0);
    const reconciliation = ordersTotal - (linesTotal + logoFees - memberDiscounts + deliveryFees);
    const merchandiseBase = ordersTotal - deliveryFees;

    const adjustmentLines = adjustments.map((a) => {
        const raw = a.mode === "percent" ? Math.round((merchandiseBase * a.value) / 100) : a.value;
        return { id: a.id, label: a.label, amount: a.kind === "discount" ? -raw : raw };
    });
    const adjustmentsTotal = adjustmentLines.reduce((sum, l) => sum + l.amount, 0);

    return {
        lines,
        itemCount,
        logoFees,
        memberDiscounts,
        deliveryFees,
        reconciliation,
        ordersTotal,
        merchandiseBase,
        adjustmentLines,
        adjustmentsTotal,
        total: ordersTotal + adjustmentsTotal,
    };
}

export function computeCost(costLines: { qty: number; unitCost: number | null }[]): {
    cost: number;
    unknownItems: number;
} {
    let cost = 0;
    let unknownItems = 0;
    for (const l of costLines) {
        if (l.unitCost == null) unknownItems += l.qty;
        else cost += l.qty * l.unitCost;
    }
    return { cost, unknownItems };
}

export function profitSummary(
    total: number,
    c: { cost: number; unknownItems: number }
): { profit: number; margin: number | null; complete: boolean } {
    const profit = total - c.cost;
    return {
        profit,
        margin: total > 0 ? profit / total : null,
        complete: c.unknownItems === 0,
    };
}
