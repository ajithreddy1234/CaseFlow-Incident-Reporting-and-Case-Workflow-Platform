import { Link } from 'react-router-dom';
import { CirclePlus, GitBranch, MessageSquare, ShieldCheck, UserRoundCheck } from 'lucide-react';
import type { AuditEvent } from '../types';
import { statuses } from '../types';
import { dateTime, Empty, relativeTime } from './ui';

const labels: Record<string, string> = { 'incident.created': 'reported an incident', 'incident.updated': 'updated incident details', 'incident.transitioned': 'changed the status', 'incident.assigned': 'updated the assignment', 'comment.created': 'added a comment', 'auth.login': 'signed in', 'auth.registered': 'created an account', 'user.access_changed': 'updated account access' };
export function Activity({ events, detailed = false }: { events: AuditEvent[]; detailed?: boolean }) {
  if (!events.length) return <Empty title="No activity yet" message="Changes and conversations will appear here." />;
  return <ol className={`activity-list ${detailed ? 'detailed' : ''}`}>{events.map(event => {
    const Icon = event.action.includes('transition') ? GitBranch : event.action.includes('comment') ? MessageSquare : event.action.includes('assign') ? UserRoundCheck : event.action.startsWith('auth') || event.action.startsWith('user') ? ShieldCheck : CirclePlus;
    const change = event.changes.status as { from?: keyof typeof statuses; to?: keyof typeof statuses } | undefined;
    const note = typeof event.changes.note === 'string' ? event.changes.note : null;
    return <li key={event.id}><span className={`activity-icon ${event.action.includes('transition') ? 'purple' : ''}`}><Icon size={16} /></span><div className="activity-content"><p><strong>{event.actor?.display_name || 'System'}</strong> {labels[event.action] || event.action}</p><div className="activity-meta">{event.incident && <Link to={`/incidents/${event.incident}`}>{event.incident_reference}</Link>}{change?.to && <span>{change.from ? `${statuses[change.from]} → ` : ''}{statuses[change.to]}</span>}<time title={dateTime(event.created_at)}>{relativeTime(event.created_at)}</time></div>{detailed && note && <p className="activity-note">{note}</p>}{detailed && !change && Object.keys(event.changes).length > 0 && <details><summary>View recorded changes</summary><pre>{JSON.stringify(event.changes, null, 2)}</pre></details>}</div></li>;
  })}</ol>;
}
