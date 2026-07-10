import React from 'react';
import { X, Plus } from 'lucide-react';

export default function FieldsEditor({ fields, onChange }) {
  const entries = Object.entries(fields || {});
  const update = (idx, key, value) => {
    const next = entries.map(([k, v], i) => (i === idx ? [key, value] : [k, v]));
    onChange(Object.fromEntries(next.filter(([k]) => k !== '')));
  };
  const addRow = () => onChange({ ...fields, '': '' });
  const removeRow = (idx) => {
    onChange(Object.fromEntries(entries.filter((_, i) => i !== idx)));
  };
  return (
    <div className="space-y-2">
      {entries.map(([k, v], i) => (
        <div key={i} className="flex gap-2">
          <input
            value={k}
            onChange={(e) => update(i, e.target.value, v)}
            placeholder="Campo (ej: RNC)"
            className="w-2/5 border rounded-lg px-2 py-1.5 text-xs"
          />
          <input
            value={v}
            onChange={(e) => update(i, k, e.target.value)}
            placeholder="Valor"
            className="flex-1 min-w-0 border rounded-lg px-2 py-1.5 text-xs"
          />
          <button type="button" onClick={() => removeRow(i)} aria-label="Quitar campo" className="text-red-500 px-1 shrink-0">
            <X size={15} />
          </button>
        </div>
      ))}
      <button type="button" onClick={addRow} className="inline-flex items-center gap-1 text-xs text-wa-dark hover:underline">
        <Plus size={13} /> Agregar campo
      </button>
    </div>
  );
}
