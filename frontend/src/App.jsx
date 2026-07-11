import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { getToken } from './api';
import Layout from './components/Layout';
import Login from './pages/Login';
import Kanban from './pages/Kanban';
import Chat from './pages/Chat';
import Conversations from './pages/Conversations';
import Contacts from './pages/Contacts';
import Calendar from './pages/Calendar';
import Projects from './pages/Projects';
import Stock from './pages/Stock';
import ContactDetail from './pages/ContactDetail';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';

function Private({ children }) {
  return getToken() ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <Private>
            <Layout />
          </Private>
        }
      >
        <Route index element={<Kanban />} />
        <Route path="chat/:opportunityId" element={<Chat />} />
        <Route path="conversations" element={<Conversations />} />
        <Route path="contacts" element={<Contacts />} />
        <Route path="calendar" element={<Calendar />} />
        <Route path="projects" element={<Projects />} />
        <Route path="stock" element={<Stock />} />
        <Route path="contacts/:id" element={<ContactDetail />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
