import React, { useEffect, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Plus, Bot } from 'lucide-react';
import { api } from '../api';
import { getSocket } from '../socket';

const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const STATUS_STYLES = {
  agendada: 'bg-blue-100 text-blue-700',
  completada: 'bg-green-100 text-green-700',
  cancelada: 'bg-slate-100 text-slate-400 line-through',
};

function toLocalInputValue(date) {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function Modal({ appointment, defaultDate, contacts, onClose, onSaved }) {
  const isEdit = Boolean(appointment);
  const [form, setForm] = useState(() => ({
    contact_id: appointment?.contact_id || contacts[0]?.id || '',
    title: appointment?.title || '',
    scheduled_at: appointment
      ? toLocalInputValue(appointment.scheduled_at)
      : defaultDate
        ? `${defaultDate}T10:00`
        : toLocalInputValue(new Date()),
    duration_minutes: appointment?.duration_minutes || 30,
    notes: appointment?.notes || '',
    status: appointment?.status || 'agendada',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const scheduledIso = new Date(form.scheduled_at).toISOString();
      if (isEdit) {
        await api.updateAppointment(appointment.id, {
          title: form.title,
          scheduled_at: scheduledIso,
          notes: form.notes,
          status: form.status,
        });
      } else {
        await api.createAppointment({
          contact_id: Number(form.contact_id),
          title: form.title,
          scheduled_at: scheduledIso,
          duration_minutes: Number(form.duration_minutes),
          notes: form.notes,
        });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm('¿Eliminar esta cita?')) return;
    await api.deleteAppointment(appointment.id);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl p-5 sm:p-6 w-full max-w-md space-y-3 max-h-[90vh] overflow-y-auto"
      >
        <h3 className="font-bold text-lg">{isEdit ? `Editar cita #${appointment.id}` : 'Nueva llamada'}</h3>
        {!isEdit && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Cliente</label>
            <select
              value={form.contact_id}
              onChange={(e) => set('contact_id', e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
              required
            >
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || c.wa_id} ({c.wa_id})
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Tema</label>
          <input
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder="Ej: Cotización de tienda en línea"
            required
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Fecha y hora</label>
            <input
              type="datetime-local"
              value={form.scheduled_at}
              onChange={(e) => set('scheduled_at', e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              {isEdit ? 'Estado' : 'Duración (min)'}
            </label>
            {isEdit ? (
              <select
                value={form.status}
                onChange={(e) => set('status', e.target.value)}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                <option value="agendada">Agendada</option>
                <option value="completada">Completada</option>
                <option value="cancelada">Cancelada</option>
              </select>
            ) : (
              <input
                type="number"
                min="10"
                step="5"
                value={form.duration_minutes}
                onChange={(e) => set('duration_minutes', e.target.value)}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            )}
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notas</label>
          <textarea
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm h-20 resize-none"
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-between pt-1">
          {isEdit ? (
            <button type="button" onClick={remove} className="text-sm text-red-600 hover:underline">
              Eliminar
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm rounded-lg bg-wa-dark text-white font-semibold disabled:opacity-50"
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function Calendar() {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [appointments, setAppointments] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [modal, setModal] = useState(null); // {appointment} | {defaultDate}

  const load = useCallback(async () => {
    const from = new Date(cursor.year, cursor.month, 1).toISOString();
    const to = new Date(cursor.year, cursor.month + 1, 1).toISOString();
    setAppointments(await api.appointments(from, to));
  }, [cursor]);

  useEffect(() => {
    load();
    api.contacts().then(setContacts);
    const socket = getSocket();
    const refresh = () => load();
    socket.on('appointment:new', refresh);
    socket.on('appointment:update', refresh);
    socket.on('appointment:delete', refresh);
    return () => {
      socket.off('appointment:new', refresh);
      socket.off('appointment:update', refresh);
      socket.off('appointment:delete', refresh);
    };
  }, [load]);

  const firstDay = new Date(cursor.year, cursor.month, 1);
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  // Lunes = 0 … Domingo = 6
  const offset = (firstDay.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const byDay = {};
  for (const a of appointments) {
    const dt = new Date(a.scheduled_at);
    if (dt.getFullYear() === cursor.year && dt.getMonth() === cursor.month) {
      const day = dt.getDate();
      (byDay[day] = byDay[day] || []).push(a);
    }
  }

  const today = new Date();
  const isToday = (d) =>
    d === today.getDate() && cursor.month === today.getMonth() && cursor.year === today.getFullYear();

  const move = (delta) => {
    setCursor((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const upcoming = appointments
    .filter((a) => a.status === 'agendada' && new Date(a.scheduled_at) >= new Date())
    .slice(0, 8);

  const dateStr = (d) =>
    `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  return (
    <div className="h-full flex flex-col">
      <header className="px-3 sm:px-6 py-3 sm:py-4 bg-white border-b flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-lg sm:text-xl font-bold">Calendario</h2>
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-slate-400">
            <Bot size={12} /> = agendada por el bot
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => move(-1)} aria-label="Mes anterior" className="p-1.5 rounded-lg border hover:bg-slate-50">
            <ChevronLeft size={16} />
          </button>
          <span className="font-semibold text-sm flex-1 sm:w-40 text-center">
            {MONTHS[cursor.month]} {cursor.year}
          </span>
          <button onClick={() => move(1)} aria-label="Mes siguiente" className="p-1.5 rounded-lg border hover:bg-slate-50">
            <ChevronRight size={16} />
          </button>
          <button
            onClick={() => setModal({ defaultDate: null })}
            aria-label="Nueva llamada"
            className="ml-1 sm:ml-3 inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-wa-dark text-white text-sm font-semibold hover:bg-wa-deep"
          >
            <Plus size={16} /> <span className="hidden sm:inline">Nueva llamada</span>
          </button>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 grid gap-4 sm:gap-6 xl:grid-cols-[1fr_280px]">
        <div className="bg-white rounded-xl shadow-sm p-2 sm:p-4">
          <div className="grid grid-cols-7 text-center text-[10px] sm:text-xs font-semibold text-slate-500 mb-2">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w.slice(0, 3)}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
            {cells.map((d, i) => (
              <div
                key={i}
                onClick={() => d && setModal({ defaultDate: dateStr(d) })}
                className={`min-h-[56px] sm:min-h-[92px] rounded-lg border p-1 sm:p-1.5 text-[10px] sm:text-xs ${
                  d ? 'cursor-pointer hover:border-wa' : 'border-transparent'
                } ${isToday(d) ? 'border-wa bg-green-50' : 'border-slate-100'}`}
              >
                {d && (
                  <>
                    <span className={`font-semibold ${isToday(d) ? 'text-wa-dark' : 'text-slate-400'}`}>{d}</span>
                    <div className="space-y-1 mt-1">
                      {(byDay[d] || []).map((a) => (
                        <div
                          key={a.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setModal({ appointment: a });
                          }}
                          className={`flex items-center gap-0.5 rounded px-1 sm:px-1.5 py-0.5 truncate ${STATUS_STYLES[a.status]}`}
                          title={`${a.title} — ${a.contact_name || a.wa_id}`}
                        >
                          {a.created_by === 'bot' && <Bot size={9} className="shrink-0" />}
                          <span className="hidden sm:inline">
                            {new Date(a.scheduled_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}{' '}
                          </span>
                          <span className="truncate">{a.title}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-xl shadow-sm p-4 h-fit">
          <h3 className="font-semibold text-sm mb-3">Próximas llamadas</h3>
          <div className="space-y-2">
            {upcoming.map((a) => (
              <div
                key={a.id}
                onClick={() => setModal({ appointment: a })}
                className="border rounded-lg p-2.5 cursor-pointer hover:border-wa text-xs"
              >
                <p className="flex items-center gap-1 font-semibold">
                  {a.created_by === 'bot' && <Bot size={12} className="shrink-0" />}
                  {a.title}
                </p>
                <p className="text-slate-500">{a.contact_name || a.wa_id}</p>
                <p className="text-slate-400 mt-1">
                  {new Date(a.scheduled_at).toLocaleString('es', {
                    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </p>
              </div>
            ))}
            {upcoming.length === 0 && <p className="text-xs text-slate-400">No hay llamadas próximas este mes.</p>}
          </div>
        </div>
      </div>
      {modal && (
        <Modal
          appointment={modal.appointment}
          defaultDate={modal.defaultDate}
          contacts={contacts}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            load();
          }}
        />
      )}
    </div>
  );
}
