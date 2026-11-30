import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ListFilter, Plus, Search, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import type { Incident, Page } from '../types';
import { categories, priorities, statuses } from '../types';
import { IncidentForm } from '../components/IncidentForm';
import { IncidentTable } from '../components/IncidentTable';
import { Button, Loading, PageError, Pagination } from '../components/ui';

export function Incidents() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') || '');
  const [reporting, setReporting] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const serialized = params.toString();
  const page = Number(params.get('page')) || 1;
  const scope = params.get('scope') || 'all';
  function update(key: string, value: string) { setParams(current => { const next = new URLSearchParams(current); value ? next.set(key, value) : next.delete(key); if (key !== 'page') next.delete('page'); return next; }); }
  useEffect(() => { const timer = window.setTimeout(() => { if (search !== (params.get('search') || '')) update('search', search); }, 300); return () => window.clearTimeout(timer); }, [search]); // URL is updated only after typing settles.
  useEffect(() => { setSearch(params.get('search') || ''); }, [serialized]);
  const query = useQuery({ queryKey: ['incidents', serialized], queryFn: ({ signal }) => api<Page<Incident>>(`/incidents/?${serialized}`, { signal }) });
  const filterCount = ['status', 'priority', 'category'].filter(key => params.has(key)).length;
  return <><div className="page-heading"><div><div className="eyebrow">FROM REPORT TO RESOLUTION</div><h1>{scope === 'mine' && user?.role !== 'reporter' ? 'My queue' : 'Incidents'}</h1><p>{user?.role === 'reporter' ? 'Your reports, updates, and resolutions in one place.' : 'Keep every issue visible and every next step clear.'}</p></div><Button onClick={() => setReporting(true)}><Plus size={18} />Report incident</Button></div>
    <section className="panel"><div className="list-toolbar"><div className="tabs no-border"><button className={scope === 'all' ? 'active' : ''} onClick={() => update('scope', '')}>All incidents <span className="count-pill">{query.data?.count ?? '…'}</span></button><button className={scope === 'mine' ? 'active' : ''} onClick={() => update('scope', 'mine')}>{user?.role === 'reporter' ? 'My reports' : 'Assigned to me'}</button><button className={scope === 'unassigned' ? 'active' : ''} onClick={() => update('scope', 'unassigned')}>Unassigned</button></div><span className="list-filter-label"><ListFilter size={16} />{filterCount ? `${filterCount} active filters` : 'All priorities'}</span></div>
      <div className="filters"><label className="search-field"><Search size={18} /><input aria-label="Search incidents" placeholder="Search by title, ID, or service…" value={search} onChange={e => setSearch(e.target.value)} />{search && <button aria-label="Clear search" onClick={() => { setSearch(''); update('search', ''); }}><X size={15} /></button>}</label>
        <select aria-label="Filter by status" value={params.get('status') || ''} onChange={e => update('status', e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="Filter by priority" value={params.get('priority') || ''} onChange={e => update('priority', e.target.value)}><option value="">All priorities</option>{Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="Filter by category" value={params.get('category') || ''} onChange={e => update('category', e.target.value)}><option value="">All categories</option>{Object.entries(categories).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
        <select aria-label="Sort incidents" value={params.get('ordering') || '-created_at'} onChange={e => update('ordering', e.target.value)}><option value="-created_at">Newest first</option><option value="created_at">Oldest first</option><option value="-updated_at">Recently updated</option><option value="title">Title A–Z</option></select>
      </div>
      {(filterCount > 0 || search) && <div className="filter-summary"><span>Showing matching incidents</span><button onClick={() => { setSearch(''); setParams({}); }}>Clear filters</button></div>}
      {query.isPending ? <Loading label="Loading incidents…" /> : query.isError ? <PageError error={query.error} retry={() => query.refetch()} /> : <><IncidentTable incidents={query.data.results} /><Pagination page={page} count={query.data.count} onPage={n => update('page', String(n))} /></>}
    </section>{reporting && <IncidentForm onClose={() => setReporting(false)} onSaved={item => navigate(`/incidents/${item.id}`)} />}</>;
}
