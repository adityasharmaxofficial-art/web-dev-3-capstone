const KEY = 'habithub_session';
// Local: empty -> Vite proxy handles /api. Deployed: set VITE_API_URL=https://your-backend.onrender.com
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export const getSession = () => JSON.parse(localStorage.getItem(KEY) || 'null');
export const setSession = (s) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

const call = (path, method, body, token) =>
  fetch(BASE + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

// Fetch wrapper: attaches access token, auto-refreshes on 401
export async function api(path, { method = 'GET', body } = {}) {
  const s = getSession();
  let res = await call(path, method, body, s?.accessToken);

  if (res.status === 401 && s?.refreshToken) {
    const r = await call('/auth/refresh', 'POST', { refreshToken: s.refreshToken });
    if (r.ok) {
      const t = await r.json();
      setSession({ ...s, ...t });
      res = await call(path, method, body, t.accessToken);
    } else {
      setSession(null);
      window.location.href = '/login';
      return;
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Something went wrong');
  return data;
}
