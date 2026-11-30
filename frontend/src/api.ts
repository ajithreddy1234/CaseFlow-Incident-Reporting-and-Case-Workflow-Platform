import type { User } from './types';

let accessToken: string | null = null;
let refreshPromise: Promise<AuthResult | null> | null = null;
export interface AuthResult { access: string; user: User }
export class ApiError extends Error {
  constructor(message: string, public status: number, public fields: Record<string, unknown> = {}) { super(message); }
}
export function clearSession() { accessToken = null; }
export function setSession(result: AuthResult) { accessToken = result.access; }

async function csrfToken() {
  const existing = document.cookie.split('; ').find(item => item.startsWith('csrftoken='))?.split('=')[1];
  if (existing) return decodeURIComponent(existing);
  const response = await fetch('/api/auth/csrf/', { credentials: 'same-origin' });
  if (!response.ok) throw new ApiError('Could not establish a secure session. Please try again.', response.status);
  return (await response.json()).csrfToken as string;
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({ detail: 'The server could not complete your request. Please try again.' }));
  if (!response.ok) {
    const fields = data.errors ?? {};
    const messages = Object.entries(fields).filter(([key]) => key !== 'detail').map(([key, value]) => `${key.replaceAll('_', ' ')}: ${Array.isArray(value) ? value.join(' ') : String(value)}`);
    throw new ApiError(messages.length ? messages.join(' · ') : (data.detail || 'Request failed.'), response.status, fields);
  }
  return data;
}

export async function authRequest<T>(path: string, body?: unknown): Promise<T> {
  const csrf = await csrfToken();
  return parse<T>(await fetch(`/api/auth/${path}/`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}

export async function refreshSession(): Promise<AuthResult | null> {
  if (!refreshPromise) {
    refreshPromise = authRequest<AuthResult>('refresh').then(result => { setSession(result); return result; }).catch(error => {
      clearSession();
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
      throw error;
    }).finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}, retry = true): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method || 'GET', credentials: 'same-origin', signal: options.signal,
    headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 401 && retry) {
    const session = await refreshSession();
    if (session) return api<T>(path, options, false);
    window.dispatchEvent(new Event('caseflow:unauthorized'));
  }
  return parse<T>(response);
}

export function errorMessage(error: unknown) {
  if (error instanceof TypeError) return 'Unable to reach CaseFlow. Check your connection and try again.';
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
