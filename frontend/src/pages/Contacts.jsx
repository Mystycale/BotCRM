import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, PauseCircle, Bot, Globe, MessageCircle } from 'lucide-react';
import { api } from '../api';

function ChannelBadge({ channel }) {
  if (channel === 'web') {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-600 bg-sky-50 px-1.5 py-0.5 rounded-full">
        <Globe size={10} /> Web
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-green-700 bg-green-50 px-1.5 py-0.5 rounded-full">
      <MessageCircle size={10} /> WhatsApp
    </span>
  );
}

function BotBadge({ c }) {
  if (c.bot_paused && c.paused_reason === 'seguridad') {
    return (
      <span className="inline-flex items-center gap-1 text-red-600 text-xs font-semibold bg-red-50 px-2 py-1 rounded-full">
        <Ban size={12} /> Bloqueado
      </span>
    );
  }
  if (c.bot_paused) {
    return (
      <span className="inline-flex items-center gap-1 text-red-600 text-xs font-semibold">
        <PauseCircle size={12} /> Pausado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-green-600 text-xs font-semibold">
      <Bot size={12} /> Activo
    </span>
  );
}

export default function Contacts() {
  const [contacts, setContacts] = useState([]);

  useEffect(() => {
    api.contacts().then(setContacts);
  }, []);

  return (
    <div className="h-full flex flex-col">
      <header className="px-4 py-3 sm:px-6 sm:py-4 bg-white border-b">
        <h2 className="text-lg sm:text-xl font-bold">Clientes</h2>
      </header>
      <div className="flex-1 overflow-y-auto p-3 sm:p-6">
        {contacts.length === 0 && (
          <p className="text-center text-slate-400 py-10 bg-white rounded-xl shadow-sm">
            Todavía no hay clientes. Cuando alguien escriba al WhatsApp aparecerá aquí.
          </p>
        )}

        {/* Tarjetas — mobile/tablet */}
        <div className="grid gap-2 sm:hidden">
          {contacts.map((c) => (
            <Link
              key={c.id}
              to={`/contacts/${c.id}`}
              className="block bg-white rounded-xl p-3 shadow-sm active:bg-slate-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-wa-dark truncate">{c.name || 'Sin nombre'}</span>
                <BotBadge c={c} />
              </div>
              <p className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                <ChannelBadge channel={c.channel} /> {c.wa_id}
              </p>
              <div className="flex items-center justify-between mt-1.5 text-xs text-slate-400">
                <span>{c.company || 'Sin empresa'}</span>
                <span>{c.opportunities_count} oport. · {new Date(c.created_at).toLocaleDateString('es')}</span>
              </div>
            </Link>
          ))}
        </div>

        {/* Tabla — desktop */}
        {contacts.length > 0 && (
          <div className="hidden sm:block bg-white rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">WhatsApp</th>
                  <th className="px-4 py-3">Empresa</th>
                  <th className="px-4 py-3">Oportunidades</th>
                  <th className="px-4 py-3">Bot</th>
                  <th className="px-4 py-3">Desde</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id} className="border-t hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">
                      <Link to={`/contacts/${c.id}`} className="text-wa-dark hover:underline">
                        {c.name || 'Sin nombre'}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-1.5">
                        <ChannelBadge channel={c.channel} /> {c.wa_id}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{c.company || '—'}</td>
                    <td className="px-4 py-3">{c.opportunities_count}</td>
                    <td className="px-4 py-3">
                      <BotBadge c={c} />
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(c.created_at).toLocaleDateString('es')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
