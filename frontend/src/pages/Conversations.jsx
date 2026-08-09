import React, { useEffect, useState, useCallback } from 'react';
import { Search, X, Globe, MessageCircle, Send, PauseCircle, Ban, MessagesSquare, Bot, User } from 'lucide-react';
import { api } from '../api';
import { getSocket } from '../socket';
import { CHANNEL_META } from '../modules';
import ChatPanel from '../components/ChatPanel';

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'web', label: 'Web', icon: Globe },
  { id: 'telegram', label: 'Telegram', icon: Send },
];

function timeLabel(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

function Avatar({ name, channel }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const meta = CHANNEL_META[channel] || CHANNEL_META.whatsapp;
  const Icon = meta.icon;
  return (
    <div className="relative shrink-0">
      <div className="w-11 h-11 rounded-full bg-wa-dark/10 text-wa-deep flex items-center justify-center font-bold">
        {initial}
      </div>
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center text-white ${meta.badge}`}
        title={meta.label}
      >
        <Icon size={10} />
      </span>
    </div>
  );
}

export default function Conversations() {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null); // opportunity_id

  const load = useCallback(async () => {
    setItems(await api.conversations());
  }, []);

  useEffect(() => {
    load();
    const socket = getSocket();
    const refresh = () => load();
    socket.on('message:new', refresh);
    socket.on('opportunity:new', refresh);
    socket.on('opportunity:update', refresh);
    socket.on('bot:status', refresh);
    socket.on('contact:update', refresh);
    return () => {
      socket.off('message:new', refresh);
      socket.off('opportunity:new', refresh);
      socket.off('opportunity:update', refresh);
      socket.off('bot:status', refresh);
      socket.off('contact:update', refresh);
    };
  }, [load]);

  const term = search.trim().toLowerCase();
  const filtered = items.filter((c) => {
    if (filter !== 'all' && c.channel !== filter) return false;
    if (!term) return true;
    return (c.name || '').toLowerCase().includes(term) || (c.wa_id || '').toLowerCase().includes(term);
  });

  const senderPrefix = (s) =>
    s === 'humano' ? 'Tú: ' : s === 'bot' ? 'Bot: ' : '';

  return (
    <div className="h-full flex min-w-0">
      {/* Columna izquierda: lista de conversaciones */}
      <aside
        className={`${selected ? 'hidden md:flex' : 'flex'} w-full md:w-80 lg:w-96 shrink-0 flex-col bg-white border-r min-w-0`}
      >
        <div className="p-3 border-b space-y-2.5">
          <h2 className="text-lg font-bold px-1">Conversaciones</h2>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar contacto…"
              className="w-full bg-slate-100 border border-transparent focus:border-slate-300 focus:bg-white rounded-lg pl-9 pr-8 py-2 text-sm focus:outline-none"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <div className="flex gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  filter === f.id ? 'bg-wa-dark text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.icon && <f.icon size={12} />} {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y">
          {filtered.map((c) => (
            <button
              key={c.contact_id}
              onClick={() => c.opportunity_id && setSelected(c.opportunity_id)}
              className={`w-full text-left px-3 py-2.5 flex items-center gap-3 hover:bg-slate-50 transition-colors ${
                selected === c.opportunity_id ? 'bg-slate-100' : ''
              }`}
            >
              <Avatar name={c.name} channel={c.channel} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{c.name || c.wa_id}</span>
                  <span className="text-[10px] text-slate-400 shrink-0">{timeLabel(c.last_message_at)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <p className="flex-1 min-w-0 text-xs text-slate-500 truncate">
                    {c.last_message ? senderPrefix(c.last_sender) + c.last_message : 'Sin mensajes'}
                  </p>
                  {c.bot_paused &&
                    (c.paused_reason === 'seguridad' ? (
                      <Ban size={13} className="text-red-500 shrink-0" aria-label="Bloqueado por seguridad" />
                    ) : (
                      <PauseCircle size={13} className="text-slate-400 shrink-0" aria-label="Bot pausado" />
                    ))}
                </div>
              </div>
            </button>
          ))}
          {filtered.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-slate-400">
              {term
                ? `Sin resultados para "${search}".`
                : filter !== 'all'
                  ? 'No hay conversaciones en este canal.'
                  : 'Todavía no hay conversaciones.'}
            </p>
          )}
        </div>
      </aside>

      {/* Columna derecha: el chat */}
      <main className={`${selected ? 'flex' : 'hidden md:flex'} flex-1 min-w-0`}>
        {selected ? (
          <div className="flex-1 min-w-0">
            <ChatPanel
              key={selected}
              opportunityId={selected}
              onBack={() => setSelected(null)}
              backAlwaysVisible={false}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-3 bg-slate-50">
            <MessagesSquare size={44} strokeWidth={1.2} />
            <p className="text-sm">Elegí una conversación de la lista</p>
            <p className="text-xs flex items-center gap-3">
              <span className="inline-flex items-center gap-1"><Bot size={12} /> bot</span>
              <span className="inline-flex items-center gap-1"><User size={12} /> asesor</span>
              <span className="inline-flex items-center gap-1"><MessageCircle size={12} /> WhatsApp</span>
              <span className="inline-flex items-center gap-1"><Globe size={12} /> web</span>
              <span className="inline-flex items-center gap-1"><Send size={12} /> Telegram</span>
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
