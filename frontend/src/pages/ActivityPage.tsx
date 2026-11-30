import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { AuditEvent, Page } from '../types';
import { Activity } from '../components/Activity';
import { Loading, PageError, Pagination } from '../components/ui';

export function ActivityPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['audit', page], queryFn: ({ signal }) => api<Page<AuditEvent>>(`/audit/?page=${page}`, { signal }) });
  return <><div className="page-heading"><div><div className="eyebrow">A SHARED RECORD OF WHAT HAPPENED</div><h1>Activity log</h1><p>Follow the decisions, updates, and conversations across your workspace.</p></div><span className="period"><ShieldCheck size={17} />Read-only record</span></div><section className="panel audit-page">{query.isPending ? <Loading /> : query.isError ? <PageError error={query.error} retry={() => query.refetch()} /> : <><Activity detailed events={query.data.results} /><Pagination page={page} count={query.data.count} onPage={setPage} /></>}</section></>;
}
