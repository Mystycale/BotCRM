import React, { useEffect, useState, useCallback } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { api } from '../api';
import { getSocket } from '../socket';

const STATUSES = [
  { id: 'pendiente', label: 'Pendiente', color: 'border-slate-400' },
  { id: 'en_desarrollo', label: 'En desarrollo', color: 'border-blue-400' },
  { id: 'en_revision', label: 'En revisión', color: 'border-amber-400' },
  { id: 'finalizado', label: 'Finalizado', color: 'border-green-500' },
  { id: 'cancelado', label: 'Cancelado', color: 'border-red-400' },
];

function FieldsEditor({ fields, onChange }) {
  const entries = Object.entries(fields);
  const update = (idx, key, value) => {
    const next = entries.map(([k, v], i) => (i === idx ? [key, value] : [k, v]));
    onChange(Object.fromEntries(next.filter(([k]) => k !== '')));
  };
  const addRow = () => onChange({ ...fields, '': '' });
  const removeRow = (idx) => {
    onChange(Object.fromEntries(entries.filter((_, i) => i !== idx)));
  };
  return (
    <div className="space-y-2">
      {entries.map(([k, v], i) => (
        <div key={i} className="flex gap-2">
          <input
            value={k}
            onChange={(e) => update(i, e.target.value, v)}
            placeholder="Campo (ej: Dominio)"
            className="w-2/5 border rounded-lg px-2 py-1.5 text-xs"
          />
          <input
            value={v}
            onChange={(e) => update(i, k, e.target.value)}
            placeholder="Valor (ej: cliente.com)"
            className="flex-1 border rounded-lg px-2 py-1.5 text-xs"
          />
          <button type="button" onClick={() => removeRow(i)} className="text-red-500 text-xs px-1">✕</button>
        </div>
      ))}
      <button type="button" onClick={addRow} className="text-xs text-wa-dark hover:underline">
        + Agregar campo
      </button>
    </div>
  );
}

function Modal({ project, contacts, onClose, onSaved }) {
  const isEdit = Boolean(project);
  const [form, setForm] = useState(() => ({
    contact_id: project?.contact_id || contacts[0]?.id || '',
    name: project?.name || '',
    description: project?.description || '',
    status: project?.status || 'pendiente',
    custom_fields: project?.custom_fields || {},
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));
  const selectedContact = contacts.find((c) => c.id === Number(form.contact_id));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (isEdit) {
        await api.updateProject(project.id, {
          name: form.name,
          description: form.description,
          status: form.status,
          custom_fields: form.custom_fields,
        });
      } else {
        await api.createProject({
          contact_id: Number(form.contact_id),
          name: form.name,
          description: form.description,
          status: form.status,
          custom_fields: form.custom_fields,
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
    if (!confirm('¿Eliminar este proyecto?')) return;
    await api.deleteProject(project.id);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl p-6 w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"
      >
        <h3 className="font-bold text-lg">{isEdit ? `Editar proyecto #${project.id}` : 'Nuevo proyecto'}</h3>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Cliente</label>
          {isEdit ? (
            <p className="text-sm border rounded-lg px-3 py-2 bg-slate-50">
              {project.contact_name || project.wa_id} · 📱 {project.wa_id}
            </p>
          ) : (
            <>
              <select
                value={form.contact_id}
                onChange={(e) => set('contact_id', e.target.value)}
                className="w-full border rounded-lg px-3 py-2 text-sm"
                required
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || 'Sin nombre'} — {c.wa_id}
                  </option>
                ))}
              </select>
              {selectedContact && (
                <p className="text-xs text-slate-400 mt-1">📱 Teléfono: {selectedContact.wa_id}</p>
              )}
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre del proyecto</label>
            <input
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Ej: Página web corporativa"
              className="w-full border rounded-lg px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Estado</label>
            <select
              value={form.status}
              onChange={(e) => set('status', e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            >
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Campos del proyecto</label>
          <FieldsEditor fields={form.custom_fields} onChange={(f) => set('custom_fields', f)} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Descripción</label>
          <textarea
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Notas libres sobre el proyecto, alcance, acuerdos, etc."
            className="w-full border rounded-lg px-3 py-2 text-sm h-28 resize-none"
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

export default function Projects() {
  const [projects, setProjects] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [modal, setModal] = useState(null); // {project} | {}

  const load = useCallback(async () => {
    setProjects(await api.projects());
  }, []);

  useEffect(() => {
    load();
    api.contacts().then(setContacts);
    const socket = getSocket();
    const refresh = () => load();
    socket.on('project:new', refresh);
    socket.on('project:update', refresh);
    socket.on('project:delete', refresh);
    return () => {
      socket.off('project:new', refresh);
      socket.off('project:update', refresh);
      socket.off('project:delete', refresh);
    };
  }, [load]);

  const onDragEnd = async (result) => {
    if (!result.destination) return;
    const status = result.destination.droppableId;
    const id = Number(result.draggableId);
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, status } : p)));
    try {
      await api.updateProject(id, { status });
    } catch {
      load();
    }
  };

  return (
    <div className="h-full flex flex-col">
      <header className="px-6 py-4 bg-white border-b flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">Proyectos</h2>
          <p className="text-xs text-slate-500">
            El bot puede consultar estos datos si el propio cliente le pregunta por su proyecto
          </p>
        </div>
        <button
          onClick={() => setModal({})}
          disabled={contacts.length === 0}
          className="px-4 py-2 rounded-lg bg-wa-dark text-white text-sm font-semibold hover:bg-wa-deep disabled:opacity-50"
          title={contacts.length === 0 ? 'Aún no hay clientes registrados' : ''}
        >
          + Nuevo proyecto
        </button>
      </header>
      <div className="flex-1 overflow-x-auto p-4">
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex gap-4 h-full min-w-max">
            {STATUSES.map((stage) => {
              const cards = projects.filter((p) => p.status === stage.id);
              return (
                <Droppable droppableId={stage.id} key={stage.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`w-72 flex flex-col rounded-xl bg-slate-200/70 border-t-4 ${stage.color} ${
                        snapshot.isDraggingOver ? 'bg-slate-300/70' : ''
                      }`}
                    >
                      <div className="px-3 py-2.5 flex items-center justify-between">
                        <h3 className="font-semibold text-sm">{stage.label}</h3>
                        <span className="text-xs bg-white rounded-full px-2 py-0.5">{cards.length}</span>
                      </div>
                      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2">
                        {cards.map((p, idx) => (
                          <Draggable draggableId={String(p.id)} index={idx} key={p.id}>
                            {(prov, snap) => (
                              <div
                                ref={prov.innerRef}
                                {...prov.draggableProps}
                                {...prov.dragHandleProps}
                                onClick={() => setModal({ project: p })}
                                className={`bg-white rounded-lg p-3 shadow-sm cursor-pointer hover:shadow-md transition-shadow ${
                                  snap.isDragging ? 'rotate-1 shadow-lg' : ''
                                }`}
                              >
                                <p className="font-semibold text-sm truncate">{p.name}</p>
                                <p className="text-xs text-slate-500 truncate">
                                  {p.contact_name || 'Sin nombre'} · 📱 {p.wa_id}
                                </p>
                                {p.description && (
                                  <p className="text-xs text-slate-400 line-clamp-2 mt-1">{p.description}</p>
                                )}
                                {Object.keys(p.custom_fields || {}).length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-2">
                                    {Object.entries(p.custom_fields).slice(0, 3).map(([k, v]) => (
                                      <span
                                        key={k}
                                        className="text-[10px] bg-slate-100 rounded px-1.5 py-0.5 truncate max-w-full"
                                        title={`${k}: ${v}`}
                                      >
                                        {k}: {v}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    </div>
                  )}
                </Droppable>
              );
            })}
          </div>
        </DragDropContext>
      </div>
      {modal && (
        <Modal
          project={modal.project}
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
