import React, { useEffect, useState, useCallback } from 'react';
import { Wrench, Package, Gift, Search, X, Tag, Hourglass, Ban, Plus } from 'lucide-react';
import { api } from '../api';
import { getSocket } from '../socket';

const TABS = [
  { id: 'servicio', label: 'Servicios', icon: Wrench },
  { id: 'producto', label: 'Productos', icon: Package },
  { id: 'combo', label: 'Combos', icon: Gift },
];

function fmtPrice(p) {
  return p !== null && p !== undefined && p !== '' ? `$${Number(p).toFixed(2)}` : 'A cotizar';
}

function toLocalInput(date) {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function ItemModal({ kind, item, onClose, onSaved }) {
  const isEdit = Boolean(item);
  const [form, setForm] = useState({
    name: item?.name || '',
    description: item?.description || '',
    price: item?.price ?? '',
    stock_qty: item?.stock_qty ?? 0,
    discount: item?.discount || '',
    active: item?.active ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = {
        name: form.name,
        description: form.description,
        price: form.price === '' ? null : Number(form.price),
        discount: form.discount,
        active: form.active,
      };
      if (kind === 'producto') body.stock_qty = Number(form.stock_qty) || 0;
      if (isEdit) {
        await api.updateStockItem(item.id, body);
      } else {
        await api.createStockItem({ ...body, kind });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`¿Eliminar ${kind} "${item.name}"? Se quitará también de los combos que lo incluyan.`)) return;
    await api.deleteStockItem(item.id);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-md space-y-3 max-h-[90vh] overflow-y-auto"
      >
        <h3 className="font-bold text-lg">
          {isEdit ? `Editar ${kind}` : kind === 'servicio' ? 'Nuevo servicio' : 'Nuevo producto'}
        </h3>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre</label>
          <input value={form.name} onChange={(e) => set('name', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm" required />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Precio (USD, vacío = a cotizar)</label>
            <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => set('price', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          {kind === 'producto' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Cantidad en almacén</label>
              <input type="number" min="0" value={form.stock_qty} onChange={(e) => set('stock_qty', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm" required />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Oferta / descuento</label>
              <input value={form.discount} onChange={(e) => set('discount', e.target.value)} placeholder="Ej: 10% off este mes" className="w-full border rounded-lg px-3 py-2 text-sm" />
            </div>
          )}
        </div>
        {kind === 'producto' && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Oferta / descuento</label>
            <input value={form.discount} onChange={(e) => set('discount', e.target.value)} placeholder="Ej: 2x1, 15% off" className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Descripción / información</label>
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm h-24 resize-none" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
          Activo (visible para el bot)
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-between pt-1">
          {isEdit ? (
            <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Eliminar</button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border">Cancelar</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50">
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function ComboModal({ combo, allItems, onClose, onSaved }) {
  const isEdit = Boolean(combo);
  const [form, setForm] = useState({
    name: combo?.name || '',
    description: combo?.description || '',
    price: combo?.price ?? '',
    limited_time: combo?.limited_time || false,
    expires_at: combo?.expires_at ? toLocalInput(combo.expires_at) : '',
    active: combo?.active ?? true,
    items: combo?.items?.map((i) => ({ item_id: i.item_id, quantity: i.quantity })) || [],
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const toggleItem = (itemId) => {
    setForm((prev) => {
      const exists = prev.items.find((i) => i.item_id === itemId);
      return {
        ...prev,
        items: exists
          ? prev.items.filter((i) => i.item_id !== itemId)
          : [...prev.items, { item_id: itemId, quantity: 1 }],
      };
    });
  };

  const setQty = (itemId, qty) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((i) => (i.item_id === itemId ? { ...i, quantity: Math.max(1, Number(qty) || 1) } : i)),
    }));
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = {
        name: form.name,
        description: form.description,
        price: form.price === '' ? null : Number(form.price),
        limited_time: form.limited_time,
        expires_at: form.limited_time && form.expires_at ? new Date(form.expires_at).toISOString() : null,
        active: form.active,
        items: form.items,
      };
      if (isEdit) {
        await api.updateCombo(combo.id, body);
      } else {
        await api.createCombo(body);
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm(`¿Eliminar el combo "${combo.name}"?`)) return;
    await api.deleteCombo(combo.id);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"
      >
        <h3 className="font-bold text-lg">{isEdit ? `Editar combo` : 'Nuevo combo'}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre del combo</label>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Precio del combo (USD)</label>
            <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => set('price', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Productos y servicios incluidos ({form.items.length} seleccionados)
          </label>
          <div className="border rounded-lg max-h-44 overflow-y-auto divide-y">
            {allItems.filter((i) => i.active).map((i) => {
              const sel = form.items.find((s) => s.item_id === i.id);
              const KindIcon = i.kind === 'servicio' ? Wrench : Package;
              return (
                <div key={i.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <input type="checkbox" checked={Boolean(sel)} onChange={() => toggleItem(i.id)} />
                  <KindIcon size={13} className="text-slate-400 shrink-0" />
                  <span className="flex-1 truncate">{i.name}</span>
                  <span className="text-xs text-slate-400">{fmtPrice(i.price)}</span>
                  {sel && (
                    <input
                      type="number" min="1" value={sel.quantity}
                      onChange={(e) => setQty(i.id, e.target.value)}
                      className="w-14 border rounded px-1.5 py-0.5 text-xs"
                      title="Cantidad"
                    />
                  )}
                </div>
              );
            })}
            {allItems.filter((i) => i.active).length === 0 && (
              <p className="px-3 py-4 text-xs text-slate-400">Primero creá servicios o productos activos.</p>
            )}
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Descripción / información</label>
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm h-20 resize-none" />
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={form.limited_time} onChange={(e) => set('limited_time', e.target.checked)} />
            <Hourglass size={14} className="text-slate-500" /> Especial por tiempo limitado
          </label>
          {form.limited_time && (
            <input
              type="datetime-local"
              value={form.expires_at}
              onChange={(e) => set('expires_at', e.target.value)}
              className="border rounded-lg px-3 py-1.5 text-sm"
              required
            />
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
          Activo (visible para el bot)
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-between pt-1">
          {isEdit ? (
            <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">Eliminar</button>
          ) : <span />}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border">Cancelar</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50">
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function sortList(list, sortBy) {
  const sorted = [...list];
  if (sortBy === 'nombre') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  } else if (sortBy === 'antiguos') {
    sorted.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  } else {
    // recientes (por defecto)
    sorted.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
  return sorted;
}

function matches(entry, term) {
  if (!term) return true;
  const t = term.toLowerCase();
  return (
    entry.name.toLowerCase().includes(t) ||
    (entry.description || '').toLowerCase().includes(t)
  );
}

export default function Stock() {
  const [tab, setTab] = useState('servicio');
  const [items, setItems] = useState([]);
  const [combos, setCombos] = useState([]);
  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('recientes');

  const load = useCallback(async () => {
    const data = await api.stock();
    setItems(data.items);
    setCombos(data.combos);
  }, []);

  useEffect(() => {
    load();
    const socket = getSocket();
    const refresh = () => load();
    socket.on('stock:update', refresh);
    return () => socket.off('stock:update', refresh);
  }, [load]);

  const isExpired = (c) => c.limited_time && c.expires_at && new Date(c.expires_at) < new Date();

  const visibleItems = sortList(items.filter((i) => i.kind === tab && matches(i, search)), sortBy);
  const visibleCombos = sortList(combos.filter((c) => matches(c, search)), sortBy);

  return (
    <div className="h-full flex flex-col">
      <header className="px-4 py-3 sm:px-6 sm:py-4 bg-white border-b flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold">Stock</h2>
          <p className="text-xs text-slate-500 hidden sm:block">El bot lee este catálogo (solo lo activo y no vencido) para responder al cliente</p>
        </div>
        <button
          onClick={() => setModal(tab === 'combo' ? { type: 'combo' } : { type: 'item' })}
          aria-label={tab === 'servicio' ? 'Nuevo servicio' : tab === 'producto' ? 'Nuevo producto' : 'Nuevo combo'}
          className="shrink-0 inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-wa-dark text-white text-sm font-semibold hover:bg-wa-deep"
        >
          <Plus size={16} />
          <span className="hidden sm:inline">
            {tab === 'servicio' ? 'Nuevo servicio' : tab === 'producto' ? 'Nuevo producto' : 'Nuevo combo'}
          </span>
        </button>
      </header>
      <div className="px-3 sm:px-6 pt-3 sm:pt-4 flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-sm font-semibold ${
              tab === t.id ? 'bg-wa-dark text-white' : 'bg-white border hover:bg-slate-50'
            }`}
          >
            <t.icon size={14} />
            {t.label} ({t.id === 'combo' ? combos.length : items.filter((i) => i.kind === t.id).length})
          </button>
        ))}
        <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] flex items-center gap-2 sm:justify-end order-last sm:order-none">
          <div className="relative flex-1 sm:max-w-xs">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Buscar ${tab === 'combo' ? 'combo' : tab}…`}
              className="w-full border rounded-lg pl-9 pr-8 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-wa"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title="Limpiar búsqueda"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="border rounded-lg px-2 sm:px-3 py-2 text-sm bg-white"
            title="Ordenar por"
          >
            <option value="recientes">Más recientes</option>
            <option value="antiguos">Más antiguos</option>
            <option value="nombre">Nombre (A-Z)</option>
          </select>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3 sm:p-6">
        {tab !== 'combo' ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleItems.map((i) => (
              <div
                key={i.id}
                onClick={() => setModal({ type: 'item', item: i })}
                className={`bg-white rounded-xl p-4 shadow-sm cursor-pointer hover:shadow-md transition-shadow ${!i.active ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-sm truncate">{i.name}</span>
                  <span className="text-sm font-bold text-wa-dark shrink-0">{fmtPrice(i.price)}</span>
                </div>
                {tab === 'producto' && (
                  <p className={`text-xs font-semibold ${i.stock_qty > 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {i.stock_qty > 0 ? `${i.stock_qty} en almacén` : 'AGOTADO'}
                  </p>
                )}
                {i.discount && (
                  <p className="flex items-center gap-1 text-xs text-amber-600 font-semibold">
                    <Tag size={11} /> {i.discount}
                  </p>
                )}
                {i.description && <p className="text-xs text-slate-400 line-clamp-2 mt-1">{i.description}</p>}
                {!i.active && <p className="text-[10px] text-slate-400 mt-1">Inactivo (oculto para el bot)</p>}
              </div>
            ))}
            {visibleItems.length === 0 && (
              <p className="text-sm text-slate-400 col-span-full py-8 text-center">
                {search
                  ? `Sin resultados para "${search}".`
                  : `No hay ${tab === 'servicio' ? 'servicios' : 'productos'} todavía.`}
              </p>
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleCombos.map((c) => (
              <div
                key={c.id}
                onClick={() => setModal({ type: 'combo', combo: c })}
                className={`bg-white rounded-xl p-4 shadow-sm cursor-pointer hover:shadow-md transition-shadow ${!c.active || isExpired(c) ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center justify-between mb-1 gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-sm truncate">
                    <Gift size={14} className="text-wa-dark shrink-0" /> {c.name}
                  </span>
                  <span className="text-sm font-bold text-wa-dark shrink-0">{fmtPrice(c.price)}</span>
                </div>
                {c.limited_time && c.expires_at && (
                  <p className={`flex items-center gap-1 text-xs font-semibold ${isExpired(c) ? 'text-red-600' : 'text-amber-600'}`}>
                    {isExpired(c) ? (
                      <>
                        <Ban size={11} /> VENCIDO
                      </>
                    ) : (
                      <>
                        <Hourglass size={11} /> Hasta{' '}
                        {new Date(c.expires_at).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </>
                    )}
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  {c.items.map((i) => (i.quantity > 1 ? `${i.quantity}x ${i.name}` : i.name)).join(' + ') || 'Sin items'}
                </p>
                {c.description && <p className="text-xs text-slate-400 line-clamp-2 mt-1">{c.description}</p>}
                {!c.active && <p className="text-[10px] text-slate-400 mt-1">Inactivo (oculto para el bot)</p>}
              </div>
            ))}
            {visibleCombos.length === 0 && (
              <p className="text-sm text-slate-400 col-span-full py-8 text-center">
                {search ? `Sin resultados para "${search}".` : 'No hay combos todavía.'}
              </p>
            )}
          </div>
        )}
      </div>
      {modal?.type === 'item' && (
        <ItemModal
          kind={tab}
          item={modal.item}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
      {modal?.type === 'combo' && (
        <ComboModal
          combo={modal.combo}
          allItems={items}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
    </div>
  );
}
