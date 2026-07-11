import React, { useEffect, useState, useCallback } from 'react';
import { Outlet, NavLink, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { Menu, X, Settings as SettingsIcon, LogOut, Maximize, Minimize } from 'lucide-react';
import { api, clearToken } from '../api';
import { resetSocket, getSocket } from '../socket';
import { MODULES, parseModulesConfig, moduleForPath } from '../modules';
import { useFullscreen } from '../useFullscreen';

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [modulesConf, setModulesConf] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isFullscreen, toggleFullscreen] = useFullscreen();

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

  // Cierra el drawer mobile automaticamente al navegar a otra pantalla.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const logout = () => {
    clearToken();
    resetSocket();
    navigate('/login');
  };

  const isEnabled = (id) => !modulesConf || modulesConf[id]?.enabled !== false;
  const visibleModules = MODULES.filter((m) => isEnabled(m.id));
  const currentLabel =
    visibleModules.find((m) => moduleForPath(location.pathname) === m.id)?.label ||
    (location.pathname.startsWith('/settings') ? 'Ajustes' : 'BotCRM');

  // Chat, ficha de cliente y Conversaciones ya traen su propio header:
  // la barra superior generica se compacta ahi para no duplicar en mobile.
  const hasOwnMobileHeader = /^\/chat\/|^\/contacts\/\d+|^\/conversations/.test(location.pathname);

  // Si la ruta actual pertenece a un modulo desactivado, redirigir al primero activo.
  const currentModule = moduleForPath(location.pathname);
  if (modulesConf && currentModule && !isEnabled(currentModule)) {
    const fallback = visibleModules[0]?.path || '/settings';
    return <Navigate to={fallback} replace />;
  }

  const navLinkClass = ({ isActive }) =>
    `flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
      isActive ? 'bg-white/15 font-semibold' : 'hover:bg-white/10 text-white/80'
    }`;

  return (
    <div className="flex flex-col md:flex-row h-full">
      {/* Barra superior — solo mobile/tablet. Se mantiene en todas las paginas
          (incluso las que tienen header propio) para no perder el acceso al
          menu hamburguesa; ahi se muestra mas angosta para ahorrar alto. */}
      <header
        className={`md:hidden flex items-center justify-between px-3 bg-wa-deep text-white shrink-0 z-30 ${
          hasOwnMobileHeader ? 'h-9' : 'h-14'
        }`}
      >
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="Abrir menú"
          className="p-2 -ml-1 rounded-lg hover:bg-white/10"
        >
          <Menu size={hasOwnMobileHeader ? 16 : 22} />
        </button>
        {!hasOwnMobileHeader && <span className="font-semibold text-sm truncate">{currentLabel}</span>}
        <button
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          className="p-2 -mr-1 rounded-lg hover:bg-white/10"
        >
          {isFullscreen ? <Minimize size={hasOwnMobileHeader ? 14 : 20} /> : <Maximize size={hasOwnMobileHeader ? 14 : 20} />}
        </button>
      </header>

      {/* Fondo oscuro al abrir el drawer en mobile */}
      {menuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 w-72 max-w-[80vw] md:w-52 md:max-w-none shrink-0
          bg-wa-deep text-white flex flex-col transition-transform duration-200 ease-out
          ${menuOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
      >
        <div className="px-4 py-5 border-b border-white/10 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">BotCRM</h1>
            <p className="text-xs text-white/60">Sanvar Devs</p>
          </div>
          <button
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar menú"
            className="md:hidden p-1.5 rounded-lg hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
        <nav className="flex-1 py-3 overflow-y-auto">
          {visibleModules.map((l) => (
            <NavLink key={l.id} to={l.path} end={l.path === '/'} className={navLinkClass}>
              <l.icon size={18} className="shrink-0" /> {l.label}
            </NavLink>
          ))}
          <NavLink to="/settings" className={navLinkClass}>
            <SettingsIcon size={18} className="shrink-0" /> Ajustes
          </NavLink>
        </nav>
        <div className="p-3 space-y-2 border-t border-white/10">
          <button
            onClick={toggleFullscreen}
            className="hidden md:flex w-full items-center gap-2 px-3 py-2 text-sm rounded bg-white/10 hover:bg-white/20 transition-colors"
          >
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            {isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          </button>
          <button
            onClick={logout}
            className="w-full flex items-center gap-2 justify-center px-3 py-2 text-sm rounded bg-white/10 hover:bg-white/20 transition-colors"
          >
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="flex-1 min-h-0 overflow-hidden">
        <Outlet />
      </main>
    </div>
  );
}
