export type Role = 'reporter' | 'responder' | 'admin';
export type Status = 'open' | 'triaged' | 'in_progress' | 'resolved' | 'closed';
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type Category = 'application' | 'infrastructure' | 'security' | 'access' | 'other';
export interface Person { id: number; display_name: string; role: Role }
export interface User extends Person { email: string; is_active: boolean }
export interface Incident {
  id: number; reference: string; title: string; description: string; status: Status; priority: Priority;
  category: Category; service: string; reporter: Person; assignee: Person | null; resolution: string; version: number;
  created_at: string; updated_at: string; resolved_at: string | null; closed_at: string | null;
  permissions: { edit: boolean; assign: boolean; claim: boolean; comment: boolean }; allowed_transitions: Status[];
}
export interface Page<T> { count: number; next: string | null; previous: string | null; results: T[] }
export interface Comment { id: number; author: Person; body: string; created_at: string }
export interface AuditEvent { id: number; actor: Person | null; incident: number | null; incident_reference: string | null; action: string; changes: Record<string, unknown>; created_at: string }
export interface Dashboard {
  total: number; active: number; critical: number; unassigned: number; assigned_to_me: number; resolved_this_week: number;
  average_resolution_hours: number | null; by_status: Record<Status, number>; by_priority: Record<Priority, number>;
  trend: { date: string; created: number; resolved: number }[]; activity: AuditEvent[];
}
export interface IncidentInput { title: string; description: string; priority: Priority; category: Category; service: string }
export const statuses: Record<Status, string> = { open: 'Open', triaged: 'Triaged', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
export const priorities: Record<Priority, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
export const categories: Record<Category, string> = { application: 'Application', infrastructure: 'Infrastructure', security: 'Security', access: 'Access', other: 'Other' };
export const roles: Record<Role, string> = { reporter: 'Reporter', responder: 'Responder', admin: 'Administrator' };
