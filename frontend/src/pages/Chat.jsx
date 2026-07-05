import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api';
import { getSocket } from '../socket';

function Bubble({ m }) {
  const isIn = m.direction === 'in';
  const senderLabel = m.sender === 'cliente' ? '' : m.sender === 'bot' ? '🤖 Bot' : '🧑 Asesor';
  return (
    <div className={`flex ${isIn ? 'justify-start' : 'justify-end'}`}>
      <div
        className={`max-w-[70%] rounded-xl px-3 py-2 text-sm shadow-sm ${
          isIn ? 'bg-white' : m.sender === 'bot' ? 'bg-green-100' : 'bg-sky-100'
        }`}
      >
        {senderLabel && <p className="text-[10px] font-semibold text-slate-500 mb-0.5">{senderLabel}</p>}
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

export default function Chat() {
  const { opportunityId } = useParams();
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

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-3 bg-white border-b flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-bold truncate">
            {opp.contact_name || opp.wa_id}{' '}
            <span className="text-xs font-normal text-slate-400">· Oportunidad #{opp.id}</span>
          </h2>
          <p className="text-xs text-slate-500 truncate">{opp.summary || 'Sin resumen todavía'}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link to={`/contacts/${opp.contact_id}`} className="text-xs text-wa-dark hover:underline">
            Ver cliente
          </Link>
          <button
            onClick={togglePause}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              opp.bot_paused
                ? 'bg-red-100 text-red-700 hover:bg-red-200'
                : 'bg-green-100 text-green-700 hover:bg-green-200'
            }`}
          >
            {opp.bot_paused
              ? `${opp.paused_reason === 'seguridad' ? '🚫 Bloqueado por seguridad' : `⏸️ Bot pausado${opp.paused_reason === 'humano_escribiendo' ? ' (escribiendo)' : ''}`} — reactivar`
              : '🤖 IA activa — pausar'}
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#e5ddd5]">
        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={send} className="p-3 bg-white border-t flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribir como asesor humano (pausa el bot por 2 min)…"
          className="flex-1 border rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-wa"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="bg-wa-dark hover:bg-wa-deep text-white rounded-full px-5 py-2 text-sm font-semibold transition-colors disabled:opacity-50"
        >
          Enviar
        </button>
      </form>
    </div>
  );
}
