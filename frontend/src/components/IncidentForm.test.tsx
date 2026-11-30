import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { api, ApiError } from '../api';
import { IncidentForm } from './IncidentForm';
import type { Incident } from '../types';

vi.mock('../api', async importOriginal => ({ ...await importOriginal<typeof import('../api')>(), api: vi.fn() }));

function setup(props: Parameters<typeof IncidentForm>[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><IncidentForm {...props} /></QueryClientProvider>);
}

const incident = { id: 5, reference: 'CF-0005', title: 'Original title', description: 'Original impact', priority: 'high', category: 'application', service: 'Payments', version: 3 } as Incident;

test('creates an incident from validated form fields', async () => {
  vi.mocked(api).mockResolvedValue(incident);
  const saved = vi.fn(); const close = vi.fn(); const user = userEvent.setup();
  setup({ onSaved: saved, onClose: close });
  await user.type(screen.getByRole('textbox', { name: /Incident title/ }), 'Payment failures');
  await user.type(screen.getByRole('textbox', { name: /Description/ }), 'Payments time out at checkout.');
  await user.type(screen.getByRole('textbox', { name: /Affected service/ }), 'Payments API');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'critical');
  await user.click(screen.getByRole('button', { name: 'Report incident' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(incident));
  expect(api).toHaveBeenCalledWith('/incidents/', { method: 'POST', body: { title: 'Payment failures', description: 'Payments time out at checkout.', service: 'Payments API', priority: 'critical', category: 'application' } });
  expect(close).toHaveBeenCalledOnce();
});

test('retains input and displays API errors without closing the dialog', async () => {
  vi.mocked(api).mockRejectedValue(new ApiError('This incident changed. Refresh it and try again.', 409));
  const close = vi.fn(); const user = userEvent.setup();
  setup({ incident, onClose: close });
  await user.clear(screen.getByRole('textbox', { name: /Incident title/ }));
  await user.type(screen.getByRole('textbox', { name: /Incident title/ }), 'Revised title');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This incident changed');
  expect(screen.getByRole('textbox', { name: /Incident title/ })).toHaveValue('Revised title');
  expect(close).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledWith('/incidents/5/', expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ version: 3 }) }));
});

test('rejects empty required fields before calling the API', async () => {
  vi.mocked(api).mockClear();
  setup({ onClose: vi.fn() });
  await userEvent.click(screen.getByRole('button', { name: 'Report incident' }));
  expect(screen.getByRole('textbox', { name: /Incident title/ })).toBeInvalid();
  expect(api).not.toHaveBeenCalled();
});

test('disables duplicate submissions while saving', async () => {
  vi.mocked(api).mockImplementation(() => new Promise(() => {}));
  setup({ incident, onClose: vi.fn() });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
});
