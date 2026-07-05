import React from 'react';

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
            className="flex-1 border rounded-lg px-2 py-1.5 text-xs"
          />
          <button type="button" onClick={() => removeRow(i)} className="text-red-500 text-xs px-1">✕</button>
        </div>
      ))}
      <button type="button" onClick={addRow} className="text-xs text-wa-dark hover:underline">
        + Agregar campo
      </button>
    </div>
  );
}
