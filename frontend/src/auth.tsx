import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authRequest, clearSession, refreshSession, setSession } from './api';
import type { AuthResult } from './api';
import type { User } from './types';

interface AuthContextType {
  user: User | null; loading: boolean; startupError: unknown;
  login: (email: string, password: string) => Promise<void>;
  register: (display_name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState<unknown>(null);
  const client = useQueryClient();
  useEffect(() => {
    let active = true;
    refreshSession().then(result => { if (active) setUser(result?.user ?? null); }).catch(error => { if (active) setStartupError(error); }).finally(() => { if (active) setLoading(false); });
    const expired = () => { clearSession(); setUser(null); client.clear(); };
    window.addEventListener('caseflow:unauthorized', expired);
    return () => { active = false; window.removeEventListener('caseflow:unauthorized', expired); };
  }, [client]);
  const accept = (result: AuthResult) => { client.clear(); setSession(result); setUser(result.user); setStartupError(null); };
  return <AuthContext.Provider value={{ user, loading, startupError,
    login: async (email, password) => accept(await authRequest<AuthResult>('login', { email, password })),
    register: async (display_name, email, password) => accept(await authRequest<AuthResult>('register', { display_name, email, password })),
    logout: async () => { await authRequest('logout'); clearSession(); setUser(null); client.clear(); },
  }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is missing');
  return context;
}
