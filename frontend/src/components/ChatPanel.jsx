import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bot, User, Ban, PauseCircle } from 'lucide-react';
import { api } from '../api';
import { getSocket } from '../socket';
import { CHANNEL_META } from '../modules';

function Bubble({ m }) {
  const isIn = m.direction === 'in';
  return (
    <div className={`flex ${isIn ? 'justify-start' : 'justify-end'}`}>
      <div
        className={`max-w-[88%] sm:max-w-[70%] rounded-xl px-3 py-2 text-sm shadow-sm ${
          isIn ? 'bg-white' : m.sender === 'bot' ? 'bg-green-100' : 'bg-sky-100'
        }`}
      >
        {m.sender !== 'cliente' && (
          <p className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 mb-0.5">
            {m.sender === 'bot' ? <Bot size={11} /> : <User size={11} />}
            {m.sender === 'bot' ? 'Bot' : 'Asesor'}
          </p>
        )}
        <p className="whitespace-pre-wrap">{m.content}</p>
        {m.transcription && (
          <p className="mt-1 text-xs italic text-slate-500 border-l-2 border-slate-300 pl-2">
            “{m.transcription}”
          </p>
        )}
        <p className="text-[10px] text-slate-400 text-right mt-1">
          {new Date(m.created_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>
    </div>
  );
}

// Panel de chat de una oportunidad: header con pausa del bot, mensajes en vivo
// y envio manual. Reutilizado por la pagina /chat/:id y por Conversaciones.
// onBack: callback del boton "volver"; backAlwaysVisible: muestra la flecha en
// todos los tamanos (en Conversaciones solo aparece en movil).
export default function ChatPanel({ opportunityId, onBack, backAlwaysVisible = true }) {
  const oppId = Number(opportunityId);
  const [opp, setOpp] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  const load = useCallback(async () => {
    const data = await api.messages(oppId);
    setOpp(data.opportunity);
    setMessages(data.messages);
  }, [oppId]);

  useEffect(() => {
    setOpp(null);
    setMessages([]);
    load();
  }, [load]);

  useEffect(() => {
    const socket = getSocket();
    const onMessage = (p) => {
      if (p.opportunityId === oppId) setMessages((prev) => [...prev, p.message]);
    };
    const onStatus = (p) => {
      setOpp((prev) =>
        prev && prev.contact_id === p.contactId
          ? { ...prev, bot_paused: p.is_paused, paused_reason: p.paused_reason }
          : prev
      );
    };
    const onOpp = (p) => {
      if (p.id === oppId) setOpp((prev) => ({ ...prev, ...p }));
    };
    socket.on('message:new', onMessage);
    socket.on('bot:status', onStatus);
    socket.on('opportunity:update', onOpp);
    return () => {
      socket.off('message:new', onMessage);
      socket.off('bot:status', onStatus);
      socket.off('opportunity:update', onOpp);
    };
  }, [oppId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await api.sendMessage(oppId, text.trim());
      setText('');
    } catch (err) {
      alert(err.message);
    } finally {
      setSending(false);
    }
  };

  const togglePause = async () => {
    if (!opp) return;
    await api.setPause(opp.contact_id, !opp.bot_paused);
  };

  if (!opp) return <div className="p-6 text-slate-500">Cargando…</div>;

  const pauseLabel = opp.bot_paused
    ? opp.paused_reason === 'seguridad'
      ? 'Bloqueado por seguridad'
      : `Bot pausado${opp.paused_reason === 'humano_escribiendo' ? ' (escribiendo)' : ''}`
    : 'IA activa';

  return (
    <div className="h-full flex flex-col min-w-0">
      <header className="px-3 sm:px-6 py-2.5 sm:py-3 bg-white border-b flex items-center gap-2 sm:gap-4">
        {onBack && (
          <button
            onClick={onBack}
            aria-label="Volver"
            className={`shrink-0 p-1.5 -ml-1 rounded-lg hover:bg-slate-100 text-slate-500 ${
              backAlwaysVisible ? '' : 'md:hidden'
            }`}
          >
            <ArrowLeft size={20} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 font-bold truncate text-sm sm:text-base">
            {(() => {
              const meta = CHANNEL_META[opp.channel];
              if (!meta || opp.channel === 'whatsapp') return null;
              const Icon = meta.icon;
              return <Icon size={14} className={`${meta.text} shrink-0`} aria-label={meta.label} />;
            })()}
            <span className="truncate">{opp.contact_name || opp.wa_id}</span>{' '}
            <span className="text-xs font-normal text-slate-400 shrink-0">· #{opp.id}</span>
          </h2>
          <p className="text-xs text-slate-500 truncate hidden sm:block">{opp.summary || 'Sin resumen todavía'}</p>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <Link to={`/contacts/${opp.contact_id}`} className="hidden sm:inline text-xs text-wa-dark hover:underline">
            Ver cliente
          </Link>
          <button
            onClick={togglePause}
            aria-label={`${pauseLabel} — click para ${opp.bot_paused ? 'reactivar' : 'pausar'}`}
            title={`${pauseLabel} — click para ${opp.bot_paused ? 'reactivar' : 'pausar'}`}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              opp.bot_paused
                ? 'bg-red-100 text-red-700 hover:bg-red-200'
                : 'bg-green-100 text-green-700 hover:bg-green-200'
            }`}
          >
            {opp.bot_paused ? (
              opp.paused_reason === 'seguridad' ? <Ban size={14} /> : <PauseCircle size={14} />
            ) : (
              <Bot size={14} />
            )}
            <span className="hidden sm:inline">{pauseLabel} — {opp.bot_paused ? 'reactivar' : 'pausar'}</span>
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 bg-[#e5ddd5]">
        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={send} className="p-2.5 sm:p-3 bg-white border-t flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribir como asesor (pausa el bot 2 min)…"
          className="flex-1 min-w-0 border rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-wa"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="bg-wa-dark hover:bg-wa-deep text-white rounded-full px-4 sm:px-5 py-2 text-sm font-semibold transition-colors disabled:opacity-50 shrink-0"
        >
          Enviar
        </button>
      </form>
    </div>
  );
}
