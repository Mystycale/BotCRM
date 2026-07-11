import { LayoutDashboard, Users, Calendar, FolderKanban, Package, Activity, MessagesSquare } from 'lucide-react';

// Catalogo de modulos gestionables desde Ajustes.
// path: prefijo de ruta para el guard del sidebar.
// icon: referencia al COMPONENTE (no JSX) — se renderiza como <m.icon />.
// botOptions: niveles de permiso del bot disponibles (null = el bot no usa este modulo).
export const MODULES = [
  // botFixed: el bot tiene ese permiso siempre (nucleo del flujo, no configurable).
  { id: 'kanban', label: 'Kanban', icon: LayoutDashboard, path: '/', botOptions: null, botFixed: 'read_write' },
  { id: 'conversations', label: 'Conversaciones', icon: MessagesSquare, path: '/conversations', botOptions: null },
  { id: 'contacts', label: 'Clientes', icon: Users, path: '/contacts', botOptions: ['none', 'read', 'read_write'] },
  { id: 'calendar', label: 'Calendario', icon: Calendar, path: '/calendar', botOptions: ['none', 'read', 'read_write'] },
  { id: 'projects', label: 'Proyectos', icon: FolderKanban, path: '/projects', botOptions: ['none', 'read'] },
  { id: 'stock', label: 'Stock', icon: Package, path: '/stock', botOptions: ['none', 'read'] },
  { id: 'dashboard', label: 'Monitor', icon: Activity, path: '/dashboard', botOptions: null },
];

export const BOT_PERMISSION_LABELS = {
  none: 'Ningún permiso',
  read: 'Solo lectura',
  read_write: 'Lectura y escritura',
};

export const DEFAULT_MODULES_CONFIG = {
  kanban: { enabled: true, bot: 'read_write' },
  conversations: { enabled: true },
  contacts: { enabled: true, bot: 'read_write' },
  calendar: { enabled: true, bot: 'read_write' },
  projects: { enabled: true, bot: 'read' },
  stock: { enabled: true, bot: 'read' },
  dashboard: { enabled: true },
};

export function parseModulesConfig(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    const merged = {};
    for (const [id, def] of Object.entries(DEFAULT_MODULES_CONFIG)) {
      merged[id] = { ...def, ...(parsed[id] || {}) };
    }
    return merged;
  } catch {
    return { ...DEFAULT_MODULES_CONFIG };
  }
}

// A que modulo pertenece una ruta (para redirigir si esta desactivado).
export function moduleForPath(pathname) {
  if (pathname === '/') return 'kanban';
  const m = MODULES.filter((x) => x.path !== '/').find((x) => pathname.startsWith(x.path));
  return m ? m.id : null; // /chat/:id y /settings no pertenecen a modulos desactivables
}
