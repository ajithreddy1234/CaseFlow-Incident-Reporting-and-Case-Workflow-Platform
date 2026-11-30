import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Clock3, FileText, MessageSquare, Pencil, Send, UserRoundCheck } from 'lucide-react';
import { api } from '../api';
import type { AuditEvent, Comment, Incident, Page, Person, Status } from '../types';
import { categories, statuses } from '../types';
import { Activity } from '../components/Activity';
import { IncidentForm } from '../components/IncidentForm';
import { Avatar, Button, dateTime, Empty, ErrorNotice, Loading, Modal, PageError, Pagination, PriorityBadge, relativeTime, StateRail, StatusBadge, useToast } from '../components/ui';

function TransitionDialog({ incident, target, onClose }: { incident: Incident; target: Status; onClose: () => void }) {
  const [note, setNote] = useState('');
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({ mutationFn: () => api(`/incidents/${incident.id}/transition/`, { method: 'POST', body: { status: target, version: incident.version, note } }), onSuccess: () => { client.invalidateQueries(); toast(`Incident moved to ${statuses[target].toLowerCase()}.`); onClose(); } });
  return <Modal title={`Move to ${statuses[target].toLowerCase()}`} subtitle={`${incident.reference} · ${incident.title}`} onClose={onClose} busy={mutation.isPending}><form className="form-stack" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}><ErrorNotice error={mutation.error} /><label>{target === 'resolved' ? 'Resolution summary' : target === 'open' ? 'Reason for reopening' : 'Add a note (optional)'}<textarea autoFocus rows={4} required={target === 'resolved' || target === 'open'} maxLength={5000} value={note} onChange={e => setNote(e.target.value)} placeholder={target === 'resolved' ? 'What fixed the issue, and how was recovery verified?' : 'Share context for the team…'} /></label>{target === 'closed' && <p className="form-note">Closing confirms the issue is resolved. An administrator can reopen it if needed.</p>}<div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>Cancel</Button><Button type="submit" busy={mutation.isPending}>Confirm {statuses[target].toLowerCase()}</Button></div></form></Modal>;
}

function Assignment({ incident }: { incident: Incident }) {
  const [selected, setSelected] = useState(String(incident.assignee?.id ?? ''));
  const client = useQueryClient(); const toast = useToast();
  const assignees = useQuery({ queryKey: ['assignees'], queryFn: ({ signal }) => api<Person[]>('/assignees/', { signal }), enabled: incident.permissions.assign });
  const mutation = useMutation({ mutationFn: (claim: boolean) => api(`/incidents/${incident.id}/${claim ? 'claim' : 'assign'}/`, { method: 'POST', body: { version: incident.version, ...(claim ? {} : { assignee_id: selected ? Number(selected) : null }) } }), onSuccess: () => { client.invalidateQueries(); toast('Assignment updated.'); } });
  return <div className="assignment-section"><span className="property-label">Assigned to</span>{incident.assignee ? <div className="person-line"><Avatar name={incident.assignee.display_name} /><div><strong>{incident.assignee.display_name}</strong><span>Incident owner</span></div></div> : <div className="unassigned-assignee"><UserRoundCheck size={18} />Awaiting assignment</div>}
    {incident.permissions.claim && <Button variant="secondary" className="full-width" busy={mutation.isPending} onClick={() => mutation.mutate(true)}>Assign to me</Button>}
    {incident.permissions.assign && incident.status !== 'closed' && <><label className="sr-only" htmlFor="assignee">Assign responder</label><select id="assignee" value={selected} onChange={e => setSelected(e.target.value)} disabled={assignees.isPending || assignees.isError}><option value="">Unassigned</option>{assignees.data?.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select><Button variant="secondary" className="full-width" disabled={selected === String(incident.assignee?.id ?? '') || assignees.isError || assignees.isPending} busy={mutation.isPending} onClick={() => mutation.mutate(false)}>Update assignment</Button><ErrorNotice error={assignees.error} /></>}
    <ErrorNotice error={mutation.error} /></div>;
}

function Conversation({ incident }: { incident: Incident }) {
  const [body, setBody] = useState('');
  const [page, setPage] = useState(1);
  const client = useQueryClient(); const toast = useToast();
  const query = useQuery({ queryKey: ['comments', incident.id, page], queryFn: ({ signal }) => api<Page<Comment>>(`/incidents/${incident.id}/comments/?page=${page}`, { signal }) });
  const mutation = useMutation({ mutationFn: () => api(`/incidents/${incident.id}/comments/`, { method: 'POST', body: { body } }), onSuccess: () => { setBody(''); client.invalidateQueries(); toast('Comment added.'); } });
  function submit(e: FormEvent) { e.preventDefault(); mutation.mutate(); }
  return <div className="conversation">{query.isPending ? <Loading label="Loading comments…" /> : query.isError ? <PageError error={query.error} retry={() => query.refetch()} /> : <>{query.data.results.length ? <ul className="comments">{query.data.results.map(comment => <li key={comment.id}><Avatar name={comment.author.display_name} /><div><div className="comment-meta"><strong>{comment.author.display_name}</strong><time title={dateTime(comment.created_at)}>{relativeTime(comment.created_at)}</time></div><p>{comment.body}</p></div></li>)}</ul> : <Empty title="Start the conversation" message="Share an observation, a question, or the next step." />}<Pagination page={page} count={query.data.count} onPage={setPage} /></>}
    {incident.permissions.comment ? <form className="comment-form" onSubmit={submit}><label htmlFor="comment-body">Add an update</label><textarea id="comment-body" required maxLength={5000} rows={3} placeholder="Keep the team in the loop…" value={body} onChange={e => setBody(e.target.value)} /><ErrorNotice error={mutation.error} /><div><span>Comments are part of the incident record.</span><Button type="submit" busy={mutation.isPending} disabled={!body.trim()}><Send size={15} />Post comment</Button></div></form> : <p className="closed-note"><CheckCircle2 size={18} />This incident is closed. Its conversation is preserved.</p>}
  </div>;
}

function IncidentActivity({ id }: { id: number }) {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['incident-activity', id, page], queryFn: ({ signal }) => api<Page<AuditEvent>>(`/incidents/${id}/activity/?page=${page}`, { signal }) });
  return query.isPending ? <Loading /> : query.isError ? <PageError error={query.error} retry={() => query.refetch()} /> : <div className="incident-activity"><Activity detailed events={query.data.results} /><Pagination page={page} count={query.data.count} onPage={setPage} /></div>;
}

export function IncidentDetail() {
  const { id } = useParams();
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState<Status | null>(null);
  const [tab, setTab] = useState('conversation');
  const query = useQuery({ queryKey: ['incident', id], queryFn: ({ signal }) => api<Incident>(`/incidents/${id}/`, { signal }) });
  if (query.isPending) return <Loading />;
  if (query.isError) return <PageError error={query.error} retry={() => query.refetch()} />;
  const item = query.data;
  return <><nav className="breadcrumbs" aria-label="Breadcrumb"><Link to="/incidents">Incidents</Link><span>/</span><span>{item.reference}</span></nav><div className="detail-heading"><div><div className="detail-badges"><span className="case-ref">{item.reference}</span><StatusBadge status={item.status} /><PriorityBadge priority={item.priority} /></div><h1>{item.title}</h1><p>Reported by {item.reporter.display_name} · <time title={dateTime(item.created_at)}>{relativeTime(item.created_at)}</time></p></div>{item.permissions.edit && <Button variant="secondary" onClick={() => setEditing(true)}><Pencil size={16} />Edit incident</Button>}</div>
    <div className="panel workflow-panel"><StateRail status={item.status} />{item.allowed_transitions.length > 0 && <div className="workflow-actions"><span>Next step</span>{item.allowed_transitions.map(state => <Button key={state} variant={state === 'in_progress' && item.status === 'resolved' ? 'secondary' : 'primary'} onClick={() => setTarget(state)}>{state === 'open' ? 'Reopen incident' : state === 'in_progress' && item.status === 'resolved' ? 'Return to in progress' : `Move to ${statuses[state].toLowerCase()}`}</Button>)}</div>}</div>
    <div className="detail-grid"><div className="detail-main"><section className="panel description-panel"><h2><FileText size={18} />Incident details</h2><p className="incident-description">{item.description}</p>{item.resolution && <div className="resolution"><h3><CheckCircle2 size={18} />Resolution</h3><p>{item.resolution}</p>{item.resolved_at && <span>{dateTime(item.resolved_at)}</span>}</div>}</section><section className="panel discussion-panel"><div className="tabs"><button className={tab === 'conversation' ? 'active' : ''} onClick={() => setTab('conversation')}><MessageSquare size={16} />Conversation</button><button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}><Clock3 size={16} />Activity log</button></div>{tab === 'conversation' ? <Conversation incident={item} /> : <IncidentActivity id={item.id} />}</section></div>
      <aside className="panel properties"><h2>Properties</h2><Assignment key={`${item.id}-${item.version}`} incident={item} /><dl><div><dt>Priority</dt><dd><PriorityBadge priority={item.priority} /></dd></div><div><dt>Category</dt><dd>{categories[item.category]}</dd></div><div><dt>Affected service</dt><dd>{item.service}</dd></div><div><dt>Reported by</dt><dd><span className="assignee"><Avatar name={item.reporter.display_name} small />{item.reporter.display_name}</span></dd></div><div><dt>Created</dt><dd>{dateTime(item.created_at)}</dd></div><div><dt>Last updated</dt><dd>{dateTime(item.updated_at)}</dd></div></dl><div className="record-note"><Clock3 size={16} /><span>Every change leaves a clear record.</span></div></aside></div>
    {editing && <IncidentForm incident={item} onClose={() => setEditing(false)} />}{target && <TransitionDialog incident={item} target={target} onClose={() => setTarget(null)} />}</>;
}
