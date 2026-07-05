import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import FieldsEditor from '../components/FieldsEditor';

const STAGE_LABELS = {
  nuevo: ['Nuevo', 'bg-blue-100 text-blue-700'],
  en_conversacion: ['En conversación', 'bg-amber-100 text-amber-700'],
  ganado: ['Ganado', 'bg-green-100 text-green-700'],
  perdido: ['Perdido', 'bg-red-100 text-red-700'],
};

function EditContactForm({ contact, onSaved }) {
  const [form, setForm] = useState({
    name: contact.name || '',
    email: contact.email || '',
    company: contact.company || '',
    notes: contact.notes || '',
    custom_fields: contact.custom_fields || {},
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setSaved(false);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.updateContact(contact.id, form);
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="bg-white rounded-xl shadow-sm p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">Datos del cliente</h3>
        <div className="flex items-center gap-3">
          {saved && <span className="text-xs text-green-600 font-semibold">✓ Guardado</span>}
          {error && <span className="text-xs text-red-600">{error}</span>}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-wa-dark text-white text-xs font-semibold hover:bg-wa-deep disabled:opacity-50"
          >
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre</label>
          <input
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            WhatsApp <span className="font-normal text-slate-400">(no editable)</span>
          </label>
          <input
            value={contact.wa_id}
            disabled
            className="w-full border rounded-lg px-3 py-2 text-sm bg-slate-50 text-slate-400 cursor-not-allowed"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
          <input
            type="email"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa</label>
          <input
            value={form.company}
            onChange={(e) => set('company', e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Campos personalizados</label>
        <FieldsEditor fields={form.custom_fields} onChange={(f) => set('custom_fields', f)} />
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Notas internas</label>
        <textarea
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          placeholder="Notas privadas sobre este cliente (el bot no las ve)"
          className="w-full border rounded-lg px-3 py-2 text-sm h-20 resize-none"
        />
      </div>
    </form>
  );
}

export default function ContactDetail() {
  const { id } = useParams();
  const [contact, setContact] = useState(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setContact(await api.contact(Number(id)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!contact) return <div className="p-6 text-slate-500">Cargando…</div>;

  const togglePause = async () => {
    await api.setPause(contact.id, !contact.bot_status.is_paused);
    load();
  };

  const newOpportunity = async () => {
    const opp = await api.createOpportunity(contact.id);
    navigate(`/chat/${opp.id}`);
  };

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-4 bg-white border-b flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">{contact.name || 'Sin nombre'}</h2>
          <p className="text-sm text-slate-500">{contact.wa_id}</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={togglePause}
            className={`px-3 py-2 rounded-lg text-sm font-semibold ${
              contact.bot_status.is_paused
                ? 'bg-red-100 text-red-700 hover:bg-red-200'
                : 'bg-green-100 text-green-700 hover:bg-green-200'
            }`}
          >
            {contact.bot_status.is_paused ? '⏸️ Bot pausado — reactivar' : '🤖 IA activa — pausar'}
          </button>
          <button
            onClick={newOpportunity}
            className="px-3 py-2 rounded-lg text-sm font-semibold bg-wa-dark text-white hover:bg-wa-deep"
          >
            + Nueva oportunidad
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        <EditContactForm contact={contact} onSaved={load} />
        <h3 className="font-semibold text-slate-600 text-sm uppercase">
          Historial de oportunidades ({contact.opportunities.length})
        </h3>
        {contact.opportunities.map((o) => {
          const [label, cls] = STAGE_LABELS[o.stage] || ['?', ''];
          return (
            <Link
              key={o.id}
              to={`/chat/${o.id}`}
              className="block bg-white rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm">Oportunidad #{o.id}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>
              </div>
              <p className="text-sm text-slate-600">{o.summary || 'Sin resumen'}</p>
              <p className="text-xs text-slate-400 mt-2">
                Creada: {new Date(o.created_at).toLocaleString('es')}
                {o.closed_at && ` · Cerrada: ${new Date(o.closed_at).toLocaleString('es')}`}
              </p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
