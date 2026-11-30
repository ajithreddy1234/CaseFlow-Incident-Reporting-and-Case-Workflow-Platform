import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AlertCircle, Check, CheckCircle2, Inbox, LoaderCircle, X } from 'lucide-react';
import { errorMessage } from '../api';
import type { Priority, Status } from '../types';
import { priorities, statuses } from '../types';

export function Button({ children, variant = 'primary', busy, className = '', disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; busy?: boolean }) {
  return <button className={`button ${variant} ${className}`} disabled={disabled || busy} {...props}>{busy && <LoaderCircle size={16} className="spin" />}{children}</button>;
}
export function StatusBadge({ status }: { status: Status }) { return <span className={`badge status-${status}`}><span className="status-mark" />{statuses[status]}</span>; }
export function PriorityBadge({ priority }: { priority: Priority }) { return <span className={`priority priority-${priority}`}><span className="priority-bars" aria-hidden="true"><i /><i /><i /></span>{priorities[priority]}</span>; }
export function Avatar({ name, small = false }: { name: string; small?: boolean }) { return <span className={`avatar ${small ? 'small' : ''}`} aria-hidden="true">{name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase()}</span>; }
export function ErrorNotice({ error }: { error: unknown }) { return error ? <div className="error-notice" role="alert"><AlertCircle size={18} /><span>{errorMessage(error)}</span></div> : null; }
export function Loading({ label = 'Loading your workspace…' }: { label?: string }) { return <div className="loading" role="status"><LoaderCircle className="spin" size={24} /><span>{label}</span></div>; }
export function PageError({ error, retry }: { error: unknown; retry: () => void }) { return <div className="panel page-error"><AlertCircle size={32} /><h2>We couldn’t load this view</h2><p>{errorMessage(error)}</p><Button variant="secondary" onClick={retry}>Try again</Button></div>; }
export function Empty({ title, message, children }: { title: string; message: string; children?: ReactNode }) { return <div className="empty-state"><span className="empty-icon"><Inbox size={28} /></span><h3>{title}</h3><p>{message}</p>{children}</div>; }
export function Modal({ title, subtitle, children, onClose, busy = false }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); previouslyFocused?.focus(); };
  }, []);
  return <dialog ref={ref} className="modal" aria-labelledby="modal-title" onCancel={e => { e.preventDefault(); if (!busy) close.current(); }} onClick={e => { if (e.target === e.currentTarget && !busy) close.current(); }}>
    <div className="modal-inner"><div className="modal-heading"><div><h2 id="modal-title">{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" aria-label="Close dialog" className="icon-button" disabled={busy} onClick={onClose}><X size={20} /></button></div>{children}</div>
  </dialog>;
}
export function Pagination({ page, count, pageSize = 12, onPage }: { page: number; count: number; pageSize?: number; onPage: (page: number) => void }) {
  if (!count) return null;
  return <div className="pagination"><span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, count)} of {count} results</span><div><Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><span className="page-number" aria-live="polite">{page}</span><Button variant="secondary" disabled={page * pageSize >= count} onClick={() => onPage(page + 1)}>Next</Button></div></div>;
}
export function relativeTime(value: string) {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
export function dateTime(value: string) { return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
const ToastContext = createContext<(message: string) => void>(() => undefined);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), 4500); return () => window.clearTimeout(timer); }, [message]);
  return <ToastContext.Provider value={setMessage}>{children}<div className="toast-container" aria-live="polite">{message && <div className="toast"><CheckCircle2 size={19} /><span>{message}</span><button aria-label="Dismiss notification" onClick={() => setMessage('')}><X size={16} /></button></div>}</div></ToastContext.Provider>;
}
export const useToast = () => useContext(ToastContext);
export function StateRail({ status }: { status: Status }) {
  const entries = Object.entries(statuses) as [Status, string][];
  const current = entries.findIndex(([key]) => key === status);
  return <ol className="state-rail" aria-label="Incident workflow">{entries.map(([key, label], index) => <li key={key} className={index === current ? 'current' : index < current ? 'done' : ''} aria-current={index === current ? 'step' : undefined}><span>{index < current ? <Check size={15} /> : index + 1}</span>{label}</li>)}</ol>;
}
