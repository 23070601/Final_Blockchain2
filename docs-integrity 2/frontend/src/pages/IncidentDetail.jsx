import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { Alert, Button, Card, CopyValue, ErrorBox, Field, Icon, KV, Mono, PageHeader, Spinner, Steps, Tag, Textarea } from '../ui';
import { ago, fmtDate, fmtTime } from '../format';
import { href } from '../router';

const ORDER = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED'];

export default function IncidentDetail({ params }) {
  const { incidentId } = params;
  const { user } = useAuth();
  const toast = useToast();
  const { data: i, error, loading, reload } = useData(() => api.get(`/incidents/${incidentId}`), [incidentId], ['incident.updated', 'incident.opened']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (loading && !i) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const idx = ORDER.indexOf(i.status);
  const who = (a) => (a ? `${a.enrollmentId} · ${a.mspId === 'Org1MSP' ? 'Security Org' : 'Audit Org'}` : null);
  const sub = (a, t) => (a ? <>{a.enrollmentId}<br />{fmtDate(t)}</> : undefined);

  async function act(path, label) {
    setBusy(true); setErr(null);
    try { await api.post(`/incidents/${incidentId}/${path}`, { note }); toast.success(label, 'Recorded on the ledger.'); setNote(''); reload(); } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  const isAdmin = user.role === 'ADMIN', isAud = user.role === 'AUDITOR';

  let action;
  if (i.status === 'OPEN') action = isAdmin ? <Button variant="primary" icon="visibility" loading={busy} onClick={() => act('acknowledge', 'Incident acknowledged')}>Acknowledge incident</Button> : <p className="text-sm text-on-surface-muted">Waiting for a Security Administrator to acknowledge this incident.</p>;
  else if (i.status === 'ACKNOWLEDGED') action = isAdmin ? <><Field label="Resolution notes" required hint="Describe what was found and what you did (restore from backup, rotate credentials, ...)."><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button className="mt-4" variant="primary" icon="build_circle" loading={busy} disabled={!note.trim()} onClick={() => act('resolve', 'Incident resolved')}>Mark as resolved</Button></> : <p className="text-sm text-on-surface-muted">The administrator is investigating.</p>;
  else if (i.status === 'RESOLVED') action = isAud ? <><Field label="Audit comment" hint="Optional."><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button className="mt-4" variant="success" icon="task_alt" loading={busy} onClick={() => act('close', 'Incident closed')}>Close incident</Button></> : <p className="text-sm text-on-surface-muted">Waiting for an Auditor to verify the resolution and close the incident. The administrator who resolved it cannot close it.</p>;
  else action = <Alert tone="ok" title="This incident is closed">{i.closeNote || 'No audit comment.'}</Alert>;

  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">Incident <Tag kind={i.severity} /> <Tag kind={i.status} /></span>} subtitle={<Mono>{i.incidentId}</Mono>} actions={<a href={href('/incidents')} className="text-primary text-sm font-medium">← All incidents</a>} />
      <Card className="mb-5"><Steps current={i.status === 'CLOSED' ? 4 : idx} steps={[{ label: 'Open', sub: <>Detected<br />{fmtDate(i.openedAt)}</> }, { label: 'Acknowledged', sub: sub(i.ackBy, i.ackAt) }, { label: 'Resolved', sub: sub(i.resolvedBy, i.resolvedAt) }, { label: 'Closed', sub: sub(i.closedBy, i.closedAt) }]} /></Card>
      <div className="grid grid-cols-12 gap-5 mb-5">
        <Card className="col-span-7" title={`Related findings (${i.findingCount})`} subtitle={`Directory ${i.dirName || i.dirId}`} action={<a className="text-primary text-sm font-medium" href={href(`/scans/${i.scanId}`)}>Open diff viewer</a>} pad={false}>
          <table className="grid-table"><thead><tr><th>State</th><th>Severity</th><th>Path</th></tr></thead><tbody>{i.findings.map((f) => <tr key={f.path}><td><Tag kind={f.type} small /></td><td><Tag kind={f.severity} small /></td><td><Mono>{f.path}</Mono>{f.mtimeForged && <div className="text-xs text-state-deleted-text mt-1 inline-flex items-center gap-1"><Icon name="schedule" className="!text-[14px]" />modified time forged</div>}</td></tr>)}</tbody></table>
        </Card>
        <Card className="col-span-5" title="Action">
          {err && <div className="mb-4"><ErrorBox error={err} /></div>}
          {action}
          {i.resolutionNote && i.status !== 'CLOSED' && <div className="mt-5 pt-4 border-t border-border"><KV label={`Resolution notes (${who(i.resolvedBy)})`}>{i.resolutionNote}</KV></div>}
        </Card>
      </div>
      <Card title="Ledger trail" subtitle="Every step is a transaction endorsed by both organizations">
        <ol className="relative border-l-2 border-border ml-2 space-y-5">{i.timeline.map((t, k) => (
          <li key={k} className="pl-5 relative"><span className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-accent border-2 border-surface" />
            <div className="text-sm font-medium">{t.event}{t.status ? ` → ${t.status}` : ''}</div>
            <div className="text-xs text-on-surface-muted">{fmtDate(t.at)} {fmtTime(t.at)} · {t.actor?.enrollmentId}{t.appUser ? ` (via ${t.appUser})` : ''} · block #{t.blockNumber}</div>
            <CopyValue value={t.txId} short={14} label="transaction id" /></li>))}</ol>
      </Card>
    </>
  );
}
