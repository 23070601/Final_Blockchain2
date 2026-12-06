import { useState } from 'react';
import { Button, Field, Icon, Input } from '../ui';
import { useAuth } from '../state';

export default function Login() {
  const { login } = useAuth();
  const [username, setU] = useState('');
  const [password, setP] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await login(username.trim(), password); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const features = [['fingerprint', 'SHA-256 fingerprints stored on the blockchain'], ['group', 'Two-person baseline approval'], ['notifications_active', 'Real-time tamper alerts']];
  return (
    <div className="h-full flex">
      <section className="hidden lg:flex w-[55%] bg-sidebar text-on-sidebar flex-col justify-between p-14 relative overflow-hidden">
        <div className="flex items-center gap-3"><div className="w-10 h-10 rounded-md bg-accent flex items-center justify-center"><Icon name="verified_user" fill className="text-on-accent" /></div><span className="text-xl font-semibold">DocGuard Chain</span></div>
        <div className="relative z-10 max-w-xl">
          <h1 className="text-[40px] leading-[48px] font-bold tracking-tight">Protect document integrity with an immutable ledger</h1>
          <p className="mt-4 text-on-sidebar-muted text-base">Records, accounting files and system logs are fingerprinted and anchored on Hyperledger Fabric, so any silent edit, deletion or injected file is detected and cannot be hidden.</p>
          <ul className="mt-10 space-y-5">{features.map(([ic, t]) => <li key={t} className="flex items-center gap-4"><div className="w-10 h-10 rounded-md bg-primary flex items-center justify-center"><Icon name={ic} className="text-accent" /></div><span className="text-[15px]">{t}</span></li>)}</ul>
        </div>
        <svg aria-hidden="true" className="absolute right-[-40px] bottom-[-30px] opacity-20" width="520" height="320" viewBox="0 0 520 320" fill="none" stroke="#93ACD8" strokeWidth="2">
          {[0, 1, 2, 3].map((i) => <rect key={i} x={20 + i * 125} y={110 + (i % 2) * 30} width="100" height="100" rx="12" />)}
          {[0, 1, 2].map((i) => <path key={i} d={`M${120 + i * 125} ${160 + (i % 2) * 30} H${145 + i * 125}`} />)}
        </svg>
        <div className="text-xs text-on-sidebar-muted">Hyperledger Fabric 2.5 · Two organizations: Security Org and Audit Org</div>
      </section>
      <section className="flex-1 flex items-center justify-center bg-surface p-8">
        <form onSubmit={submit} className="w-full max-w-[400px]" noValidate>
          <h2 className="text-[28px] font-bold tracking-tight">Sign in</h2>
          <p className="text-on-surface-muted mt-1 mb-8">Use your DocGuard account to continue.</p>
          {error && <div role="alert" className="mb-5 flex items-start gap-2 rounded-md border border-state-deleted/40 bg-state-deleted-bg text-state-deleted-text px-3 py-2.5 text-sm"><Icon name="error" fill className="!text-[18px] mt-0.5" />{error}</div>}
          <div className="space-y-5">
            <Field label="Username"><Input autoFocus autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} placeholder="e.g. hang.nt" /></Field>
            <Field label="Password">
              <div className="relative">
                <Input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} className="pr-11" />
                <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-muted"><Icon name={show ? 'visibility_off' : 'visibility'} /></button>
              </div>
            </Field>
          </div>
          <Button variant="primary" type="submit" loading={busy} disabled={!username || !password} className="w-full mt-7">Sign in</Button>
          <p className="text-xs text-on-surface-muted mt-8 text-center">Version 1.0 · Blockchain and Financial Technology, Project 5</p>
        </form>
      </section>
    </div>
  );
}
