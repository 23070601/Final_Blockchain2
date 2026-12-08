import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Alert, Button, Card, ErrorBox, Field, Icon, Input, Modal, PageHeader, Spinner, Switch } from '../ui';

const MATRIX = [
  ['usr.cap1', true, false], ['usr.cap2', true, false], ['usr.cap3', false, true], ['usr.cap4', true, false],
  ['usr.cap5', true, false], ['usr.cap6', false, true], ['usr.cap7', true, true], ['usr.cap8', true, true], ['usr.cap9', true, false]
];

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++; if (pw.length >= 12) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}

function PasswordInput({ value, onChange }) {
  const { t } = useI18n();
  const s = strength(value);
  return (<><Input type="password" autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
    <div className="flex gap-1 mt-2" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={`h-1 flex-1 rounded ${s >= n ? ['', 'bg-state-deleted', 'bg-status-warning', 'bg-status-medium', 'bg-status-approved'][s] : 'bg-border'}`} />)}</div>
    <div className="text-xs text-on-surface-muted mt-1">{t('usr.pwHint')} {t(`usr.pw${s}`)}.</div></>);
}

function AddUser({ onClose, onDone }) {
  const { t, roleLabel, orgLabel } = useI18n();
  const [f, setF] = useState({ username: '', fullName: '', password: '', role: 'AUDITOR' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(null); try { await api.post('/users', f); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (
    <Modal title={t('usr.addTitle')} onClose={onClose} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!f.username || !f.fullName || !f.password} onClick={save}>{t('usr.createBtn')}</Button></>}>
      <div className="space-y-4">
        {err && <ErrorBox error={err} />}
        <Field label={t('login.username')} required hint={t('usr.unameHint')}><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} /></Field>
        <Field label={t('usr.fullName')} required><Input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label={t('login.password')} required><PasswordInput value={f.password} onChange={(v) => setF({ ...f, password: v })} /></Field>
        <div><div className="text-[13px] font-medium mb-1.5">{t('usr.role')}</div>
          <div className="grid grid-cols-2 gap-3">{['ADMIN', 'AUDITOR'].map((r) => (
            <button key={r} type="button" onClick={() => setF({ ...f, role: r })} aria-pressed={f.role === r} className={`text-left rounded-lg border p-3 ${f.role === r ? 'border-primary bg-primary-container ring-2 ring-primary/15' : 'border-border hover:border-border-strong'}`}>
              <div className="font-semibold text-sm">{roleLabel(r)}</div><div className="text-xs text-on-surface-muted mt-1">{orgLabel(r)} · {r === 'ADMIN' ? t('usr.adminDesc') : t('usr.auditorDesc')}</div></button>))}</div></div>
      </div>
    </Modal>
  );
}

function ResetPassword({ user, onClose, onDone }) {
  const { t } = useI18n();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(null); try { await api.post(`/users/${user.id}/reset-password`, { password: pw }); onDone(); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (<Modal title={t('usr.resetTitle', { username: user.username })} onClose={onClose} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!pw} onClick={save}>{t('usr.setPwBtn')}</Button></>}>
    <div className="space-y-4">{err && <ErrorBox error={err} />}<Field label={t('usr.newPw')} required><PasswordInput value={pw} onChange={setPw} /></Field></div></Modal>);
}

export default function Users() {
  const { user: me } = useAuth();
  const { t, ago, roleLabel, orgLabel } = useI18n();
  const toast = useToast();
  const { data, error, loading, reload } = useData(() => api.get('/users'), []);
  const [add, setAdd] = useState(false);
  const [reset, setReset] = useState(null);
  const [matrix, setMatrix] = useState(false);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  async function patch(u, body, ok) { try { await api.patch(`/users/${u.id}`, body); toast.success(ok); reload(); } catch (e) { toast.error(t('usr.updateFail'), e.message); } }
  return (
    <>
      <PageHeader title={t('usr.title')} subtitle={t('usr.subtitle')} actions={<Button variant="primary" icon="person_add" onClick={() => setAdd(true)}>{t('usr.addBtn')}</Button>} />
      <Card pad={false} className="mb-6">
        <table className="grid-table"><thead><tr><th>{t('usr.thUser')}</th><th>{t('usr.role')}</th><th>{t('usr.thOrg')}</th><th>{t('usr.thActive')}</th><th>{t('usr.thLastLogin')}</th><th>{t('dir.thActions')}</th></tr></thead>
          <tbody>{data.items.map((u) => (
            <tr key={u.id}>
              <td><div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center font-semibold">{u.fullName[0].toUpperCase()}</div><div><div className="font-medium">{u.fullName}{u.id === me.id && <span className="ml-2 text-xs text-on-surface-muted">{t('usr.you')}</span>}</div><div className="font-mono text-xs text-on-surface-muted">{u.username}</div></div></div></td>
              <td><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${u.role === 'ADMIN' ? 'bg-primary-container text-primary' : 'bg-accent-container text-accent-text'}`}>{roleLabel(u.role)}</span></td>
              <td>{u.org}</td>
              <td><Switch checked={u.active} disabled={u.id === me.id} label={`${t('usr.thActive')}: ${u.username}`} onChange={(v) => patch(u, { active: v }, v ? t('usr.enabledToast') : t('usr.lockedToast'))} /></td>
              <td className="text-on-surface-muted">{u.lastLoginAt ? ago(u.lastLoginAt) : t('common.never')}</td>
              <td><div className="flex gap-2"><Button size="sm" icon="key" onClick={() => setReset(u)}>{t('usr.resetPwBtn')}</Button>
                <Button size="sm" disabled={u.id === me.id} onClick={() => patch(u, { role: u.role === 'ADMIN' ? 'AUDITOR' : 'ADMIN' }, t('usr.roleChanged'))}>{u.role === 'ADMIN' ? t('usr.makeAuditor') : t('usr.makeAdmin')}</Button></div></td>
            </tr>))}
            <tr className="bg-surface-subtle"><td><div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full bg-state-unchanged-bg flex items-center justify-center"><Icon name="smart_toy" className="text-on-surface-muted" /></div><div><div className="font-medium">Daemon Scanner</div><div className="font-mono text-xs text-on-surface-muted">scanner</div></div></div></td>
              <td><span className="rounded-full px-2.5 py-1 text-xs font-medium bg-state-unchanged-bg text-on-surface-muted">{t('usr.serviceAccount')}</span></td><td>{orgLabel('ADMIN')}</td><td colSpan={3} className="text-on-surface-muted">{t('usr.scannerDesc')}</td></tr></tbody></table>
      </Card>
      <Card title={t('usr.matrixTitle')} action={<Button size="sm" variant="ghost" icon={matrix ? 'expand_less' : 'expand_more'} onClick={() => setMatrix(!matrix)}>{matrix ? t('common.hide') : t('common.show')}</Button>} pad={false}>
        {matrix && <><table className="grid-table"><thead><tr><th>{t('usr.capability')}</th><th>{roleLabel('ADMIN')}</th><th>{roleLabel('AUDITOR')}</th><th>Daemon Scanner</th></tr></thead>
          <tbody>{MATRIX.map(([cKey, a, u]) => <tr key={cKey}><td>{t(cKey)}</td>{[a, u, false].map((v, i) => <td key={i}>{v ? <Icon name="check_circle" fill className="text-status-approved" /> : <Icon name="remove" className="text-border-strong" />}</td>)}</tr>)}
            <tr><td>{t('usr.capScan')}</td><td><Icon name="remove" className="text-border-strong" /></td><td><Icon name="remove" className="text-border-strong" /></td><td><Icon name="check_circle" fill className="text-status-approved" /></td></tr></tbody></table>
          <div className="p-4"><Alert tone="info">{t('usr.matrixNote')}</Alert></div></>}
      </Card>
      {add && <AddUser onClose={() => setAdd(false)} onDone={() => { setAdd(false); toast.success(t('usr.createdToast')); reload(); }} />}
      {reset && <ResetPassword user={reset} onClose={() => setReset(null)} onDone={() => { setReset(null); toast.success(t('usr.pwUpdated')); }} />}
    </>
  );
}
