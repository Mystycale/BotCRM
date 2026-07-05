import React, { useEffect, useState, useRef } from 'react';
import { api } from '../api';
import { getSocket } from '../socket';

// Nodos fijos del flujo de automatizacion (estilo n8n de solo lectura).
const NODES = [
  { id: 'webhook', label: 'Webhook Meta', icon: '📥', desc: 'Mensajes entrantes de WhatsApp' },
  { id: 'whisper', label: 'Groq Whisper', icon: '🎙️', desc: 'Transcripción de notas de voz' },
  { id: 'llm', label: 'Groq LLM', icon: '🧠', desc: 'Agente IA conversacional' },
  { id: 'whatsapp_out', label: 'WhatsApp Out', icon: '📤', desc: 'Respuestas enviadas' },
  { id: 'db', label: 'PostgreSQL', icon: '🗄️', desc: 'Persistencia de datos' },
  { id: 'summary', label: 'Resumen IA', icon: '📝', desc: 'Resumen de oportunidades' },
  { id: 'pause', label: 'Control de pausa', icon: '⏯️', desc: 'Human-in-the-loop (2 min)' },
  { id: 'calendar', label: 'Calendario', icon: '📅', desc: 'Llamadas agendadas (bot/manual)' },
  { id: 'projects', label: 'Proyectos', icon: '📁', desc: 'Consultas del bot a proyectos' },
  { id: 'guard', label: 'Guardia IA', icon: '🛡️', desc: 'Detección de prompt injection' },
  { id: 'stock', label: 'Stock', icon: '📦', desc: 'Catálogo leído por el bot' },
];

const STATUS_COLORS = { ok: 'text-green-600', error: 'text-red-600', skip: 'text-amber-600' };

function Node({ node, lastEvent, active }) {
  const status = lastEvent?.status;
  const border =
    status === 'error' ? 'border-red-400' : status === 'ok' ? 'border-green-400' : 'border-slate-300';
  return (
    <div
      className={`bg-white rounded-xl border-2 ${border} p-4 shadow-sm w-56 ${active ? 'node-active' : ''}`}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className="text-xl">{node.icon}</span>
        <span className="font-semibold text-sm">{node.label}</span>
        <span
          className={`ml-auto h-2.5 w-2.5 rounded-full ${
            status === 'error' ? 'bg-red-500' : status ? 'bg-green-500' : 'bg-slate-300'
          }`}
        />
      </div>
      <p className="text-[11px] text-slate-400 mb-2">{node.desc}</p>
      {lastEvent ? (
        <p className={`text-[11px] truncate ${STATUS_COLORS[lastEvent.status] || ''}`} title={lastEvent.detail}>
          {lastEvent.detail || lastEvent.status}
        </p>
      ) : (
        <p className="text-[11px] text-slate-300">Sin actividad</p>
      )}
    </div>
  );
}

export default function Dashboard() {
  const [events, setEvents] = useState([]);
  const [lastByModule, setLastByModule] = useState({});
  const [activeNodes, setActiveNodes] = useState({});
  const timeouts = useRef({});

  useEffect(() => {
    api.events(150).then((rows) => {
      setEvents(rows);
      const map = {};
      for (const e of rows) {
        if (!map[e.module]) map[e.module] = { ...e, ts: e.created_at };
      }
      setLastByModule(map);
    });

    const socket = getSocket();
    const onEvent = (e) => {
      setEvents((prev) => [{ ...e, created_at: e.ts, id: `${e.ts}-${Math.random()}` }, ...prev].slice(0, 200));
      setLastByModule((prev) => ({ ...prev, [e.module]: e }));
      setActiveNodes((prev) => ({ ...prev, [e.module]: true }));
      clearTimeout(timeouts.current[e.module]);
      timeouts.current[e.module] = setTimeout(() => {
        setActiveNodes((prev) => ({ ...prev, [e.module]: false }));
      }, 1000);
    };
    socket.on('module:event', onEvent);
    return () => {
      socket.off('module:event', onEvent);
      Object.values(timeouts.current).forEach(clearTimeout);
    };
  }, []);

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-4 bg-white border-b">
        <h2 className="text-xl font-bold">Monitor de automatización</h2>
        <p className="text-xs text-slate-500">
          Flujo en tiempo real: cada nodo se ilumina cuando procesa un evento
        </p>
      </header>
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Flujo principal */}
        <div className="flex items-center gap-2 flex-wrap">
          {['webhook', 'whisper', 'llm', 'whatsapp_out'].map((id, i, arr) => (
            <React.Fragment key={id}>
              <Node
                node={NODES.find((n) => n.id === id)}
                lastEvent={lastByModule[id]}
                active={activeNodes[id]}
              />
              {i < arr.length - 1 && <span className="text-2xl text-slate-400">→</span>}
            </React.Fragment>
          ))}
        </div>
        {/* Modulos de soporte */}
        <div className="flex items-center gap-2 flex-wrap">
          {['db', 'summary', 'pause', 'calendar', 'projects', 'guard', 'stock'].map((id) => (
            <Node
              key={id}
              node={NODES.find((n) => n.id === id)}
              lastEvent={lastByModule[id]}
              active={activeNodes[id]}
            />
          ))}
        </div>
        {/* Log de actividad */}
        <div className="bg-white rounded-xl shadow-sm">
          <h3 className="px-4 py-3 border-b font-semibold text-sm">Actividad reciente</h3>
          <div className="max-h-80 overflow-y-auto divide-y">
            {events.map((e) => (
              <div key={e.id} className="px-4 py-2 flex items-center gap-3 text-xs">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    e.status === 'error' ? 'bg-red-500' : e.status === 'skip' ? 'bg-amber-400' : 'bg-green-500'
                  }`}
                />
                <span className="font-mono text-slate-400 shrink-0">
                  {new Date(e.created_at).toLocaleTimeString('es')}
                </span>
                <span className="font-semibold shrink-0">{e.module}</span>
                <span className="text-slate-500 truncate">{e.detail}</span>
              </div>
            ))}
            {events.length === 0 && (
              <p className="px-4 py-8 text-center text-slate-400 text-sm">Sin eventos todavía</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
