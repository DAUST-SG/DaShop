/**
 * Formats a numeric price into a West African CFA (XOF) string.
 * CFA typically doesn't use decimals in everyday commerce.
 *
 * Grouping is done by hand rather than with Intl: browsers disagree on whether
 * French groups four-digit numbers, which showed "6500 CFA" beside "15 000 CFA".
 *
 * @param {number} amount - The numeric price amount
 * @returns {string} - Formatted price with 'CFA' suffix (e.g., 6 500 CFA)
 */
export const formatPrice = (amount) => {
    if (amount === undefined || amount === null) return "0 CFA";
    const value = Number(amount);
    if (!Number.isFinite(value)) return "0 CFA";
    const rounded = Math.sign(value) * Math.round(Math.abs(value));
    const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return `${rounded < 0 ? "-" : ""}${digits} CFA`;
};
