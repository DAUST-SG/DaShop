import React, { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { Plus, Trash2, X } from "lucide-react";
import { formatPrice } from "../../../utils/format.js";
import { errorMessage } from "../../../utils/errorMessage.js";
import { logoFeePerUnit, unitPrice } from "../../../../convex/pricing";

const input = "h-10 w-full rounded-xl border border-gray-200 px-3 text-sm bg-white focus:outline-none focus:border-brand-orange";
const label = "block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1";
const btn = "h-11 px-5 rounded-xl text-xs font-black uppercase tracking-widest transition-all disabled:opacity-50";

const EMPTY = { productId: "", color: "", size: "", hoodieType: "", frontLogo: "", backLogo: "", sideLogo: "", qty: 1 };

function logosFor(product, position) {
    return (product?.logos ?? []).filter((l) => !l.positions || l.positions.includes(position));
}

function Select({ title, value, onChange, options }) {
    if (!options.length) return null;
    return (
        <label className="block">
            <span className={label}>{title}</span>
            <select className={input} value={value} onChange={(e) => onChange(e.target.value)}>
                <option value="">—</option>
                {options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
        </label>
    );
}

// Adds items straight to an invoice. Prices shown here are an estimate; the server
// prices the lines again when they are saved.
export default function AddItemsPanel({ adminToken, invoiceId, onError }) {
    const [open, setOpen] = useState(false);
    const products = useQuery(api.products.list, open ? {} : "skip");
    const addItems = useMutation(api.invoices.addItems);
    const [line, setLine] = useState(EMPTY);
    const [lines, setLines] = useState([]);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);

    const active = useMemo(() => (Array.isArray(products) ? products : []).filter((p) => p.isActive !== false), [products]);
    const byId = useMemo(() => Object.fromEntries(active.map((p) => [p._id, p])), [active]);
    const product = byId[line.productId];

    const set = (patch) => setLine((l) => ({ ...l, ...patch }));
    const pick = (productId) => setLine({ ...EMPTY, productId, qty: line.qty });

    const estimate = (l) => {
        const p = byId[l.productId];
        if (!p) return 0;
        return (unitPrice(p) + logoFeePerUnit(l)) * l.qty;
    };
    const total = lines.reduce((s, l) => s + estimate(l), 0);
    const qtyValid = Number.isInteger(line.qty) && line.qty >= 1 && line.qty <= 99;

    const addLine = () => {
        if (!product || !qtyValid) return;
        setLines((ls) => [...ls, { ...line, key: `${Date.now()}-${ls.length}` }]);
        setLine({ ...EMPTY, productId: line.productId });
    };

    const reset = () => { setOpen(false); setLines([]); setLine(EMPTY); setNote(""); };

    const save = async () => {
        onError?.("");
        setBusy(true);
        try {
            await addItems({
                adminToken,
                invoiceId,
                ...(note.trim() ? { label: note.trim() } : {}),
                items: lines.map((l) => ({
                    productId: l.productId,
                    qty: l.qty,
                    ...(l.color ? { color: l.color } : {}),
                    ...(l.size ? { size: l.size } : {}),
                    ...(l.hoodieType ? { hoodieType: l.hoodieType } : {}),
                    ...(l.frontLogo ? { frontLogo: l.frontLogo } : {}),
                    ...(l.backLogo ? { backLogo: l.backLogo } : {}),
                    ...(l.sideLogo ? { sideLogo: l.sideLogo } : {}),
                })),
            });
            reset();
        } catch (e) {
            onError?.(errorMessage(e));
        } finally {
            setBusy(false);
        }
    };

    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className={`${btn} mt-4 border border-gray-200 hover:border-brand-orange hover:text-brand-orange inline-flex items-center gap-2`}>
                <Plus size={14} /> Add items
            </button>
        );
    }

    const describe = (l) =>
        [l.color, l.size, l.hoodieType, l.frontLogo && `Front: ${l.frontLogo}`, l.backLogo && `Back: ${l.backLogo}`, l.sideLogo && `Side: ${l.sideLogo}`]
            .filter(Boolean)
            .join(" · ");

    return (
        <div className="mt-4 rounded-2xl border border-gray-100 bg-gray-50/60 p-4 space-y-4" data-testid="add-items-panel">
            <div className="flex items-center justify-between">
                <p className="text-xs font-black uppercase tracking-widest text-brand-navy">Add items to this invoice</p>
                <button onClick={reset} aria-label="Close" className="text-gray-400 hover:text-gray-700"><X size={16} /></button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block col-span-2">
                    <span className={label}>Product</span>
                    <select className={input} value={line.productId} onChange={(e) => pick(e.target.value)} aria-label="Product">
                        <option value="">{products === undefined ? "Loading…" : "Choose a product"}</option>
                        {active.map((p) => <option key={p._id} value={p._id}>{p.name} ({formatPrice(unitPrice(p))})</option>)}
                    </select>
                </label>
                <label className="block">
                    <span className={label}>Quantity</span>
                    <input
                        type="number" min={1} max={99} className={input} aria-label="Quantity"
                        value={line.qty}
                        onChange={(e) => set({ qty: e.target.value === "" ? "" : Number(e.target.value) })}
                    />
                </label>
                {product && (
                    <>
                        <Select title="Color" value={line.color} onChange={(color) => set({ color })} options={(product.colors ?? []).map((c) => c.name)} />
                        <Select title="Size" value={line.size} onChange={(size) => set({ size })} options={product.sizes ?? []} />
                        <Select title="Type" value={line.hoodieType} onChange={(hoodieType) => set({ hoodieType })} options={product.hoodieTypes ?? []} />
                        <Select title="Front logo" value={line.frontLogo} onChange={(frontLogo) => set({ frontLogo })} options={logosFor(product, "front").map((l) => l.name)} />
                        <Select title="Back logo" value={line.backLogo} onChange={(backLogo) => set({ backLogo })} options={logosFor(product, "back").map((l) => l.name)} />
                        <Select title="Side logo" value={line.sideLogo} onChange={(sideLogo) => set({ sideLogo })} options={logosFor(product, "side").map((l) => l.name)} />
                    </>
                )}
            </div>
            <button disabled={!product || !qtyValid} onClick={addLine} className={`${btn} bg-white border border-gray-200 hover:border-brand-orange inline-flex items-center gap-2`}>
                <Plus size={14} /> Add line
            </button>

            {lines.length > 0 && (
                <>
                    <ul className="divide-y divide-gray-100 rounded-xl bg-white border border-gray-100">
                        {lines.map((l) => (
                            <li key={l.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                                <div>
                                    <span className="font-bold">{l.qty}x {byId[l.productId]?.name}</span>
                                    {describe(l) && <span className="block text-xs text-gray-500">{describe(l)}</span>}
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="font-bold">{formatPrice(estimate(l))}</span>
                                    <button onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove line" className="text-red-500">
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                    <label className="block">
                        <span className={label}>Note shown as the order name (optional)</span>
                        <input className={input} value={note} maxLength={100} placeholder="e.g. Extra sizes for staff" onChange={(e) => setNote(e.target.value)} />
                    </label>
                    <div className="flex items-center justify-between">
                        <span className="text-sm text-gray-500">Adds <b className="text-brand-navy">{formatPrice(total)}</b> to the invoice</span>
                        <button disabled={busy} onClick={save} className={`${btn} bg-brand-navy text-white hover:bg-brand-orange`}>
                            {busy ? "Adding…" : "Add to invoice"}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
