import React, { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ArrowLeft, Copy, Check, Download, Trash2, Loader2 } from "lucide-react";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import ProfitPanel from "../../components/admin/invoice/ProfitPanel";
import InvoiceSettingsCard from "../../components/admin/invoice/InvoiceSettingsCard";
import AdjustmentsEditor from "../../components/admin/invoice/AdjustmentsEditor";
import AddItemsPanel from "../../components/admin/invoice/AddItemsPanel";
import { STATUS_STYLES } from "../../components/admin/invoice/statusStyles";
import { formatPrice } from "../../utils/format.js";
import { useAdmin } from "../../context/AdminContext";
import { computeInvoice, computeCost } from "../../../convex/invoiceMath";
import { downloadInvoicePdf } from "../../utils/invoicePdf.js";
import { errorMessage } from "../../utils/errorMessage.js";

const card = "bg-white border border-gray-100 rounded-[2rem] p-6 shadow-sm";
const btn = "h-11 px-5 rounded-xl text-xs font-black uppercase tracking-widest transition-all disabled:opacity-50";

export default function InvoiceDetail() {
    const { id } = useParams();
    const { adminToken, hasPermission } = useAdmin();
    const data = useQuery(api.invoices.get, adminToken ? { adminToken, id } : "skip");
    const update = useMutation(api.invoices.update);
    const close = useMutation(api.invoices.close);
    const reopen = useMutation(api.invoices.reopen);
    const markPaid = useMutation(api.invoices.markPaid);
    const cancel = useMutation(api.invoices.cancel);
    const removeOrder = useMutation(api.invoices.removeOrder);
    const paymentInfo = useQuery(api.settings.getInvoicePaymentInfo, adminToken ? { adminToken } : "skip");

    const [draft, setDraft] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);
    const [pdfBusy, setPdfBusy] = useState(false);

    const invoice = data?.invoice;
    const orders = data?.orders;
    const serverAdjustments = invoice?.adjustments;
    const adjustments = useMemo(() => draft ?? serverAdjustments ?? [], [draft, serverAdjustments]);
    const summary = useMemo(() => (orders ? computeInvoice(orders, adjustments) : null), [orders, adjustments]);
    const cost = useMemo(() => (data?.costLines ? computeCost(data.costLines) : null), [data?.costLines]);

    if (data === undefined) {
        return <div className="p-10 flex justify-center"><LoadingSpinner /></div>;
    }
    if (data === null) {
        return <div className="p-10 text-center font-bold text-gray-500">Invoice not found.</div>;
    }

    const canEdit = hasPermission("invoices") && data.canEdit;
    const canAct = hasPermission("invoices");
    const dirty = draft !== null;

    const run = async (fn) => {
        setError("");
        setBusy(true);
        try {
            await fn();
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    const saveAdjustments = () =>
        run(async () => {
            await update({ adminToken, id, adjustments: draft });
            setDraft(null);
        });

    const saveSettings = (patch) => run(() => update({ adminToken, id, ...patch }));

    const onMarkPaid = () => {
        // The server records the saved total, so confirm that one, not the draft.
        if (!window.confirm(`Mark ${invoice.number} as paid? Total: ${formatPrice(data.summary.total)}. Its orders will move to Paid.`)) return;
        run(() => markPaid({ adminToken, id }));
    };
    const onCancel = () => {
        if (!window.confirm(`Cancel ${invoice.number}? Code orders will be cancelled and manually linked orders return to their previous status.`)) return;
        run(() => cancel({ adminToken, id }));
    };

    const onDownloadPdf = async () => {
        setError("");
        setPdfBusy(true);
        try {
            // Use the saved server summary, never the unsaved draft.
            await downloadInvoicePdf({
                invoice,
                summary: data.summary,
                paymentInfo: paymentInfo ?? "",
            });
        } catch (err) {
            setError(errorMessage(err, "Could not generate the PDF."));
        } finally {
            setPdfBusy(false);
        }
    };

    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(invoice.code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            /* clipboard unavailable */
        }
    };

    const isOpen = invoice.status === "open";

    return (
        <div className="p-4 md:p-8 space-y-6 max-w-6xl mx-auto">
            <Link to="/admin/invoices" className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-400 hover:text-brand-navy">
                <ArrowLeft size={14} /> Invoices
            </Link>

            <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-black text-brand-navy">{invoice.number}</h1>
                <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${STATUS_STYLES[invoice.status]}`}>
                    {invoice.status}
                </span>
                <span className="text-gray-500 font-bold">{invoice.entity.name}</span>
            </div>

            {error && (
                <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-3">
                    <p className="text-red-600 text-xs font-bold">{error}</p>
                </div>
            )}

            <div className={`${card} flex flex-wrap items-center gap-4`}>
                {invoice.code && (
                    <>
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Group code</p>
                            <p className="font-mono text-4xl font-black tracking-[0.3em] text-brand-navy">{invoice.code}</p>
                        </div>
                        <button type="button" onClick={copyCode} className={`${btn} border border-gray-200 inline-flex items-center gap-2`}>
                            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
                        </button>
                    </>
                )}
                <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${isOpen ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"}`}>
                    {isOpen ? "Accepting orders" : "Closed"}
                </span>
            </div>

            <div className="flex flex-wrap gap-2">
                {canAct && isOpen && <button disabled={busy || dirty} title={dirty ? "Save adjustments first" : undefined} onClick={() => run(() => close({ adminToken, id }))} className={`${btn} bg-brand-navy text-white hover:bg-brand-orange`}>Close</button>}
                {canAct && invoice.status === "issued" && <button disabled={busy} onClick={() => run(() => reopen({ adminToken, id }))} className={`${btn} border border-gray-200`}>Reopen</button>}
                {canAct && data.canEdit && <button disabled={busy || dirty} title={dirty ? "Save adjustments first" : undefined} onClick={onMarkPaid} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>Mark paid</button>}
                {canAct && data.canEdit && <button disabled={busy || dirty} title={dirty ? "Save adjustments first" : undefined} onClick={onCancel} className={`${btn} border border-red-200 text-red-600 hover:bg-red-50`}>Cancel</button>}
                <button
                    disabled={dirty || pdfBusy}
                    title={dirty ? "Save adjustments first" : undefined}
                    onClick={onDownloadPdf}
                    className={`${btn} border border-gray-200 inline-flex items-center gap-2`}
                >
                    {pdfBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download PDF
                </button>
            </div>

            <div className="grid lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                    <InvoiceSettingsCard
                        key={JSON.stringify([invoice.entity, invoice.maxItems, invoice.closesAt, invoice.dueDate, invoice.notes])}
                        invoice={invoice}
                        canEdit={canEdit}
                        busy={busy}
                        onSave={saveSettings}
                    />

                    <div className={card}>
                        <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Items</h3>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-[10px] uppercase tracking-widest text-gray-400">
                                    <th className="py-2">Item</th><th className="py-2 text-right">Qty</th>
                                    <th className="py-2 text-right">Unit</th><th className="py-2 text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {summary.lines.map((l) => (
                                    <tr key={`${l.name}|${l.unitPrice}`} className="border-t border-gray-50">
                                        <td className="py-2 font-semibold">{l.name}</td>
                                        <td className="py-2 text-right">{l.qty}</td>
                                        <td className="py-2 text-right">{formatPrice(l.unitPrice)}</td>
                                        <td className="py-2 text-right font-bold">{formatPrice(l.amount)}</td>
                                    </tr>
                                ))}
                                {summary.lines.length === 0 && (
                                    <tr><td colSpan={4} className="py-4 text-center text-gray-400 font-semibold">No items yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                        {canEdit && <AddItemsPanel adminToken={adminToken} invoiceId={id} onError={setError} />}
                    </div>

                    <div className={card}>
                        <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Adjustments</h3>
                        <AdjustmentsEditor value={adjustments} onChange={setDraft} disabled={!canEdit} />
                        {canEdit && (
                            <div className="mt-4 flex gap-2">
                                <button disabled={!dirty || busy} onClick={saveAdjustments} className={`${btn} bg-brand-navy text-white hover:bg-brand-orange`}>Save adjustments</button>
                                {dirty && <button disabled={busy} onClick={() => setDraft(null)} className={`${btn} border border-gray-200`}>Discard</button>}
                            </div>
                        )}
                    </div>

                    <div className={card}>
                        <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Linked orders</h3>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-left text-[10px] uppercase tracking-widest text-gray-400">
                                    <th className="py-2">Order</th><th className="py-2">Member</th><th className="py-2">Items</th><th className="py-2">Status</th><th />
                                </tr>
                            </thead>
                            <tbody>
                                {orders.map((o) => (
                                    <tr key={o._id} className="border-t border-gray-50">
                                        <td className="py-2 font-mono text-xs">{o.orderId}</td>
                                        <td className="py-2">{o.customer.name}</td>
                                        <td className="py-2 text-gray-500">{o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}</td>
                                        <td className="py-2">{o.status}</td>
                                        <td className="py-2 text-right">
                                            {canAct && invoice.status !== "paid" && invoice.status !== "cancelled" && (
                                                <button
                                                    disabled={busy}
                                                    onClick={() => run(() => removeOrder({ adminToken, invoiceId: id, orderId: o._id }))}
                                                    className="inline-flex items-center gap-1 text-xs font-bold text-red-500 hover:underline"
                                                >
                                                    <Trash2 size={14} /> Remove
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div>
                    <ProfitPanel summary={summary} cost={hasPermission("invoices") ? cost : null} />
                </div>
            </div>
        </div>
    );
}
