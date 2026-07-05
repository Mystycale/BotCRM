import React from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { clearToken } from '../api';
import { resetSocket } from '../socket';

const links = [
  { to: '/', label: 'Kanban', icon: '📋' },
  { to: '/contacts', label: 'Clientes', icon: '👥' },
  { to: '/calendar', label: 'Calendario', icon: '📅' },
  { to: '/projects', label: 'Proyectos', icon: '📁' },
  { to: '/dashboard', label: 'Monitor', icon: '🟢' },
  { to: '/settings', label: 'Ajustes', icon: '⚙️' },
];

export default function Layout() {
  const navigate = useNavigate();

  const logout = () => {
    clearToken();
    resetSocket();
    navigate('/login');
  };

  return (
    <div className="flex h-full">
      <aside className="w-52 shrink-0 bg-wa-deep text-white flex flex-col">
        <div className="px-4 py-5 border-b border-white/10">
          <h1 className="text-lg font-bold">BotCRM</h1>
          <p className="text-xs text-white/60">Sanvar Devs</p>
        </div>
        <nav className="flex-1 py-3">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                  isActive ? 'bg-white/15 font-semibold' : 'hover:bg-white/10 text-white/80'
                }`
              }
            >
              <span>{l.icon}</span> {l.label}
            </NavLink>
          ))}
        </nav>
        <button
          onClick={logout}
          className="m-3 px-3 py-2 text-sm rounded bg-white/10 hover:bg-white/20 transition-colors"
        >
          Cerrar sesión
        </button>
      </aside>
      <main className="flex-1 overflow-hidden">
        <Outlet />
      </main>
    </div>
  );
}
