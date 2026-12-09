import React, { useState } from "react";

const input = "h-11 px-3 rounded-xl border border-gray-200 text-sm font-semibold w-full disabled:opacity-50";
const label = "text-[10px] font-black uppercase tracking-widest text-gray-400";

const endOfDay = (s) => new Date(`${s}T23:59:59`).getTime();
const pad = (n) => String(n).padStart(2, "0");
const toDateInput = (ts) => {
    if (ts == null) return "";
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toForm = (invoice) => ({
    name: invoice.entity.name ?? "",
    contactName: invoice.entity.contactName ?? "",
    phone: invoice.entity.phone ?? "",
    email: invoice.entity.email ?? "",
    dueDate: toDateInput(invoice.dueDate),
    maxItems: invoice.maxItems == null ? "" : String(invoice.maxItems),
    closesAt: toDateInput(invoice.closesAt),
    notes: invoice.notes ?? "",
});

// Builds the `invoices.update` args for what changed. Clearing the item limit or end
// date sends null; a due date cannot be cleared, only changed.
function buildSettingsPatch(invoice, form) {
    const before = toForm(invoice);
    const patch = {};
    if (["name", "contactName", "phone", "email"].some((k) => form[k].trim() !== before[k].trim())) {
        const entity = { name: form.name.trim() };
        for (const k of ["contactName", "phone", "email"]) if (form[k].trim()) entity[k] = form[k].trim();
        patch.entity = entity;
    }
    if (form.maxItems !== before.maxItems) patch.maxItems = form.maxItems === "" ? null : Number(form.maxItems);
    if (form.closesAt !== before.closesAt) patch.closesAt = form.closesAt === "" ? null : endOfDay(form.closesAt);
    if (form.dueDate !== before.dueDate && form.dueDate !== "") patch.dueDate = endOfDay(form.dueDate);
    if (form.notes.trim() !== before.notes.trim()) patch.notes = form.notes.trim();
    return patch;
}

const dateText = (ts) => (ts == null ? "-" : new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));

function ReadOnly({ invoice }) {
    const e = invoice.entity;
    const rows = [
        ["Entity", e.name], ["Contact", e.contactName], ["Phone", e.phone], ["Email", e.email],
        ["Due date", dateText(invoice.dueDate)], ["Item limit", invoice.maxItems ?? "None"],
        ["End date", dateText(invoice.closesAt)], ["Notes", invoice.notes],
    ];
    return (
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {rows.map(([k, val]) => (
                <div key={k} className={k === "Notes" ? "sm:col-span-2" : undefined}>
                    <dt className={label}>{k}</dt>
                    <dd className="font-semibold text-brand-navy whitespace-pre-wrap">{val || "-"}</dd>
                </div>
            ))}
        </dl>
    );
}

export default function InvoiceSettingsCard({ invoice, canEdit, busy, onSave }) {
    // Remounted by the parent (via key) when the saved values change.
    const [form, setForm] = useState(() => toForm(invoice));
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const patch = buildSettingsPatch(invoice, form);
    const changed = Object.keys(patch).length > 0;

    const field = (text, key, props = {}) => (
        <label className="block">
            <span className={label}>{text}</span>
            <input className={input} value={form[key]} onChange={set(key)} {...props} />
        </label>
    );

    return (
        <div className="bg-white border border-gray-100 rounded-[2rem] p-6 shadow-sm">
            <h3 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-3">Invoice details</h3>
            {!canEdit ? <ReadOnly invoice={invoice} /> : (
                <form
                    className="space-y-3"
                    onSubmit={(e) => { e.preventDefault(); if (changed) onSave(patch); }}
                >
                    {field("Entity name", "name", { required: true, maxLength: 100 })}
                    {field("Contact name", "contactName", { maxLength: 100 })}
                    <div className="grid grid-cols-2 gap-3">
                        {field("Phone", "phone", { maxLength: 100 })}
                        {field("Email", "email", { type: "email", maxLength: 200 })}
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        {field("Item limit", "maxItems", { type: "number", min: "1" })}
                        {field("End date", "closesAt", { type: "date" })}
                        {field("Due date", "dueDate", { type: "date" })}
                    </div>
                    <label className="block">
                        <span className={label}>Notes</span>
                        <textarea className={`${input} h-20 py-2`} value={form.notes} maxLength={1000} onChange={set("notes")} />
                    </label>
                    <button
                        type="submit"
                        disabled={!changed || busy || form.name.trim().length < 2}
                        className="h-11 px-5 rounded-xl text-xs font-black uppercase tracking-widest bg-brand-navy text-white hover:bg-brand-orange transition-all disabled:opacity-50"
                    >
                        Save details
                    </button>
                </form>
            )}
        </div>
    );
}
