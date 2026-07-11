import React, { useEffect, useState, useCallback } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { useNavigate } from 'react-router-dom';
import { PauseCircle, Globe } from 'lucide-react';
import { api } from '../api';
import { getSocket } from '../socket';

const STAGES = [
  { id: 'nuevo', label: 'Nuevo', color: 'border-blue-400' },
  { id: 'en_conversacion', label: 'En conversación', color: 'border-amber-400' },
  { id: 'ganado', label: 'Ganado', color: 'border-green-500' },
  { id: 'perdido', label: 'Perdido', color: 'border-red-400' },
];

export default function Kanban() {
  const [items, setItems] = useState([]);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setItems(await api.board());
  }, []);

  useEffect(() => {
    load();
    const socket = getSocket();
    const refresh = () => load();
    socket.on('opportunity:new', refresh);
    socket.on('opportunity:update', refresh);
    socket.on('message:new', refresh);
    return () => {
      socket.off('opportunity:new', refresh);
      socket.off('opportunity:update', refresh);
      socket.off('message:new', refresh);
    };
  }, [load]);

  const onDragEnd = async (result) => {
    if (!result.destination) return;
    const stage = result.destination.droppableId;
    const id = Number(result.draggableId);
    setItems((prev) => prev.map((o) => (o.id === id ? { ...o, stage } : o)));
    try {
      await api.updateOpportunity(id, { stage });
    } catch {
      load();
    }
  };

  return (
    <div className="h-full flex flex-col">
      <header className="px-4 py-3 sm:px-6 sm:py-4 bg-white border-b">
        <h2 className="text-lg sm:text-xl font-bold">Oportunidades</h2>
      </header>
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 sm:p-4 snap-x-mandatory">
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex gap-3 sm:gap-4 h-full min-w-max">
            {STAGES.map((stage) => {
              const cards = items.filter((o) => o.stage === stage.id);
              return (
                <Droppable droppableId={stage.id} key={stage.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`w-[82vw] max-w-[300px] sm:w-72 snap-center flex flex-col rounded-xl bg-slate-200/70 border-t-4 ${stage.color} ${
                        snapshot.isDraggingOver ? 'bg-slate-300/70' : ''
                      }`}
                    >
                      <div className="px-3 py-2.5 flex items-center justify-between">
                        <h3 className="font-semibold text-sm">{stage.label}</h3>
                        <span className="text-xs bg-white rounded-full px-2 py-0.5">{cards.length}</span>
                      </div>
                      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2">
                        {cards.map((o, idx) => (
                          <Draggable draggableId={String(o.id)} index={idx} key={o.id}>
                            {(prov, snap) => (
                              <div
                                ref={prov.innerRef}
                                {...prov.draggableProps}
                                {...prov.dragHandleProps}
                                onClick={() => navigate(`/chat/${o.id}`)}
                                className={`bg-white rounded-lg p-3 shadow-sm cursor-pointer hover:shadow-md transition-shadow ${
                                  snap.isDragging ? 'rotate-1 shadow-lg' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span className="flex items-center gap-1 font-semibold text-sm truncate">
                                    {o.channel === 'web' && (
                                      <Globe size={12} className="text-sky-500 shrink-0" aria-label="Canal web" />
                                    )}
                                    {o.contact_name || o.wa_id}
                                  </span>
                                  {o.bot_paused && (
                                    <PauseCircle size={14} className="text-slate-400 shrink-0" aria-label="Bot pausado" />
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 line-clamp-3">
                                  {o.summary || o.last_message || 'Sin actividad todavía'}
                                </p>
                                <p className="text-[10px] text-slate-400 mt-2">
                                  #{o.id} · {o.wa_id}
                                </p>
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
    </div>
  );
}
