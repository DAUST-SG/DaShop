import { errorMessage } from "../../utils/errorMessage.js";
import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Plus, X } from "lucide-react";
import LoadingSpinner from "../../components/ui/LoadingSpinner";
import { STATUS_STYLES } from "../../components/admin/invoice/statusStyles";
import { formatPrice } from "../../utils/format.js";
import { useAdmin } from "../../context/AdminContext";

const card = "bg-white border border-gray-100 rounded-[2rem] p-6 shadow-sm";
const input = "h-11 px-3 rounded-xl border border-gray-200 text-sm font-semibold w-full";
const endOfDay = (s) => new Date(`${s}T23:59:59`).getTime();

function NewInvoiceModal({ onClose }) {
    const { adminToken } = useAdmin();
    const create = useMutation(api.invoices.create);
    const navigate = useNavigate();
    const [form, setForm] = useState({ name: "", contactName: "", phone: "", email: "", maxItems: "", closesAt: "", dueDate: "", notes: "" });
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setError("");
        setSaving(true);
        try {
            const entity = { name: form.name.trim() };
            for (const k of ["contactName", "phone", "email"]) if (form[k].trim()) entity[k] = form[k].trim();
            const args = { adminToken, entity };
            if (form.maxItems) args.maxItems = Number(form.maxItems);
            if (form.closesAt) args.closesAt = endOfDay(form.closesAt);
            if (form.dueDate) args.dueDate = endOfDay(form.dueDate);
            if (form.notes.trim()) args.notes = form.notes.trim();
            const res = await create(args);
            navigate(`/admin/invoices/${res.id}`);
        } catch (err) {
            setError(errorMessage(err, "Could not create the invoice."));
            setSaving(false);
        }
    };

    const field = (label, key, props = {}) => (
        <label className="block">
            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">{label}</span>
            <input className={input} value={form[key]} onChange={set(key)} {...props} />
        </label>
    );

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form onSubmit={submit} className="bg-white rounded-[2rem] p-6 w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-center">
                    <h2 className="text-lg font-black text-brand-navy">New invoice</h2>
                    <button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
                </div>
                {field("Entity name *", "name", { required: true })}
                {field("Contact name", "contactName")}
                <div className="grid grid-cols-2 gap-3">{field("Phone", "phone")}{field("Email", "email", { type: "email" })}</div>
                <div className="grid grid-cols-3 gap-3">
                    {field("Item limit", "maxItems", { type: "number", min: "1" })}
                    {field("End date", "closesAt", { type: "date" })}
                    {field("Due date", "dueDate", { type: "date" })}
                </div>
                <label className="block">
                    <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Notes</span>
                    <textarea className={`${input} h-20 py-2`} value={form.notes} onChange={set("notes")} />
                </label>
                {error && <p role="alert" className="text-red-600 text-xs font-bold">{error}</p>}
                <button type="submit" disabled={saving || !form.name.trim()} className="h-11 px-5 rounded-xl bg-brand-navy text-white text-xs font-black uppercase tracking-widest hover:bg-brand-orange disabled:opacity-50">
                    Create invoice
                </button>
            </form>
        </div>
    );
}

function PaymentInfoCard() {
    const { adminToken } = useAdmin();
    const saved = useQuery(api.settings.getInvoicePaymentInfo, adminToken ? { adminToken } : "skip");
    const save = useMutation(api.settings.updateInvoicePaymentInfo);
    const [text, setText] = useState("");
    const [msg, setMsg] = useState("");

    useEffect(() => {
        if (saved !== undefined) setText(saved);
    }, [saved]);

    const onSave = async () => {
        setMsg("");
        try {
            await save({ adminToken, text });
            setMsg("Saved.");
        } catch (err) {
            setMsg(errorMessage(err, "Could not save."));
        }
    };

    return (
        <div className={card}>
            <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Payment details</h3>
            <textarea
                aria-label="Payment details"
                className={`${input} h-28 py-2`}
                placeholder="Bank / mobile money details printed on invoices"
                value={text}
                onChange={(e) => setText(e.target.value)}
            />
            <div className="mt-3 flex items-center gap-3">
                <button onClick={onSave} className="h-11 px-5 rounded-xl bg-brand-navy text-white text-xs font-black uppercase tracking-widest hover:bg-brand-orange">Save</button>
                {msg && <span className="text-xs font-bold text-gray-500">{msg}</span>}
            </div>
        </div>
    );
}

export default function Invoices() {
    const { adminToken, hasPermission } = useAdmin();
    const canEdit = hasPermission("invoices");
    const invoices = useQuery(api.invoices.list, adminToken ? { adminToken } : "skip");
    const [showNew, setShowNew] = useState(false);

    return (
        <div className="p-4 md:p-8 space-y-6 max-w-6xl mx-auto">
            <div className="flex items-center justify-between">
                <h1 className="text-2xl font-black text-brand-navy">Invoices</h1>
                {canEdit && (
                    <button onClick={() => setShowNew(true)} className="h-11 px-5 rounded-xl bg-brand-navy text-white text-xs font-black uppercase tracking-widest hover:bg-brand-orange inline-flex items-center gap-2">
                        <Plus size={14} /> New invoice
                    </button>
                )}
            </div>

            <div className={`${card} overflow-x-auto`}>
                {invoices === undefined ? (
                    <div className="flex justify-center p-6"><LoadingSpinner /></div>
                ) : (
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-left text-[10px] uppercase tracking-widest text-gray-400">
                                <th className="py-2">Number</th><th className="py-2">Entity</th><th className="py-2">Status</th>
                                <th className="py-2 text-right">Orders</th><th className="py-2 text-right">Items</th>
                                <th className="py-2 text-right">Total</th><th className="py-2 text-right">Created</th>
                            </tr>
                        </thead>
                        <tbody>
                            {invoices.map((inv) => (
                                <tr key={inv._id} className="border-t border-gray-50 hover:bg-gray-50">
                                    <td className="py-3"><Link className="font-mono font-bold text-brand-navy hover:text-brand-orange" to={`/admin/invoices/${inv._id}`}>{inv.number}</Link></td>
                                    <td className="py-3 font-semibold">{inv.entity.name}</td>
                                    <td className="py-3"><span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${STATUS_STYLES[inv.status]}`}>{inv.status}</span></td>
                                    <td className="py-3 text-right">{inv.orderCount}</td>
                                    <td className="py-3 text-right">{inv.itemCount}</td>
                                    <td className="py-3 text-right font-bold">{formatPrice(inv.total)}</td>
                                    <td className="py-3 text-right text-gray-500">{new Date(inv.createdAt).toLocaleDateString()}</td>
                                </tr>
                            ))}
                            {invoices.length === 0 && (
                                <tr><td colSpan={7} className="py-6 text-center text-gray-400 font-semibold">No invoices yet.</td></tr>
                            )}
                        </tbody>
                    </table>
                )}
            </div>

            {canEdit && <PaymentInfoCard />}
            {showNew && <NewInvoiceModal onClose={() => setShowNew(false)} />}
        </div>
    );
}
