import { Link } from 'react-router-dom';
import { UserRound } from 'lucide-react';
import type { Incident } from '../types';
import { Avatar, Empty, PriorityBadge, relativeTime, StatusBadge } from './ui';

export function IncidentTable({ incidents, compact = false }: { incidents: Incident[]; compact?: boolean }) {
  if (!incidents.length) return <Empty title="No incidents here" message="Try changing your filters, or report an incident to get started." />;
  return <div className="table-scroll"><table className="incident-table"><thead><tr><th>Incident</th><th>Status</th><th>Priority</th>{!compact && <th>Assignee</th>}<th>Reported</th></tr></thead><tbody>{incidents.map(item => <tr key={item.id}>
    <td><Link className="incident-title" to={`/incidents/${item.id}`}><span className="case-ref">{item.reference}</span><strong>{item.title}</strong></Link><span className="service-label">{item.service}</span></td>
    <td><StatusBadge status={item.status} /></td><td><PriorityBadge priority={item.priority} /></td>
    {!compact && <td>{item.assignee ? <span className="assignee"><Avatar name={item.assignee.display_name} small /><span>{item.assignee.display_name}</span></span> : <span className="unassigned"><UserRound size={15} />Unassigned</span>}</td>}
    <td><time dateTime={item.created_at} title={new Date(item.created_at).toLocaleString()}>{relativeTime(item.created_at)}</time></td>
  </tr>)}</tbody></table></div>;
}
