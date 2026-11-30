import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, ApiError, authRequest, clearSession, errorMessage, setSession } from './api';
import type { User } from './types';

const user: User = { id: 1, email: 'report@example.com', display_name: 'Reporter', role: 'reporter', is_active: true };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => { clearSession(); document.cookie = 'csrftoken=test-csrf; path=/'; });
afterEach(() => vi.unstubAllGlobals());

test('keeps tokens in memory and sends bearer authorization', async () => {
  const storageWrite = vi.fn();
  vi.stubGlobal('localStorage', { setItem: storageWrite });
  vi.stubGlobal('sessionStorage', { setItem: storageWrite });
  const fetchMock = vi.fn().mockResolvedValue(json({ count: 0 })); vi.stubGlobal('fetch', fetchMock);
  setSession({ access: 'memory-token', user });
  await api('/incidents/');
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer memory-token');
  expect(storageWrite).not.toHaveBeenCalled();
});

test('refreshes once when simultaneous requests expire and retries both', async () => {
  let refreshCount = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url === '/api/auth/refresh/') { refreshCount++; await Promise.resolve(); return json({ access: 'new-access', user }); }
    if ((options.headers as Record<string, string>).Authorization === 'Bearer old-access') return json({ detail: 'Expired' }, 401);
    return json({ ok: true });
  }));
  setSession({ access: 'old-access', user });
  const results = await Promise.all([api('/incidents/'), api('/dashboard/')]);
  expect(refreshCount).toBe(1);
  expect(results).toEqual([{ ok: true }, { ok: true }]);
});

test('notifies the application when a refresh session is invalid', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Expired' }, 401)));
  const expired = vi.fn(); window.addEventListener('caseflow:unauthorized', expired);
  await expect(api('/incidents/')).rejects.toBeInstanceOf(ApiError);
  expect(expired).toHaveBeenCalledOnce();
  window.removeEventListener('caseflow:unauthorized', expired);
});

test('sends CSRF protection on cookie authentication requests', async () => {
  const fetchMock = vi.fn().mockResolvedValue(json({ access: 'token', user })); vi.stubGlobal('fetch', fetchMock);
  await authRequest('login', { email: user.email, password: 'example-password' });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'X-CSRFToken': 'test-csrf' } });
});

test('normalizes field validation errors and connection failures', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Invalid', errors: { title: ['This field is required.'] } }, 400)));
  await expect(api('/incidents/')).rejects.toThrow('title: This field is required.');
  expect(errorMessage(new TypeError('Failed to fetch'))).toContain('Check your connection');
});
