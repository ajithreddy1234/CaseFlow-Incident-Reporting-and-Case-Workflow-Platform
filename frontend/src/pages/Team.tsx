import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { ShieldCheck, Users } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import type { Page, Role, User } from '../types';
import { roles } from '../types';
import { Avatar, Button, ErrorNotice, Loading, Modal, PageError, Pagination, useToast } from '../components/ui';

function EditMember({ user, onClose }: { user: User; onClose: () => void }) {
  const [role, setRole] = useState<Role>(user.role); const [active, setActive] = useState(user.is_active);
  const client = useQueryClient(); const toast = useToast();
  const mutation = useMutation({ mutationFn: () => api(`/users/${user.id}/`, { method: 'PATCH', body: { role, is_active: active } }), onSuccess: () => { client.invalidateQueries(); toast('Team member access updated.'); onClose(); } });
  return <Modal title="Manage access" subtitle={user.display_name} onClose={onClose} busy={mutation.isPending}><form className="form-stack" onSubmit={e => { e.preventDefault(); mutation.mutate(); }}><ErrorNotice error={mutation.error} /><label>Workspace role<select value={role} onChange={e => setRole(e.target.value as Role)}>{Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="checkbox-label"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />Account is active</label><p className="form-note">Reassign non-closed incidents before removing responder access or deactivating an account.</p><div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>Cancel</Button><Button busy={mutation.isPending}>Save access</Button></div></form></Modal>;
}
export function Team() {
  const { user } = useAuth(); const [page, setPage] = useState(1); const [selected, setSelected] = useState<User | null>(null);
  const query = useQuery({ queryKey: ['users', page], queryFn: ({ signal }) => api<Page<User>>(`/users/?page=${page}`, { signal }), enabled: user?.role === 'admin' });
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return <><div className="page-heading"><div><div className="eyebrow">THE PEOPLE BEHIND THE RESPONSE</div><h1>Team & access</h1><p>Give each person the access they need to keep things moving.</p></div><span className="period"><Users size={17} />{query.data?.count ?? '…'} members</span></div><div className="role-cards">{[['Reporter', 'Report incidents, follow your cases, and confirm resolutions.'], ['Responder', 'Review the incident queue, claim work, and drive resolution.'], ['Administrator', 'Manage all incidents, assignments, and workspace access.']].map(([name, text]) => <div className="panel" key={name}><ShieldCheck size={21} /><h3>{name}</h3><p>{text}</p></div>)}</div><section className="panel">{query.isPending ? <Loading /> : query.isError ? <PageError error={query.error} retry={() => query.refetch()} /> : <><div className="table-scroll"><table className="team-table"><thead><tr><th>Team member</th><th>Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{query.data.results.map(person => <tr key={person.id}><td><div className="person-line"><Avatar name={person.display_name} /><div><strong>{person.display_name}{person.id === user.id && <span className="you-label">You</span>}</strong><span>{person.email}</span></div></div></td><td>{roles[person.role]}</td><td><span className={`badge ${person.is_active ? 'status-resolved' : 'status-closed'}`}>{person.is_active ? 'Active' : 'Inactive'}</span></td><td><Button variant="secondary" disabled={person.id === user.id} onClick={() => setSelected(person)}>Manage access</Button></td></tr>)}</tbody></table></div><Pagination page={page} count={query.data.count} onPage={setPage} /></>}</section>{selected && <EditMember user={selected} onClose={() => setSelected(null)} />}</>;
}
