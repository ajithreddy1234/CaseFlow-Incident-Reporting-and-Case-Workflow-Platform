import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Activity as ActivityIcon, CalendarDays, CheckCheck, Clock3, Flame, Plus, Radio, SlidersHorizontal } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import type { Dashboard as DashboardData, Incident, Page, Status } from '../types';
import { statuses } from '../types';
import { Activity } from '../components/Activity';
import { IncidentForm } from '../components/IncidentForm';
import { IncidentTable } from '../components/IncidentTable';
import { Button, Loading, PageError } from '../components/ui';

function TrendChart({ data }: { data: DashboardData['trend'] }) {
  const max = Math.max(4, ...data.flatMap(d => [d.created, d.resolved]));
  const width = 600, height = 164;
  const points = (field: 'created' | 'resolved') => data.map((d, i) => `${36 + i * 88},${height - 14 - (d[field] / max) * 120}`).join(' ');
  return <div className="trend-chart"><svg viewBox={`0 0 ${width} ${height + 24}`} role="img" aria-label={`Incidents in the last seven days: ${data.reduce((n, d) => n + d.created, 0)} reported and ${data.reduce((n, d) => n + d.resolved, 0)} resolved.`}>
    <defs><linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity=".16" /><stop offset="100%" stopColor="#6366f1" stopOpacity=".01" /></linearGradient></defs>
    {[0, 1, 2, 3].map(i => <g key={i}><line x1="36" y1={30 + i * 40} x2="574" y2={30 + i * 40} stroke="#e9edf4" strokeDasharray="4 5" /><text x="8" y={34 + i * 40} fill="#7a8397" fontSize="12">{Math.round(max * (1 - i / 3))}</text></g>)}
    <polygon points={`36,150 ${points('created')} 564,150`} fill="url(#trend-fill)" />
    <polyline points={points('created')} fill="none" stroke="#6965e8" strokeWidth="2.5" strokeLinejoin="round" />
    <polyline points={points('resolved')} fill="none" stroke="#16a894" strokeWidth="2.5" strokeLinejoin="round" />
    {data.map((d, i) => <g key={d.date}><circle cx={36 + i * 88} cy={height - 14 - d.created / max * 120} r="4" fill="#6965e8" stroke="white" strokeWidth="2"><title>{d.date}: {d.created} reported, {d.resolved} resolved</title></circle><text x={36 + i * 88} y="180" textAnchor="middle" fill="#7a8397" fontSize="12">{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}</text></g>)}
  </svg></div>;
}

export function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const [scope, setScope] = useState('all');
  const stats = useQuery({ queryKey: ['dashboard'], queryFn: ({ signal }) => api<DashboardData>('/dashboard/', { signal }) });
  const incidents = useQuery({ queryKey: ['incidents', 'overview', scope], queryFn: ({ signal }) => api<Page<Incident>>(`/incidents/?page_size=5&scope=${scope}`, { signal }) });
  if (stats.isPending) return <Loading />;
  if (stats.isError) return <PageError error={stats.error} retry={() => stats.refetch()} />;
  const data = stats.data;
  const statsCards = [
    { label: 'Active incidents', value: data.active, note: `${data.unassigned} awaiting assignment`, Icon: Radio, tone: 'indigo', to: '/incidents' },
    { label: 'Critical incidents', value: data.critical, note: data.critical ? 'Require immediate attention' : 'No critical incidents open', Icon: Flame, tone: 'red', to: '/incidents?priority=critical' },
    { label: 'Resolved this week', value: data.resolved_this_week, note: 'Over the last 7 days', Icon: CheckCheck, tone: 'teal', to: '/incidents?status=resolved' },
    { label: 'Avg. resolution time', value: data.average_resolution_hours === null ? '—' : `${data.average_resolution_hours}h`, note: 'Across resolved incidents', Icon: Clock3, tone: 'amber', to: '/incidents?status=resolved' },
  ];
  const total = data.total || 1;
  let offset = 0;
  const palette = ['#8c9bb4', '#e7ae45', '#7168e8', '#24aa94', '#cfd6e3'];
  const gradient = (Object.entries(data.by_status) as [Status, number][]).map(([, count], index) => { const start = offset; offset += count / total * 100; return `${palette[index]} ${start}% ${offset}%`; }).join(',');
  return <>
    <div className="page-heading"><div><div className="eyebrow">YOUR OPERATIONS, AT A GLANCE</div><h1>Incident overview</h1><p>{user?.role === 'reporter' ? 'Track your reports and stay close to every resolution.' : `Welcome back, ${user?.display_name.split(' ')[0]}. Here’s where things stand.`}</p></div><div className="heading-actions"><span className="period"><CalendarDays size={16} />Last 7 days</span><Button onClick={() => setReporting(true)}><Plus size={18} />Report incident</Button></div></div>
    <div className="stat-grid">{statsCards.map(({ label, value, note, Icon, tone, to }) => <Link to={to} className="stat-card" key={label}><div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}><Icon size={19} /></span></div><strong>{value}</strong><p><span className={`tiny-line ${tone}`} />{note}</p></Link>)}</div>
    <div className="charts-grid"><section className="panel trend-panel"><div className="panel-heading"><div><h2>Incident trends</h2><p>A week of reports and resolutions</p></div><div className="chart-legend"><span><i className="indigo" />Reported</span><span><i className="teal" />Resolved</span></div></div><TrendChart data={data.trend} /></section>
      <section className="panel breakdown-panel"><div className="panel-heading"><div><h2>Workflow snapshot</h2><p>Every incident, by status</p></div><SlidersHorizontal size={18} className="muted" /></div><div className="breakdown"><div className="donut" style={{ background: data.total ? `conic-gradient(${gradient})` : '#e9edf4' }}><div><strong>{data.total}</strong><span>Total incidents</span></div></div><ul>{(Object.entries(data.by_status) as [Status, number][]).map(([status, count], index) => <li key={status}><Link to={`/incidents?status=${status}`}><span className="legend-dot" style={{ background: palette[index] }} />{statuses[status]}<strong>{count}</strong></Link></li>)}</ul></div></section>
    </div>
    {user?.role === 'responder' && <Link className="queue-callout" to="/incidents?scope=mine"><ActivityIcon size={19} /><span><strong>{data.assigned_to_me} active incidents in your queue.</strong> Pick up where you left off.</span><span className="text-link">View my queue</span></Link>}
    <div className="overview-bottom"><section className="panel recent-panel"><div className="panel-heading"><div><h2>Recent incidents <span className="count-pill">{incidents.data?.count ?? '…'}</span></h2><p>A closer look at what needs attention</p></div><Link to="/incidents" className="text-link">View all</Link></div><div className="tabs"><button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>All incidents</button><button className={scope === 'mine' ? 'active' : ''} onClick={() => setScope('mine')}>{user?.role === 'reporter' ? 'My reports' : 'Assigned to me'}</button><button className={scope === 'unassigned' ? 'active' : ''} onClick={() => setScope('unassigned')}>Unassigned</button></div>{incidents.isPending ? <Loading label="Loading incidents…" /> : incidents.isError ? <PageError error={incidents.error} retry={() => incidents.refetch()} /> : <IncidentTable compact incidents={incidents.data.results} />}</section>
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>The latest from your workspace</p></div><ActivityIcon size={19} className="muted" /></div><Activity events={data.activity} /><Link className="activity-footer" to="/activity">View all activity</Link></section></div>
    <div className="workspace-footer"><span><span className="footer-mark" /> Every incident has a way forward.</span><span>CaseFlow workspace</span></div>
    {reporting && <IncidentForm onClose={() => setReporting(false)} onSaved={item => navigate(`/incidents/${item.id}`)} />}
  </>;
}
