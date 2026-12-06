import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { Alert, Button, Card, EmptyState, ErrorBox, Field, Icon, Input, Modal, PageHeader, Spinner, Switch } from '../ui';
import { ago, ORG_LABEL, ROLE_LABEL } from '../format';

const MATRIX = [
  ['Create and edit monitored directories', true, false], ['Propose a baseline', true, false], ['Approve or reject a baseline', false, true], ['Run a scan on demand', true, false],
  ['Acknowledge and resolve incidents', true, false], ['Close incidents', false, true], ['Verify attestations and browse the ledger', true, true], ['Export PDF / CSV reports', true, true], ['Manage users', true, false]
];

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++; if (pw.length >= 12) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}

function PasswordInput({ value, onChange }) {
  const s = strength(value);
  return (<><Input type="password" autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
    <div className="flex gap-1 mt-2" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={`h-1 flex-1 rounded ${s >= n ? ['', 'bg-state-deleted', 'bg-status-warning', 'bg-status-medium', 'bg-status-approved'][s] : 'bg-border'}`} />)}</div>
    <div className="text-xs text-on-surface-muted mt-1">At least 8 characters with letters and digits. {['Very weak', 'Weak', 'Fair', 'Good', 'Strong'][s]}.</div></>);
}

function AddUser({ onClose, onDone }) {
  const [f, setF] = useState({ username: '', fullName: '', password: '', role: 'AUDITOR' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(null); try { await api.post('/users', f); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (
    <Modal title="Add user" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!f.username || !f.fullName || !f.password} onClick={save}>Create user</Button></>}>
      <div className="space-y-4">
        {err && <ErrorBox error={err} />}
        <Field label="Username" required hint="3-50 characters: lowercase letters, digits, dot, dash, underscore"><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} /></Field>
        <Field label="Full name" required><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label="Password" required><PasswordInput value={f.password} onChange={(v) => setF({ ...f, password: v })} /></Field>
        <div><div className="text-[13px] font-medium mb-1.5">Role</div>
          <div className="grid grid-cols-2 gap-3">{['ADMIN', 'AUDITOR'].map((r) => (
            <button key={r} type="button" onClick={() => setF({ ...f, role: r })} aria-pressed={f.role === r} className={`text-left rounded-lg border p-3 ${f.role === r ? 'border-primary bg-primary-container ring-2 ring-primary/15' : 'border-border hover:border-border-strong'}`}>
              <div className="font-semibold text-sm">{ROLE_LABEL[r]}</div><div className="text-xs text-on-surface-muted mt-1">{ORG_LABEL[r]} · {r === 'ADMIN' ? 'Manages directories, proposes baselines, handles incidents' : 'Approves baselines, audits and closes incidents'}</div></button>))}</div></div>
      </div>
    </Modal>
  );
}

function ResetPassword({ user, onClose, onDone }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(null); try { await api.post(`/users/${user.id}/reset-password`, { password: pw }); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (<Modal title={`Reset password for ${user.username}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!pw} onClick={save}>Set new password</Button></>}>
    <div className="space-y-4">{err && <ErrorBox error={err} />}<Field label="New password" required><PasswordInput value={pw} onChange={setPw} /></Field></div></Modal>);
}

export default function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useData(() => api.get('/users'), []);
  const [add, setAdd] = useState(false);
  const [reset, setReset] = useState(null);
  const [matrix, setMatrix] = useState(false);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  async function patch(u, body, ok) { try { await api.patch(`/users/${u.id}`, body); toast.success(ok); reload(); } catch (e) { toast.error('Could not update user', e.message); } }
  return (
    <>
      <PageHeader title="User management" subtitle="Accounts for the web console. Each role signs ledger transactions with its own Fabric identity." actions={<Button variant="primary" icon="person_add" onClick={() => setAdd(true)}>Add user</Button>} />
      <Card pad={false} className="mb-6">
        <table className="grid-table"><thead><tr><th>User</th><th>Role</th><th>Organization</th><th>Active</th><th>Last sign-in</th><th>Actions</th></tr></thead>
          <tbody>{data.items.map((u) => (
            <tr key={u.id}>
              <td><div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center font-semibold">{u.fullName[0].toUpperCase()}</div><div><div className="font-medium">{u.fullName}{u.id === me.id && <span className="ml-2 text-xs text-on-surface-muted">(you)</span>}</div><div className="font-mono text-xs text-on-surface-muted">{u.username}</div></div></div></td>
              <td><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${u.role === 'ADMIN' ? 'bg-primary-container text-primary' : 'bg-accent-container text-accent-text'}`}>{ROLE_LABEL[u.role]}</span></td>
              <td>{u.org}</td>
              <td><Switch checked={u.active} disabled={u.id === me.id} label={`Active: ${u.username}`} onChange={(v) => patch(u, { active: v }, v ? 'User enabled' : 'User locked')} /></td>
              <td className="text-on-surface-muted">{u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</td>
              <td><div className="flex gap-2"><Button size="sm" icon="key" onClick={() => setReset(u)}>Reset password</Button>
                <Button size="sm" disabled={u.id === me.id} onClick={() => patch(u, { role: u.role === 'ADMIN' ? 'AUDITOR' : 'ADMIN' }, 'Role changed')}>{u.role === 'ADMIN' ? 'Make auditor' : 'Make admin'}</Button></div></td>
            </tr>))}
            <tr className="bg-surface-subtle"><td><div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full bg-state-unchanged-bg flex items-center justify-center"><Icon name="smart_toy" className="text-on-surface-muted" /></div><div><div className="font-medium">Daemon Scanner</div><div className="font-mono text-xs text-on-surface-muted">scanner</div></div></div></td>
              <td><span className="rounded-full px-2.5 py-1 text-xs font-medium bg-state-unchanged-bg text-on-surface-muted">Service account</span></td><td>Security Org</td><td colSpan={3} className="text-on-surface-muted">Writes scan results to the ledger. It cannot sign in to this console.</td></tr></tbody></table>
      </Card>
      <Card title="Permission matrix" action={<Button size="sm" variant="ghost" icon={matrix ? 'expand_less' : 'expand_more'} onClick={() => setMatrix(!matrix)}>{matrix ? 'Hide' : 'Show'}</Button>} pad={false}>
        {matrix && <><table className="grid-table"><thead><tr><th>Capability</th><th>Security Administrator</th><th>Auditor</th><th>Daemon Scanner</th></tr></thead>
          <tbody>{MATRIX.map(([c, a, u]) => <tr key={c}><td>{c}</td>{[a, u, false].map((v, i) => <td key={i}>{v ? <Icon name="check_circle" fill className="text-status-approved" /> : <Icon name="remove" className="text-border-strong" />}</td>)}</tr>)}
            <tr><td>Write scan results to the ledger</td><td><Icon name="remove" className="text-border-strong" /></td><td><Icon name="remove" className="text-border-strong" /></td><td><Icon name="check_circle" fill className="text-status-approved" /></td></tr></tbody></table>
          <div className="p-4"><Alert tone="info">The same rules are enforced again inside the chaincode using each identity's certificate, so they hold even if this console is bypassed.</Alert></div></>}
      </Card>
      {add && <AddUser onClose={() => setAdd(false)} onDone={() => { setAdd(false); toast.success('User created'); reload(); }} />}
      {reset && <ResetPassword user={reset} onClose={() => setReset(null)} onDone={() => { setReset(null); toast.success('Password updated'); }} />}
    </>
  );
}
