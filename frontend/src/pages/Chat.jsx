import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ChatPanel from '../components/ChatPanel';

// Pagina de chat individual (se llega desde el Kanban). La logica vive en
// ChatPanel, compartido con el modulo de Conversaciones.
export default function Chat() {
  const { opportunityId } = useParams();
  const navigate = useNavigate();
  return <ChatPanel opportunityId={opportunityId} onBack={() => navigate('/')} />;
}
