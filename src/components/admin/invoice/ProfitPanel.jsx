import React from "react";
import { formatPrice } from "../../../utils/format.js";
import { profitSummary } from "../../../../convex/invoiceMath";

function Row({ label, value, testId, strong, tone }) {
    return (
        <div className={`flex justify-between items-center py-1.5 ${strong ? "border-t border-gray-200 mt-1 pt-3" : ""}`}>
            <span className={`text-sm ${strong ? "font-black text-brand-navy" : "text-gray-600"}`}>{label}</span>
            <span
                data-testid={testId}
                className={`text-sm font-bold ${strong ? "text-lg font-black text-brand-navy" : "text-gray-800"} ${tone || ""}`}
            >
                {value}
            </span>
        </div>
    );
}

export default function ProfitPanel({ summary, cost }) {
    const profit = cost ? profitSummary(summary.total, cost) : null;
    const margin = profit?.margin != null ? `${(profit.margin * 100).toFixed(1)}%` : "n/a";

    return (
        <div className="bg-white border border-gray-100 rounded-[2rem] p-6 shadow-sm">
            <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Totals</h3>
            <Row label="Orders total" value={formatPrice(summary.ordersTotal)} />
            {summary.adjustmentLines.map((a) => (
                <Row key={a.id} label={a.label || "Adjustment"} value={formatPrice(a.amount)} testId="adjustment-amount" />
            ))}
            <Row label="Invoice total" value={formatPrice(summary.total)} testId="invoice-total" strong />
            {cost && (
                <div className="mt-4 pt-4 border-t border-dashed border-gray-200">
                    <Row label="Cost" value={formatPrice(cost.cost)} />
                    <Row
                        label="Profit"
                        value={`${profit.complete ? "" : "≥ "}${formatPrice(profit.profit)}`}
                        tone={profit.profit < 0 ? "text-red-600" : "text-green-600"}
                    />
                    <Row label="Margin" value={margin} />
                    {!profit.complete && (
                        <p className="text-xs font-bold text-brand-orange mt-2">
                            Cost unknown for {cost.unknownItems} {cost.unknownItems === 1 ? "item" : "items"}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
