import React, { useEffect, useState } from 'react';
import { api } from '../api';

const CREDENTIAL_FIELDS = [
  { key: 'whatsapp_phone_number_id', label: 'Phone Number ID' },
  { key: 'whatsapp_business_account_id', label: 'WhatsApp Business Account ID' },
  { key: 'whatsapp_app_id', label: 'App ID' },
  { key: 'whatsapp_app_secret', label: 'App Secret', secret: true },
  { key: 'whatsapp_access_token', label: 'Access Token (permanente)', secret: true },
  { key: 'whatsapp_webhook_verify_token', label: 'Webhook Verify Token', secret: true },
  { key: 'groq_api_key', label: 'Groq API Key', secret: true },
  { key: 'groq_chat_model', label: 'Modelo de chat (Groq)' },
  { key: 'groq_whisper_model', label: 'Modelo de transcripción (Groq)' },
];

function Field({ field, value, onChange }) {
  const [show, setShow] = useState(!field.secret);
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1">{field.label}</label>
      <div className="flex gap-2">
        <input
          type={show ? 'text' : 'password'}
          value={value || ''}
          onChange={(e) => onChange(field.key, e.target.value)}
          className="flex-1 border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-wa"
        />
        {field.secret && (
          <button
            type="button"
            onClick={() => setShow(!show)}
            className="px-3 rounded-lg border text-xs text-slate-500 hover:bg-slate-50"
          >
            {show ? 'Ocultar' : 'Ver'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function Settings() {
  const [values, setValues] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.settings().then(setValues);
  }, []);

  const onChange = (key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await api.saveSettings(values);
      setSaved(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!values) return <div className="p-6 text-slate-500">Cargando…</div>;

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-4 bg-white border-b flex items-center justify-between">
        <h2 className="text-xl font-bold">Ajustes</h2>
        <div className="flex items-center gap-3">
          {saved && <span className="text-xs text-green-600 font-semibold">✓ Guardado (se actualizó el .env)</span>}
          {error && <span className="text-xs text-red-600">{error}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="bg-wa-dark hover:bg-wa-deep text-white rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-6 grid gap-6 lg:grid-cols-2">
        <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <h3 className="font-semibold">Credenciales (Meta y Groq)</h3>
          <p className="text-xs text-slate-500">
            Estos valores se guardan en la base de datos y se sincronizan con el archivo <code>.env</code>.
          </p>
          {CREDENTIAL_FIELDS.map((f) => (
            <Field key={f.key} field={f} value={values[f.key]} onChange={onChange} />
          ))}
        </section>
        <section className="bg-white rounded-xl shadow-sm p-5 flex flex-col">
          <h3 className="font-semibold mb-1">Prompt del agente IA</h3>
          <p className="text-xs text-slate-500 mb-3">
            Personalidad, información de la empresa, catálogo de servicios y reglas del bot.
          </p>
          <textarea
            value={values.system_prompt || ''}
            onChange={(e) => onChange('system_prompt', e.target.value)}
            className="flex-1 min-h-[400px] border rounded-lg p-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-wa resize-none"
          />
        </section>
      </div>
    </div>
  );
}
