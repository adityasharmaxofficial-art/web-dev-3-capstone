import { createContext, useContext, useState } from 'react';
import { api, getSession, setSession } from './api';

const Ctx = createContext();
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(getSession()?.user || null);

  const finish = (data) => { setSession(data); setUser(data.user); };
  const login = async (f) => finish(await api('/auth/login', { method: 'POST', body: f }));
  const register = async (f) => finish(await api('/auth/register', { method: 'POST', body: f }));
  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    setSession(null);
    setUser(null);
  };

  return <Ctx.Provider value={{ user, login, register, logout }}>{children}</Ctx.Provider>;
}
