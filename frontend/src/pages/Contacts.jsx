import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

export default function Contacts() {
  const [contacts, setContacts] = useState([]);

  useEffect(() => {
    api.contacts().then(setContacts);
  }, []);

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-4 bg-white border-b">
        <h2 className="text-xl font-bold">Clientes</h2>
      </header>
      <div className="flex-1 overflow-y-auto p-6">
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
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
                  <td className="px-4 py-3">{c.wa_id}</td>
                  <td className="px-4 py-3 text-slate-500">{c.company || '—'}</td>
                  <td className="px-4 py-3">{c.opportunities_count}</td>
                  <td className="px-4 py-3">
                    {c.bot_paused ? (
                      c.paused_reason === 'seguridad' ? (
                        <span className="text-red-600 text-xs font-semibold bg-red-50 px-2 py-1 rounded-full">
                          🚫 Bloqueado por seguridad
                        </span>
                      ) : (
                        <span className="text-red-600 text-xs font-semibold">⏸️ Pausado</span>
                      )
                    ) : (
                      <span className="text-green-600 text-xs font-semibold">🤖 Activo</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(c.created_at).toLocaleDateString('es')}
                  </td>
                </tr>
              ))}
              {contacts.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Todavía no hay clientes. Cuando alguien escriba al WhatsApp aparecerá aquí.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
