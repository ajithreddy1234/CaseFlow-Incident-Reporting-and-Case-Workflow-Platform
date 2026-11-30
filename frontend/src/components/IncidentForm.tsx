import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { Incident, IncidentInput } from '../types';
import { categories, priorities } from '../types';
import { Button, ErrorNotice, Modal, useToast } from './ui';

export function IncidentForm({ incident, onClose, onSaved }: { incident?: Incident; onClose: () => void; onSaved?: (incident: Incident) => void }) {
  const [form, setForm] = useState<IncidentInput>(incident ? { title: incident.title, description: incident.description, priority: incident.priority, category: incident.category, service: incident.service } : { title: '', description: '', priority: 'medium', category: 'application', service: '' });
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({ mutationFn: () => api<Incident>(incident ? `/incidents/${incident.id}/` : '/incidents/', { method: incident ? 'PATCH' : 'POST', body: { ...form, ...(incident ? { version: incident.version } : {}) } }),
    onSuccess: result => { client.invalidateQueries(); toast(incident ? 'Incident updated.' : `${result.reference} reported successfully.`); onSaved?.(result); onClose(); },
  });
  function submit(e: FormEvent) { e.preventDefault(); mutation.mutate(); }
  const field = (key: keyof IncidentInput, value: string) => setForm(current => ({ ...current, [key]: value }));
  return <Modal title={incident ? 'Edit incident' : 'Report an incident'} subtitle={incident ? `Update the details for ${incident.reference}.` : 'Give your team the context they need to take action.'} onClose={onClose} busy={mutation.isPending}>
    <form onSubmit={submit} className="form-stack">
      <ErrorNotice error={mutation.error} />
      <label>Incident title <span className="required">*</span><input autoFocus required maxLength={160} value={form.title} onChange={e => field('title', e.target.value)} placeholder="Briefly describe what happened" /></label>
      <label>Description <span className="required">*</span><textarea required rows={5} maxLength={10000} value={form.description} onChange={e => field('description', e.target.value)} placeholder="What is the impact? Include steps to reproduce and any useful context." /></label>
      <div className="form-grid"><label>Priority<select value={form.priority} onChange={e => field('priority', e.target.value)}>{Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label><label>Category<select value={form.category} onChange={e => field('category', e.target.value)}>{Object.entries(categories).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label></div>
      <label>Affected service <span className="required">*</span><input required maxLength={80} value={form.service} onChange={e => field('service', e.target.value)} placeholder="e.g. Payments API, Identity, Database" /></label>
      <div className="form-note">{incident ? 'Your changes are recorded in the incident’s activity log.' : 'New incidents start as Open. Your team can triage and assign them next.'}</div>
      <div className="modal-actions"><Button type="button" variant="secondary" disabled={mutation.isPending} onClick={onClose}>Cancel</Button><Button type="submit" busy={mutation.isPending}>{incident ? 'Save changes' : 'Report incident'}</Button></div>
    </form>
  </Modal>;
}
