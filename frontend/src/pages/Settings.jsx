import React, { useEffect, useState } from 'react';
import { Lock, Check, Eye, EyeOff, Plus, Trash2, Copy, KeyRound, AlertTriangle, Cpu, Pencil, Power } from 'lucide-react';
import { api } from '../api';
import { MODULES, BOT_PERMISSION_LABELS, parseModulesConfig, CHANNELS, parseChannelsConfig } from '../modules';

const CREDENTIAL_FIELDS = [
  { key: 'whatsapp_phone_number_id', label: 'Phone Number ID' },
  { key: 'whatsapp_business_account_id', label: 'WhatsApp Business Account ID' },
  { key: 'whatsapp_app_id', label: 'App ID' },
  { key: 'whatsapp_app_secret', label: 'App Secret', secret: true },
  { key: 'whatsapp_access_token', label: 'Access Token (permanente)', secret: true },
  { key: 'whatsapp_webhook_verify_token', label: 'Webhook Verify Token', secret: true },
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

// Encendido/apagado de canales de mensajería + token del bot de Telegram.
function ChannelsSection({ config, onChange, token, onTokenChange }) {
  const [showToken, setShowToken] = useState(false);
  const setChannel = (id, patch) => onChange({ ...config, [id]: { ...config[id], ...patch } });
  return (
    <section className="bg-white rounded-xl shadow-sm p-5 lg:col-span-2">
      <h3 className="flex items-center gap-2 font-semibold">
        <Power size={16} className="text-slate-500" /> Canales de mensajería
      </h3>
      <p className="text-xs text-slate-500 mt-0.5 mb-4">
        Apagá un canal para que el bot deje de <b>recibir y enviar</b> mensajes por su API. Útil para apagar
        WhatsApp (que cobra por mensaje) y dejar solo Telegram, que es gratis.
      </p>
      <div className="divide-y">
        {CHANNELS.map((ch) => {
          const conf = config[ch.id] || { enabled: true };
          const on = conf.enabled !== false;
          return (
            <div key={ch.id} className="py-3">
              <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
                <span className="flex items-center gap-1.5 w-full sm:w-36 font-medium text-sm">
                  <ch.icon size={16} className="text-slate-500 shrink-0" /> {ch.label}
                </span>
                <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => setChannel(ch.id, { enabled: e.target.checked })}
                  />
                  <span className={on ? 'text-green-700 font-semibold' : 'text-slate-400'}>
                    {on ? 'Encendido' : 'Apagado'}
                  </span>
                </label>
                <span className="text-[11px] text-slate-400 sm:ml-auto w-full sm:w-auto sm:text-right">{ch.desc}</span>
              </div>
              {ch.id === 'telegram' && (
                <div className="mt-2.5 sm:pl-[9.75rem]">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Token del bot (de @BotFather)</label>
                  <div className="flex gap-2">
                    <input
                      type={showToken ? 'text' : 'password'}
                      value={token || ''}
                      onChange={(e) => onTokenChange(e.target.value)}
                      placeholder="123456789:ABC-DEF1234ghIkl…"
                      className="flex-1 border rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-wa"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((s) => !s)}
                      aria-label={showToken ? 'Ocultar' : 'Ver'}
                      className="px-3 rounded-lg border text-slate-500 hover:bg-slate-50 shrink-0"
                    >
                      {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Usa long-polling: no necesita webhook ni URL pública. Guardá los cambios y en unos segundos el bot
                    queda activo. El bot conversa, transcribe notas de voz y aparece en Conversaciones igual que WhatsApp.
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Presets de proveedores compatibles con la API de OpenAI (autocompletan la URL).
const PROVIDER_PRESETS = [
  { name: 'Groq', base_url: 'https://api.groq.com/openai/v1' },
  { name: 'NVIDIA', base_url: 'https://integrate.api.nvidia.com/v1' },
  { name: 'OpenAI', base_url: 'https://api.openai.com/v1' },
  { name: 'OpenRouter', base_url: 'https://openrouter.ai/api/v1' },
  { name: 'Together', base_url: 'https://api.together.xyz/v1' },
];

// Los 3 usos de IA del sistema, con ejemplos de modelo.
const AI_USES = [
  { id: 'chat', label: 'Modelo de chat', desc: 'El agente que conversa con los clientes', hint: 'ej: llama-3.3-70b-versatile' },
  { id: 'whisper', label: 'Modelo de transcripción', desc: 'Convierte notas de voz a texto (requiere que el proveedor tenga transcripción)', hint: 'ej: whisper-large-v3-turbo' },
  { id: 'guard', label: 'Modelo del filtro de seguridad', desc: 'Detecta prompt injection (conviene uno pequeño y barato)', hint: 'ej: llama-3.1-8b-instant' },
];

function ProviderModal({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial?.id);
  const [form, setForm] = useState({
    name: initial?.name || '',
    base_url: initial?.base_url || '',
    api_key: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (isEdit) {
        // api_key vacío = no cambiar la existente.
        const body = { name: form.name, base_url: form.base_url };
        if (form.api_key.trim()) body.api_key = form.api_key.trim();
        await api.updateAiProvider(initial.id, body);
      } else {
        await api.createAiProvider({ name: form.name, base_url: form.base_url, api_key: form.api_key });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-md space-y-3">
        <h3 className="font-bold text-lg">{isEdit ? `Editar ${initial.name}` : 'Nuevo proveedor de IA'}</h3>
        {!isEdit && (
          <div>
            <p className="text-xs font-semibold text-slate-600 mb-1">Atajos (autocompletan la URL):</p>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, name: p.name, base_url: p.base_url }))}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200"
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre</label>
          <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej: NVIDIA" className="w-full border rounded-lg px-3 py-2 text-sm" maxLength={60} required />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">URL base (API)</label>
          <input value={form.base_url} onChange={(e) => set('base_url', e.target.value)} placeholder="https://integrate.api.nvidia.com/v1" className="w-full border rounded-lg px-3 py-2 text-sm font-mono" required />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            API Key {isEdit && <span className="font-normal text-slate-400">(dejar en blanco para no cambiarla)</span>}
          </label>
          <input
            type="password"
            value={form.api_key}
            onChange={(e) => set('api_key', e.target.value)}
            placeholder={isEdit ? '•••• guardada' : 'gsk_… / nvapi-… / sk-…'}
            className="w-full border rounded-lg px-3 py-2 text-sm font-mono"
            required={!isEdit}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border">Cancelar</button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </div>
  );
}

function AiProvidersSection() {
  const [providers, setProviders] = useState([]);
  const [assignments, setAssignments] = useState(null);
  const [modal, setModal] = useState(null); // { } nuevo | { provider } editar
  const [savedA, setSavedA] = useState(false);
  const [errA, setErrA] = useState('');
  const [savingA, setSavingA] = useState(false);

  const load = () =>
    Promise.all([api.aiProviders(), api.aiAssignments()]).then(([p, a]) => {
      setProviders(p);
      setAssignments(a);
    });

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const removeProvider = async (p) => {
    if (!confirm(`¿Eliminar el proveedor "${p.name}"?`)) return;
    try {
      await api.deleteAiProvider(p.id);
      load();
    } catch (err) {
      alert(err.message); // ej: está en uso, reasignar primero
    }
  };

  const setAssign = (usage, patch) => {
    setAssignments((prev) => ({ ...prev, [usage]: { ...prev[usage], ...patch } }));
    setSavedA(false);
  };

  const saveAssignments = async () => {
    setSavingA(true);
    setErrA('');
    try {
      await api.saveAiAssignments(assignments);
      setSavedA(true);
    } catch (err) {
      setErrA(err.message);
    } finally {
      setSavingA(false);
    }
  };

  const providerName = (id) => providers.find((p) => p.id === id)?.name || '—';

  return (
    <section className="bg-white rounded-xl shadow-sm p-5 lg:col-span-2 space-y-5">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Cpu size={16} className="text-slate-500" /> Proveedores de IA
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Registrá una o varias IAs compatibles con el formato de OpenAI (Groq, NVIDIA, OpenAI, OpenRouter…) y elegí,
          por cada uso, cuál usar. Las API keys se guardan cifradas en la base de datos.
        </p>
      </div>

      {/* Lista de proveedores */}
      <div className="space-y-2">
        {providers.map((p) => (
          <div key={p.id} className="flex items-center gap-3 border rounded-lg px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm">{p.name}</p>
              <p className="font-mono text-[11px] text-slate-400 truncate">{p.base_url}</p>
            </div>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${p.has_key ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
              {p.has_key ? 'API key ✓' : 'Sin key'}
            </span>
            <button onClick={() => setModal({ provider: p })} aria-label="Editar" className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100">
              <Pencil size={15} />
            </button>
            <button onClick={() => removeProvider(p)} aria-label="Eliminar" className="p-1.5 rounded-lg text-red-500 hover:bg-red-50">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        {providers.length === 0 && <p className="text-sm text-slate-400 py-2">No hay proveedores. Agregá uno para que el bot funcione.</p>}
        <button
          onClick={() => setModal({})}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-wa-dark text-white text-sm font-semibold hover:bg-wa-deep"
        >
          <Plus size={15} /> Agregar proveedor
        </button>
      </div>

      {/* Asignaciones */}
      {assignments && (
        <div className="border-t pt-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h4 className="font-semibold text-sm">Asignación de modelos</h4>
              <p className="text-xs text-slate-500">Elegí qué proveedor y qué modelo usar para cada tarea. Podés mezclar proveedores.</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {savedA && <span className="inline-flex items-center gap-1 text-xs text-green-600 font-semibold"><Check size={13} /> Guardado</span>}
              <button onClick={saveAssignments} disabled={savingA} className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50">
                {savingA ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
          {errA && <p className="text-xs text-red-600 mb-2">{errA}</p>}
          <div className="space-y-3">
            {AI_USES.map((u) => (
              <div key={u.id} className="grid sm:grid-cols-[1fr_auto] gap-2 items-center border rounded-lg p-3">
                <div>
                  <p className="text-sm font-medium">{u.label}</p>
                  <p className="text-[11px] text-slate-400">{u.desc}</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={assignments[u.id].providerId ?? ''}
                    onChange={(e) => setAssign(u.id, { providerId: e.target.value ? Number(e.target.value) : null })}
                    className="border rounded-lg px-2 py-1.5 text-sm bg-white sm:w-36"
                  >
                    <option value="">— sin asignar —</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <input
                    value={assignments[u.id].model}
                    onChange={(e) => setAssign(u.id, { model: e.target.value })}
                    placeholder={u.hint}
                    className="border rounded-lg px-3 py-1.5 text-sm font-mono sm:w-56"
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            Actual: chat → <b>{providerName(assignments.chat.providerId)}</b>, transcripción →{' '}
            <b>{providerName(assignments.whisper.providerId)}</b>, filtro → <b>{providerName(assignments.guard.providerId)}</b>.
          </p>
        </div>
      )}

      {modal && (
        <ProviderModal
          initial={modal.provider}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            load();
          }}
        />
      )}
    </section>
  );
}

// Permisos disponibles para tokens de la API publica. Solo se ofrecen los
// modulos que HOY tienen endpoints publicos; el chat ya hereda internamente
// los permisos del bot (calendario/proyectos/contactos) via la conversacion.
const TOKEN_MODULES = [
  { id: 'chat', label: 'Chat (conversar con el bot)', options: ['none', 'read', 'read_write'] },
  { id: 'stock', label: 'Stock (catálogo, solo lectura)', options: ['none', 'read'] },
];

function ApiTokensSection() {
  const [tokens, setTokens] = useState([]);
  const [creating, setCreating] = useState(false);
  const [newToken, setNewToken] = useState(null); // { token, name } — visible una sola vez
  const [form, setForm] = useState({ name: '', chat: 'read_write', stock: 'none' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const load = () => api.tokens().then(setTokens).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const create = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { token, row } = await api.createToken({
        name: form.name,
        permissions: { chat: form.chat, stock: form.stock },
      });
      setNewToken({ token, name: row.name });
      setCreating(false);
      setForm({ name: '', chat: 'read_write', stock: 'none' });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t) => {
    if (!confirm(`¿Eliminar el token "${t.name}"? Cualquier integración que lo use dejará de funcionar de inmediato.`)) return;
    await api.deleteToken(t.id);
    load();
  };

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(newToken.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* seleccion manual como fallback */
    }
  };

  const permBadges = (p) =>
    TOKEN_MODULES.filter((m) => p?.[m.id] && p[m.id] !== 'none').map((m) => (
      <span key={m.id} className="text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
        {m.id}: {BOT_PERMISSION_LABELS[p[m.id]]}
      </span>
    ));

  return (
    <section className="bg-white rounded-xl shadow-sm p-5 lg:col-span-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <KeyRound size={16} className="text-slate-500" /> Tokens de la API pública
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Para integrar el bot en páginas web u otras apps vía <code>https://api.sanvardevs.men/v1</code>.
            <b> Mensajes</b> = conversación real (usa IA); <b>sondeos</b> = consultas automáticas del widget
            buscando respuestas nuevas (baratas, no usan IA).
          </p>
        </div>
        <button
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-wa-dark text-white text-sm font-semibold hover:bg-wa-deep"
        >
          <Plus size={15} /> Nuevo token
        </button>
      </div>

      <div className="mt-4 divide-y">
        {tokens.map((t) => (
          <div key={t.id} className="py-3 flex items-center gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm truncate">{t.name}</p>
              <p className="font-mono text-xs text-slate-400">{t.token_prefix}••••••••</p>
              <div className="flex flex-wrap gap-1 mt-1">{permBadges(t.permissions)}</div>
            </div>
            <div className="text-right text-xs text-slate-500 shrink-0">
              <p>
                <span className="font-bold text-slate-700">{Number(t.message_count || 0).toLocaleString('es')}</span>{' '}
                mensajes
                <span className="text-slate-400">
                  {' '}· {Math.max(0, Number(t.request_count) - Number(t.message_count || 0)).toLocaleString('es')} sondeos
                </span>
              </p>
              <p className="text-slate-400">
                {t.last_used_at
                  ? `Último uso: ${new Date(t.last_used_at).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                  : 'Nunca usado'}
              </p>
            </div>
            <button
              onClick={() => remove(t)}
              aria-label={`Eliminar token ${t.name}`}
              className="p-2 rounded-lg text-red-500 hover:bg-red-50 shrink-0"
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        {tokens.length === 0 && (
          <p className="py-6 text-center text-sm text-slate-400">
            No hay tokens todavía. Creá uno para integrar el bot a tu página web.
          </p>
        )}
      </div>

      <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex gap-2">
        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
        <span>
          Un token puesto en el JavaScript de una página pública puede ser visto por cualquiera que inspeccione el
          código. Dale solo permiso de <b>chat</b> a esos tokens; nunca lectura de datos internos.
        </span>
      </div>

      <details className="mt-3 rounded-lg border border-slate-200 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold select-none">Cómo usar la API (widget y acceso directo)</summary>
        <div className="mt-3 space-y-3">
          <div>
            <p className="font-semibold mb-1">1. Widget burbuja flotante (esquina de la página):</p>
            <code className="block bg-slate-100 rounded px-2 py-1.5 text-[11px] break-all">
              {'<script src="https://api.sanvardevs.men/v1/widget.js" data-token="botcrm_..." async></script>'}
            </code>
          </div>
          <div>
            <p className="font-semibold mb-1">2. Widget incrustado en una sección (inline):</p>
            <code className="block bg-slate-100 rounded px-2 py-1.5 text-[11px] break-all whitespace-pre-wrap">
              {'<div id="mi-chat"></div>\n<script src="https://api.sanvardevs.men/v1/widget.js" data-token="botcrm_..." data-mode="inline" data-container="#mi-chat" async></script>'}
            </code>
            <p className="text-[11px] text-slate-400 mt-1">
              Opcionales: <code>data-title</code>, <code>data-color</code>, <code>data-height</code> (inline). Funciona
              en cualquier página, incluido localhost.
            </p>
          </div>
          <div>
            <p className="font-semibold mb-1">3. API directa (sin widget, para cualquier app):</p>
            <code className="block bg-slate-100 rounded px-2 py-1.5 text-[11px] break-all whitespace-pre-wrap">
              {'POST https://api.sanvardevs.men/v1/chat/messages\nAuthorization: Bearer botcrm_...\n{"visitor_id":"usuario-123","message":"Hola"}'}
            </code>
            <p className="text-[11px] text-slate-400 mt-1">
              Devuelve la respuesta del bot en la misma llamada. Con <code>GET</code> al mismo endpoint (+
              <code>visitor_id</code> y <code>after_id</code>) se lee la conversación (incluye respuestas del asesor).
              Índice de endpoints en <code>GET /v1</code>; referencia completa en <code>docs/API-PUBLICA.md</code>.
            </p>
          </div>
        </div>
      </details>

      {/* Modal crear token */}
      {creating && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setCreating(false)}>
          <form
            onSubmit={create}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-md space-y-3"
          >
            <h3 className="font-bold text-lg">Nuevo token de API</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre (para identificarlo)</label>
              <input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ej: Widget sitio Sanvar Devs"
                className="w-full border rounded-lg px-3 py-2 text-sm"
                maxLength={80}
                required
              />
            </div>
            {TOKEN_MODULES.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3">
                <span className="text-sm">{m.label}</span>
                <select
                  value={form[m.id]}
                  onChange={(e) => setForm((p) => ({ ...p, [m.id]: e.target.value }))}
                  className="border rounded-lg px-2 py-1.5 text-xs bg-white"
                >
                  {m.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {BOT_PERMISSION_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCreating(false)} className="px-4 py-2 text-sm rounded-lg border">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50"
              >
                {saving ? 'Creando…' : 'Crear token'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal token creado — se muestra UNA sola vez */}
      {newToken && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-lg space-y-3">
            <h3 className="font-bold text-lg">Token creado: {newToken.name}</h3>
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>
                <b>Copialo ahora.</b> Por seguridad no se guarda en texto plano y no vas a poder verlo de nuevo.
              </span>
            </div>
            <div className="flex gap-2">
              <code className="flex-1 min-w-0 bg-slate-900 text-green-300 rounded-lg px-3 py-2.5 text-xs break-all select-all">
                {newToken.token}
              </code>
              <button
                onClick={copyToken}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 rounded-lg border text-sm hover:bg-slate-50"
              >
                {copied ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1">Burbuja flotante (esquina de la página):</p>
              <code className="block bg-slate-100 rounded-lg px-3 py-2 text-[11px] break-all">
                {`<script src="https://api.sanvardevs.men/v1/widget.js" data-token="${newToken.token}" async></script>`}
              </code>
              <p className="text-xs font-semibold text-slate-600 mb-1 mt-2">Incrustado en una sección (modo inline):</p>
              <code className="block bg-slate-100 rounded-lg px-3 py-2 text-[11px] break-all">
                {`<div id="mi-chat"></div>\n<script src="https://api.sanvardevs.men/v1/widget.js" data-token="${newToken.token}" data-mode="inline" data-container="#mi-chat" async></script>`}
              </code>
              <p className="text-[11px] text-slate-400 mt-2">
                También podés consumir la API directo (sin widget): POST/GET a{' '}
                <code>https://api.sanvardevs.men/v1/chat/messages</code> con{' '}
                <code>Authorization: Bearer &lt;token&gt;</code>. Referencia completa en{' '}
                <code>docs/API-PUBLICA.md</code> del proyecto o en <code>GET /v1</code>.
              </p>
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setNewToken(null)}
                className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold"
              >
                Ya lo guardé
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default function Settings() {
  const [values, setValues] = useState(null);
  const [modulesConf, setModulesConf] = useState(null);
  const [channelsConf, setChannelsConf] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.settings().then((s) => {
      setValues(s);
      setModulesConf(parseModulesConfig(s.modules_config));
      setChannelsConf(parseChannelsConfig(s.channels_config));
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

  const onChannelsChange = (conf) => {
    setChannelsConf(conf);
    setValues((prev) => ({ ...prev, channels_config: JSON.stringify(conf) }));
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
        {channelsConf && (
          <ChannelsSection
            config={channelsConf}
            onChange={onChannelsChange}
            token={values.telegram_bot_token}
            onTokenChange={(v) => onChange('telegram_bot_token', v)}
          />
        )}
        <AiProvidersSection />
        <ApiTokensSection />
        <section className="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <h3 className="font-semibold">Credenciales de Meta / WhatsApp</h3>
          <p className="text-xs text-slate-500">
            Estos valores se guardan en la base de datos y se sincronizan con el archivo <code>.env</code>.
            (La configuración de IA ahora está en la sección "Proveedores de IA".)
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
