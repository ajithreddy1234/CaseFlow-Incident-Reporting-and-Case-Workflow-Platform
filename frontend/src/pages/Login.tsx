import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Check, Layers3, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth';
import { Button, ErrorNotice } from '../components/ui';

export function Login({ register = false }: { register?: boolean }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (auth.user) return <Navigate to="/" replace />;
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      if (register) await auth.register(name, email, password); else await auth.login(email, password);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return <div className="auth-layout"><section className="auth-brand"><Link to="/" className="brand"><span className="brand-icon"><Layers3 size={24} /></span>CaseFlow<span className="brand-period">.</span></Link><div className="auth-pitch"><span className="eyebrow light">A CLEARER PATH TO RESOLUTION</span><h1>Less friction.<br />More forward.</h1><p>Bring every incident, conversation, and decision into one focused workspace.</p><div className="auth-features">{['Report with context', 'Respond with confidence', 'Resolve with a clear record'].map(text => <div key={text}><span><Check size={15} /></span>{text}</div>)}</div><div className="auth-preview"><div className="preview-caption"><span className="pulse-dot" /> TEAM WORKSPACE</div><div className="preview-line"><span className="preview-check"><Check size={16} /></span><div><strong>Service restored</strong><p>From first report to final resolution.</p></div><span className="badge status-resolved">Resolved</span></div></div></div><div className="auth-footer"><ShieldCheck size={17} /> Built for accountable incident response</div></section>
    <main className="auth-main"><div className="auth-card"><span className="auth-symbol"><LockKeyhole size={24} /></span><h2>{register ? 'Create your account' : 'Welcome back'}</h2><p className="auth-intro">{register ? 'Start reporting incidents and keep track of their resolution.' : 'Sign in to your CaseFlow workspace.'}</p><ErrorNotice error={error || auth.startupError} /><form className="form-stack" onSubmit={submit}>
      {register && <label>Full name<input autoComplete="name" required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></label>}
      <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" /></label>
      <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 10 : undefined} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} placeholder={register ? 'At least 10 characters' : 'Enter your password'} /></label>
      {register && <p className="field-help">New accounts join as reporters. An administrator can grant responder access.</p>}
      <Button busy={busy} type="submit" className="full-width">{register ? 'Create account' : 'Sign in'}</Button>
    </form><p className="auth-switch">{register ? 'Already have an account?' : 'New to CaseFlow?'} <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link></p>
    {import.meta.env.VITE_DEMO_MODE === 'true' && !register && <div className="demo-box"><strong>Explore the local demo</strong><p>Choose a role to fill in the email. Use the demo password from the README.</p><div>{['admin', 'responder', 'reporter'].map(role => <button key={role} type="button" onClick={() => { setEmail(`${role}@caseflow.local`); setPassword(''); }} className="demo-role">{role}</button>)}</div></div>}
    <p className="auth-security"><ShieldCheck size={14} /> Your workspace. The right access for every role.</p></div></main></div>;
}
