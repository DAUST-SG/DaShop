import React from "react";
import { Plus, Trash2, ArrowUp, ArrowDown } from "lucide-react";

const inputCls = "h-10 px-3 rounded-xl border border-gray-200 text-sm font-semibold bg-white disabled:bg-gray-50";

export default function AdjustmentsEditor({ value, onChange, disabled }) {
    const patch = (i, changes) => onChange(value.map((a, idx) => (idx === i ? { ...a, ...changes } : a)));
    const move = (i, dir) => {
        const j = i + dir;
        if (j < 0 || j >= value.length) return;
        const next = [...value];
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
    };
    const add = () =>
        onChange([...value, { id: crypto.randomUUID(), label: "", kind: "discount", mode: "fixed", value: 0 }]);

    return (
        <div className="space-y-3">
            {value.length === 0 && <p className="text-sm text-gray-400 font-semibold">No adjustments.</p>}
            {value.map((a, i) => (
                <div key={a.id} className="flex flex-wrap items-center gap-2">
                    <input
                        aria-label="Label"
                        className={`${inputCls} flex-1 min-w-[140px]`}
                        placeholder="Label"
                        value={a.label}
                        disabled={disabled}
                        onChange={(e) => patch(i, { label: e.target.value })}
                    />
                    <select
                        aria-label="Kind"
                        className={inputCls}
                        value={a.kind}
                        disabled={disabled}
                        onChange={(e) => patch(i, { kind: e.target.value })}
                    >
                        <option value="discount">Discount</option>
                        <option value="fee">Fee</option>
                    </select>
                    <select
                        aria-label="Mode"
                        className={inputCls}
                        value={a.mode}
                        disabled={disabled}
                        onChange={(e) => {
                            const mode = e.target.value;
                            patch(i, mode === "percent" ? { mode, value: Math.min(100, a.value) } : { mode });
                        }}
                    >
                        <option value="fixed">Fixed</option>
                        <option value="percent">Percent</option>
                    </select>
                    <input
                        aria-label="Value"
                        type="number"
                        min="0"
                        max={a.mode === "percent" ? 100 : undefined}
                        step="1"
                        className={`${inputCls} w-28`}
                        value={a.value}
                        disabled={disabled}
                        onChange={(e) => {
                            const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
                            patch(i, { value: a.mode === "percent" ? Math.min(100, n) : n });
                        }}
                    />
                    {!disabled && (
                        <div className="flex gap-1">
                            <button type="button" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0} className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-30"><ArrowUp size={16} /></button>
                            <button type="button" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === value.length - 1} className="p-2 rounded-lg hover:bg-gray-100 disabled:opacity-30"><ArrowDown size={16} /></button>
                            <button type="button" aria-label="Remove adjustment" onClick={() => onChange(value.filter((_, idx) => idx !== i))} className="p-2 rounded-lg text-red-500 hover:bg-red-50"><Trash2 size={16} /></button>
                        </div>
                    )}
                </div>
            ))}
            {!disabled && (
                <button type="button" onClick={add} className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-brand-orange hover:underline">
                    <Plus size={14} /> Add adjustment
                </button>
            )}
        </div>
    );
}
