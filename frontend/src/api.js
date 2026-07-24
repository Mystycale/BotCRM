const TOKEN_KEY = 'botcrm_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && !path.includes('/auth/login')) {
    clearToken();
    window.location.href = '/login';
    throw new Error('Sesion expirada');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export const api = {
  login: (email, password) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  board: () => request('/api/board'),
  updateOpportunity: (id, body) =>
    request(`/api/opportunities/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  createOpportunity: (contactId) =>
    request('/api/opportunities', { method: 'POST', body: JSON.stringify({ contact_id: contactId }) }),
  messages: (oppId) => request(`/api/opportunities/${oppId}/messages`),
  sendMessage: (oppId, text) =>
    request(`/api/opportunities/${oppId}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),
  conversations: () => request('/api/conversations'),
  contacts: () => request('/api/contacts'),
  contact: (id) => request(`/api/contacts/${id}`),
  updateContact: (id, body) => request(`/api/contacts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  setPause: (contactId, paused) =>
    request(`/api/contacts/${contactId}/pause`, { method: 'POST', body: JSON.stringify({ paused }) }),
  projects: () => request('/api/projects'),
  createProject: (body) => request('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  updateProject: (id, body) => request(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  appointments: (from, to) => request(`/api/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  createAppointment: (body) => request('/api/appointments', { method: 'POST', body: JSON.stringify(body) }),
  updateAppointment: (id, body) => request(`/api/appointments/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAppointment: (id) => request(`/api/appointments/${id}`, { method: 'DELETE' }),
  stock: () => request('/api/stock'),
  createStockItem: (body) => request('/api/stock/items', { method: 'POST', body: JSON.stringify(body) }),
  updateStockItem: (id, body) => request(`/api/stock/items/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteStockItem: (id) => request(`/api/stock/items/${id}`, { method: 'DELETE' }),
  createCombo: (body) => request('/api/stock/combos', { method: 'POST', body: JSON.stringify(body) }),
  updateCombo: (id, body) => request(`/api/stock/combos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCombo: (id) => request(`/api/stock/combos/${id}`, { method: 'DELETE' }),
  aiProviders: () => request('/api/ai-providers'),
  createAiProvider: (body) => request('/api/ai-providers', { method: 'POST', body: JSON.stringify(body) }),
  updateAiProvider: (id, body) => request(`/api/ai-providers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAiProvider: (id) => request(`/api/ai-providers/${id}`, { method: 'DELETE' }),
  aiAssignments: () => request('/api/ai-assignments'),
  saveAiAssignments: (body) => request('/api/ai-assignments', { method: 'PUT', body: JSON.stringify(body) }),
  tokens: () => request('/api/tokens'),
  createToken: (body) => request('/api/tokens', { method: 'POST', body: JSON.stringify(body) }),
  deleteToken: (id) => request(`/api/tokens/${id}`, { method: 'DELETE' }),
  settings: () => request('/api/settings'),
  saveSettings: (values) => request('/api/settings', { method: 'PUT', body: JSON.stringify(values) }),
  events: (limit = 100) => request(`/api/events?limit=${limit}`),
};
