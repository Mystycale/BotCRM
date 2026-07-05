import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api } from '../api';

const STAGE_LABELS = {
  nuevo: ['Nuevo', 'bg-blue-100 text-blue-700'],
  en_conversacion: ['En conversación', 'bg-amber-100 text-amber-700'],
  ganado: ['Ganado', 'bg-green-100 text-green-700'],
  perdido: ['Perdido', 'bg-red-100 text-red-700'],
};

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
      <div className="flex-1 overflow-y-auto p-6 space-y-3">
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
