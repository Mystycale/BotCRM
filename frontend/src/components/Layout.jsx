import React, { useEffect, useState, useCallback } from 'react';
import { Outlet, NavLink, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { api, clearToken } from '../api';
import { resetSocket, getSocket } from '../socket';
import { MODULES, parseModulesConfig, moduleForPath } from '../modules';

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [modulesConf, setModulesConf] = useState(null);

  const loadConf = useCallback(async () => {
    try {
      const settings = await api.settings();
      setModulesConf(parseModulesConfig(settings.modules_config));
    } catch {
      setModulesConf(null);
    }
  }, []);

  useEffect(() => {
    loadConf();
    const socket = getSocket();
    socket.on('settings:update', loadConf);
    return () => socket.off('settings:update', loadConf);
  }, [loadConf]);

  const logout = () => {
    clearToken();
    resetSocket();
    navigate('/login');
  };

  const isEnabled = (id) => !modulesConf || modulesConf[id]?.enabled !== false;
  const visibleModules = MODULES.filter((m) => isEnabled(m.id));

  // Si la ruta actual pertenece a un modulo desactivado, redirigir al primero activo.
  const currentModule = moduleForPath(location.pathname);
  if (modulesConf && currentModule && !isEnabled(currentModule)) {
    const fallback = visibleModules[0]?.path || '/settings';
    return <Navigate to={fallback} replace />;
  }

  return (
    <div className="flex h-full">
      <aside className="w-52 shrink-0 bg-wa-deep text-white flex flex-col">
        <div className="px-4 py-5 border-b border-white/10">
          <h1 className="text-lg font-bold">BotCRM</h1>
          <p className="text-xs text-white/60">Sanvar Devs</p>
        </div>
        <nav className="flex-1 py-3">
          {visibleModules.map((l) => (
            <NavLink
              key={l.id}
              to={l.path}
              end={l.path === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                  isActive ? 'bg-white/15 font-semibold' : 'hover:bg-white/10 text-white/80'
                }`
              }
            >
              <span>{l.icon}</span> {l.label}
            </NavLink>
          ))}
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                isActive ? 'bg-white/15 font-semibold' : 'hover:bg-white/10 text-white/80'
              }`
            }
          >
            <span>⚙️</span> Ajustes
          </NavLink>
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
