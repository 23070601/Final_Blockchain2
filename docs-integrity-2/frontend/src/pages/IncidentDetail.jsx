import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Alert, Button, Card, CopyValue, ErrorBox, Field, Icon, KV, Mono, PageHeader, Spinner, Steps, Tag, Textarea } from '../ui';
import { href } from '../router';

const ORDER = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED'];

export default function IncidentDetail({ params }) {
  const { incidentId } = params;
  const { user } = useAuth();
  const { t, fmtDate, fmtTime, orgLabel } = useI18n();
  const toast = useToast();
  const { data: i, error, loading, reload } = useData(() => api.get(`/incidents/${incidentId}`), [incidentId], ['incident.updated', 'incident.opened']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (loading && !i) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const idx = ORDER.indexOf(i.status);
  const who = (a) => (a ? `${a.enrollmentId} · ${orgLabel(a.mspId)}` : null);
  const sub = (a, ts) => (a ? <>{a.enrollmentId}<br />{fmtDate(ts)}</> : undefined);

  async function act(path, label) {
    setBusy(true); setErr(null);
    try { await api.post(`/incidents/${incidentId}/${path}`, { note }); toast.success(label, t('common.recordedLedger')); setNote(''); reload(); } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  const isAdmin = user.role === 'ADMIN', isAud = user.role === 'AUDITOR';

  let action;
  if (i.status === 'OPEN') action = isAdmin ? <Button variant="primary" icon="visibility" loading={busy} onClick={() => act('acknowledge', t('id.ackToast'))}>{t('id.ackBtn')}</Button> : <p className="text-sm text-on-surface-muted">{t('id.waitAck')}</p>;
  else if (i.status === 'ACKNOWLEDGED') action = isAdmin ? <><Field label={t('id.resNotes')} required hint={t('id.resHint')}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button className="mt-4" variant="primary" icon="build_circle" loading={busy} disabled={!note.trim()} onClick={() => act('resolve', t('id.resolveToast'))}>{t('id.resolveBtn')}</Button></> : <p className="text-sm text-on-surface-muted">{t('id.investigating')}</p>;
  else if (i.status === 'RESOLVED') action = isAud ? <><Field label={t('id.auditComment')} hint={t('id.optional')}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button className="mt-4" variant="success" icon="task_alt" loading={busy} onClick={() => act('close', t('id.closeToast'))}>{t('id.closeBtn')}</Button></> : <p className="text-sm text-on-surface-muted">{t('id.waitClose')}</p>;
  else action = <Alert tone="ok" title={t('id.closedTitle')}>{i.closeNote || t('id.noAuditComment')}</Alert>;

  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{t('id.title')} <Tag kind={i.severity} /> <Tag kind={i.status} /></span>} subtitle={<Mono>{i.incidentId}</Mono>} actions={<a href={href('/incidents')} className="text-primary text-sm font-medium">{t('id.backAll')}</a>} />
      <Card className="mb-5"><Steps current={i.status === 'CLOSED' ? 4 : idx} steps={[{ label: t('tag.OPEN'), sub: <>{t('id.detected')}<br />{fmtDate(i.openedAt)}</> }, { label: t('tag.ACKNOWLEDGED'), sub: sub(i.ackBy, i.ackAt) }, { label: t('tag.RESOLVED'), sub: sub(i.resolvedBy, i.resolvedAt) }, { label: t('tag.CLOSED'), sub: sub(i.closedBy, i.closedAt) }]} /></Card>
      <div className="grid grid-cols-12 gap-5 mb-5">
        <Card className="col-span-7" title={t('id.findingsTitle', { n: i.findingCount })} subtitle={t('id.dirSub', { name: i.dirName || i.dirId })} action={<a className="text-primary text-sm font-medium" href={href(`/scans/${i.scanId}`)}>{t('id.openDiff')}</a>} pad={false}>
          <table className="grid-table"><thead><tr><th>{t('id.thState')}</th><th>{t('dash.thSeverity')}</th><th>{t('dir.thPath')}</th></tr></thead><tbody>{i.findings.map((f) => <tr key={f.path}><td><Tag kind={f.type} small /></td><td><Tag kind={f.severity} small /></td><td><Mono>{f.path}</Mono>{f.mtimeForged && <div className="text-xs text-state-deleted-text mt-1 inline-flex items-center gap-1"><Icon name="schedule" className="!text-[14px]" />{t('id.forgedTag')}</div>}</td></tr>)}</tbody></table>
        </Card>
        <Card className="col-span-5" title={t('id.actionCard')}>
          {err && <div className="mb-4"><ErrorBox error={err} /></div>}
          {action}
          {i.resolutionNote && i.status !== 'CLOSED' && <div className="mt-5 pt-4 border-t border-border"><KV label={t('id.resNotesBy', { who: who(i.resolvedBy) })}>{i.resolutionNote}</KV></div>}
        </Card>
      </div>
      <Card title={t('id.trailTitle')} subtitle={t('id.trailSub')}>
        <ol className="relative border-l-2 border-border ml-2 space-y-5">{i.timeline.map((item, k) => (
          <li key={k} className="pl-5 relative"><span className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-accent border-2 border-surface" />
            <div className="text-sm font-medium">{item.event}{item.status ? ` → ${item.status}` : ''}</div>
            <div className="text-xs text-on-surface-muted">{fmtDate(item.at)} {fmtTime(item.at)} · {item.actor?.enrollmentId}{item.appUser ? t('id.viaUser', { user: item.appUser }) : ''} · {t('id.blockN', { n: item.blockNumber })}</div>
            <CopyValue value={item.txId} short={14} label={t('app.tx')} /></li>))}</ol>
      </Card>
    </>
  );
}
