import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Activity, BookOpen, ChevronDown, CircleHelp, ClipboardList, Layers3, LayoutDashboard, LogOut, Menu, PanelLeftClose, ShieldCheck, Users, Workflow } from 'lucide-react';
import { useAuth } from './auth';
import { roles } from './types';
import { Avatar, ErrorNotice, Loading } from './components/ui';
import { ActivityPage } from './pages/ActivityPage';
import { Dashboard } from './pages/Dashboard';
import { Guide } from './pages/Guide';
import { IncidentDetail } from './pages/IncidentDetail';
import { Incidents } from './pages/Incidents';
import { Login } from './pages/Login';
import { Team } from './pages/Team';

function Shell() {
  const { user, loading, logout, startupError } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoutError, setLogoutError] = useState<unknown>(null);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  const section = location.pathname.startsWith('/incidents') ? 'Incidents' : location.pathname === '/activity' ? 'Activity log' : location.pathname === '/team' ? 'Team & access' : location.pathname === '/guide' ? 'Workspace guide' : 'Overview';
  async function signOut() { setSigningOut(true); setLogoutError(null); try { await logout(); } catch (error) { setLogoutError(error); } finally { setSigningOut(false); } }
  const links = [{ to: '/', label: 'Overview', Icon: LayoutDashboard }, { to: '/incidents', label: 'Incidents', Icon: ClipboardList }, ...(user.role !== 'reporter' ? [{ to: '/incidents?scope=mine', label: 'My queue', Icon: Workflow }] : []), { to: '/activity', label: 'Activity log', Icon: Activity }];
  return <div className="app-shell"><a className="skip-link" href="#main">Skip to content</a>{mobileOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}<aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}><div className="sidebar-brand"><NavLink to="/" className="brand" onClick={() => setMobileOpen(false)}><span className="brand-icon"><Layers3 size={23} /></span>CaseFlow<span className="brand-period">.</span></NavLink><button className="mobile-close icon-button" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><PanelLeftClose size={20} /></button></div><div className="workspace-selector"><span className="workspace-monogram">C</span><div><strong>CaseFlow workspace</strong><span>Incident management</span></div><ChevronDown size={14} /></div><div className="nav-label">WORKSPACE</div><nav className="primary-nav" aria-label="Main navigation">{links.map(({ to, label, Icon }) => { const active = to === '/' ? location.pathname === '/' : to.includes('?') ? location.pathname === '/incidents' && location.search.includes('scope=mine') : location.pathname.startsWith(to) && !(to === '/incidents' && location.search.includes('scope=mine')); return <NavLink key={to} to={to} className={() => active ? 'nav-item active' : 'nav-item'} onClick={() => setMobileOpen(false)}><Icon size={19} /><span>{label}</span>{active && <span className="nav-active-mark" />}</NavLink>; })}</nav>{user.role === 'admin' && <><div className="nav-label administration">ADMINISTRATION</div><NavLink to="/team" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setMobileOpen(false)}><Users size={19} />Team & access</NavLink></>}<div className="sidebar-bottom"><div className="sidebar-guide"><span><BookOpen size={19} /></span><h3>A little clarity goes a long way.</h3><p>Get to know your incident workflow.</p><NavLink to="/guide" onClick={() => setMobileOpen(false)}>Explore the guide</NavLink></div><NavLink className="help-link" to="/guide" onClick={() => setMobileOpen(false)}><CircleHelp size={17} />Workspace help</NavLink><div className="profile"><Avatar name={user.display_name} /><div><strong>{user.display_name}</strong><span>{roles[user.role]}</span></div><button aria-label="Sign out" title="Sign out" disabled={signingOut} onClick={signOut}><LogOut size={17} /></button></div><ErrorNotice error={logoutError} /></div></aside><div className="main-shell"><header className="topbar"><div><button className="mobile-toggle icon-button" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu size={21} /></button><span className="topbar-workspace">Workspace</span><span className="topbar-divider">/</span><span>{section}</span></div><div className="topbar-right"><span><ShieldCheck size={15} />{roles[user.role]} access</span><span className="topbar-separator" /><Avatar name={user.display_name} small /></div></header><main id="main" className="main-content"><ErrorNotice error={startupError} /><Outlet /></main></div></div>;
}

export function App() {
  const { loading } = useAuth();
  if (loading) return <div className="startup"><Layers3 size={36} /><Loading label="Opening CaseFlow…" /></div>;
  return <Routes><Route path="/login" element={<Login />} /><Route path="/register" element={<Login register />} /><Route element={<Shell />}><Route index element={<Dashboard />} /><Route path="incidents" element={<Incidents />} /><Route path="incidents/:id" element={<IncidentDetail />} /><Route path="activity" element={<ActivityPage />} /><Route path="team" element={<Team />} /><Route path="guide" element={<Guide />} /><Route path="*" element={<div className="panel empty-state"><h1>Page not found</h1><p>The page may have moved, or the link is incorrect.</p><NavLink className="text-link" to="/">Back to overview</NavLink></div>} /></Route></Routes>;
}
