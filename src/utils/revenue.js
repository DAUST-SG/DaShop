export const CONFIRMED_STATUSES = ["Paid", "Processing", "Shipped", "Delivered"];

// Confirmed, not a gift, and not linked to an invoice that is still unpaid.
export function isRevenueOrder(order, unpaidInvoiceIds) {
    if (!order || order.isGift) return false;
    if (!CONFIRMED_STATUSES.includes(order.status)) return false;
    if (order.invoiceId && unpaidInvoiceIds && unpaidInvoiceIds.has(order.invoiceId)) return false;
    return true;
}

// Sum of adjustmentsTotal for paid invoices whose paidAt falls in [start, end).
export function invoiceAdjustmentsInRange(paid, start, end) {
    return (paid || [])
        .filter((inv) => inv.paidAt >= start && inv.paidAt < end)
        .reduce((sum, inv) => sum + (inv.adjustmentsTotal || 0), 0);
}
