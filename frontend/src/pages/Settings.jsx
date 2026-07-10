import React, { useEffect, useState } from 'react';
import { Lock, Check, Eye, EyeOff } from 'lucide-react';
import { api } from '../api';
import { MODULES, BOT_PERMISSION_LABELS, parseModulesConfig } from '../modules';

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
  { key: 'groq_guard_model', label: 'Modelo del filtro de seguridad (Groq)' },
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
            aria-label={show ? 'Ocultar' : 'Ver'}
            className="px-3 rounded-lg border text-slate-500 hover:bg-slate-50 shrink-0"
          >
            {show ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </div>
    </div>
  );
}

function ModulesSection({ config, onChange }) {
  const setModule = (id, patch) => {
    onChange({ ...config, [id]: { ...config[id], ...patch } });
  };
  return (
    <section className="bg-white rounded-xl shadow-sm p-5 lg:col-span-2">
      <h3 className="font-semibold mb-1">Módulos</h3>
      <p className="text-xs text-slate-500 mb-4">
        Un módulo desactivado desaparece del menú lateral y el bot pierde todo acceso a él.
        El permiso del bot controla qué puede hacer la IA con la información de cada módulo.
      </p>
      <div className="divide-y">
        {MODULES.map((m) => {
          const conf = config[m.id] || { enabled: true };
          return (
            <div key={m.id} className="py-3 flex items-center gap-3 sm:gap-4 flex-wrap">
              <span className="flex items-center gap-1.5 w-full sm:w-40 font-medium text-sm">
                <m.icon size={16} className="text-slate-500 shrink-0" /> {m.label}
              </span>
              <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={conf.enabled !== false}
                  onChange={(e) => setModule(m.id, { enabled: e.target.checked })}
                />
                <span className={conf.enabled !== false ? 'text-green-700 font-semibold' : 'text-slate-400'}>
                  {conf.enabled !== false ? 'Activado' : 'Desactivado'}
                </span>
              </label>
              {m.botOptions && (
                <div className="flex items-center gap-2 ml-auto">
                  <span className="text-xs text-slate-500">Permiso del bot:</span>
                  <select
                    value={conf.bot || 'none'}
                    disabled={conf.enabled === false}
                    onChange={(e) => setModule(m.id, { bot: e.target.value })}
                    className="border rounded-lg px-2 py-1.5 text-xs bg-white disabled:opacity-40"
                  >
                    {m.botOptions.map((opt) => (
                      <option key={opt} value={opt}>{BOT_PERMISSION_LABELS[opt]}</option>
                    ))}
                  </select>
                </div>
              )}
              {!m.botOptions && m.botFixed && (
                <div className="flex items-center gap-2 sm:ml-auto" title="El bot crea y actualiza oportunidades como parte del flujo de mensajes; este acceso no se puede desactivar.">
                  <span className="text-xs text-slate-500">Permiso del bot:</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold bg-slate-100 text-slate-600 px-2 py-1.5 rounded-lg">
                    <Lock size={11} /> {BOT_PERMISSION_LABELS[m.botFixed]} (fijo)
                  </span>
                </div>
              )}
              {!m.botOptions && !m.botFixed && (
                <span className="text-xs text-slate-300 ml-auto">El bot no usa este módulo</span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function Settings() {
  const [values, setValues] = useState(null);
  const [modulesConf, setModulesConf] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.settings().then((s) => {
      setValues(s);
      setModulesConf(parseModulesConfig(s.modules_config));
    });
  }, []);

  const onChange = (key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const onModulesChange = (conf) => {
    setModulesConf(conf);
    setValues((prev) => ({ ...prev, modules_config: JSON.stringify(conf) }));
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
      <header className="px-4 py-3 sm:px-6 sm:py-4 bg-white border-b flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg sm:text-xl font-bold">Ajustes</h2>
        <div className="flex items-center gap-2 sm:gap-3">
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs text-green-600 font-semibold">
              <Check size={13} /> <span className="hidden sm:inline">Guardado (se actualizó el .env)</span>
              <span className="sm:hidden">Guardado</span>
            </span>
          )}
          {error && <span className="text-xs text-red-600">{error}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="bg-wa-dark hover:bg-wa-deep text-white rounded-lg px-4 sm:px-5 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 grid gap-4 sm:gap-6 lg:grid-cols-2">
        {modulesConf && <ModulesSection config={modulesConf} onChange={onModulesChange} />}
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
