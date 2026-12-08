import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Alert, Button, Card, Confirm, CopyValue, EmptyState, ErrorBox, Field, Icon, KV, Mono, PageHeader, Pagination, Spinner, Tag, Textarea } from '../ui';
import { fmtBytes } from '../format';
import { href } from '../router';

function FileList({ dirId, version }) {
  const { t } = useI18n();
  const [offset, setOffset] = useState(0);
  const { data, loading } = useData(() => api.get(`/directories/${dirId}/baselines/${version}`, { page: offset / 25, pageSize: 25 }), [dirId, version, offset]);
  if (loading && !data) return <Spinner label={t('app.loadingFiles')} />;
  if (!data) return null;
  return (<><table className="grid-table"><thead><tr><th>{t('dir.thPath')}</th><th>{t('bl.thSize')}</th></tr></thead><tbody>{data.entries.map((e) => <tr key={e.path}><td><Mono>{e.path}</Mono></td><td>{fmtBytes(e.size)}</td></tr>)}</tbody></table><Pagination total={data.total} limit={25} offset={offset} onChange={setOffset} /></>);
}

export default function Approvals() {
  const { can } = useAuth();
  const { t, ago, fmtDate, orgLabel } = useI18n();
  const toast = useToast();
  const canDecide = can('AUDITOR');
  const { data, error, loading, reload } = useData(() => api.get('/baselines/pending'), [], ['baseline.proposed', 'baseline.approved', 'baseline.rejected', 'resync.completed']);
  const [sel, setSel] = useState(null);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const items = data.items;
  const cur = items.find((b) => `${b.dirId}~${b.version}` === sel) || items[0];

  async function decide(kind) {
    setBusy(true); setErr(null);
    try {
      const r = await api.post(`/directories/${cur.dirId}/baselines/${cur.version}/${kind}`, { note });
      setResult({ kind, r, dirId: cur.dirId, version: cur.version });
      toast[kind === 'approve' ? 'success' : 'info'](kind === 'approve' ? t('app.approvedToast') : t('app.rejectedToast'), t('app.toastMsg', { dirId: cur.dirId, version: cur.version }));
      setNote(''); setConfirm(null); reload();
    } catch (e) { setErr(e); setConfirm(null); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title={t('app.title')} subtitle={t('app.subtitle')} actions={<a className="text-primary text-sm font-medium" href={href('/directories')}>{t('app.historyLink')}</a>} />
      {result && (
        <div className="mb-6"><Alert tone={result.kind === 'approve' ? 'ok' : 'info'} title={result.kind === 'approve' ? t('app.approvedAlert', { dirId: result.dirId, version: result.version }) : t('app.rejectedAlert', { dirId: result.dirId, version: result.version })}>
          <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1"><span>{t('app.tx')} <CopyValue value={result.r.txId} short={12} label={t('app.tx')} /></span><span>{t('dash.blockN', { n: result.r.blockNumber })}</span><a className="underline" href={href('/ledger')}>{t('app.openLedger')}</a></div></Alert></div>
      )}
      {items.length === 0 ? <Card><EmptyState icon="task_alt" title={t('app.emptyTitle')}>{t('app.emptyDesc')}</EmptyState></Card> : (
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-4 space-y-3">
            <div className="text-xs font-semibold text-on-surface-muted uppercase tracking-wide">{t('app.queue', { n: items.length })}</div>
            {items.map((b) => { const k = `${b.dirId}~${b.version}`; const on = cur && k === `${cur.dirId}~${cur.version}`; return (
              <button key={k} onClick={() => { setSel(k); setFiles(false); setErr(null); setNote(''); }} className={`w-full text-left rounded-lg border p-4 bg-surface transition-colors ${on ? 'border-primary ring-2 ring-primary/15' : 'border-border hover:border-border-strong'}`}>
                <div className="flex items-center justify-between"><span className="font-semibold">{b.dirName || b.dirId} <span className="text-on-surface-muted font-normal">v{b.version}</span></span><Tag kind="PROPOSED" small /></div>
                <div className="text-xs text-on-surface-muted mt-2">{t('app.queueMeta', { user: b.proposedBy.enrollmentId, ago: ago(b.proposedAt), count: b.fileCount })}</div></button>); })}
          </div>
          <div className="col-span-8 space-y-5">
            <Alert tone="info" icon="lock" title={t('app.ruleTitle')}>{t('app.ruleDesc', { msp: cur.proposedBy.mspId })}</Alert>
            <Card title={t('app.cardTitle', { name: cur.dirName || cur.dirId, version: cur.version })} subtitle={cur.dirId}>
              <dl className="grid grid-cols-3 gap-5">
                <KV label={t('bl.thProposedBy')}>{cur.proposedBy.enrollmentId} <span className="text-on-surface-muted">({orgLabel(cur.proposedBy.mspId)})</span></KV>
                <KV label={t('app.proposedAt')}>{fmtDate(cur.proposedAt)}</KV>
                <KV label={t('app.filesSize')}>{t('app.filesN', { n: cur.fileCount })} · {fmtBytes(cur.totalBytes)}</KV>
                <KV label={t('bl.fthLabel')} className="col-span-3"><CopyValue value={cur.ftHash} label="FTH" /></KV>
                <KV label={t('app.mthLabel')} className="col-span-3"><CopyValue value={cur.mtHash} label="MTH" /></KV>
              </dl>
              <div className="mt-5 rounded-md bg-surface-subtle border border-border p-4">
                <div className="text-sm font-semibold mb-2">{cur.compare ? t('app.comparedWith', { version: cur.compare.againstVersion }) : t('app.firstBaseline')}</div>
                {cur.compare ? <div className="flex gap-6 text-sm"><span className="text-state-added-text"><b>{cur.compare.added}</b> {t('app.diffAdded')}</span><span className="text-state-deleted-text"><b>{cur.compare.deleted}</b> {t('app.diffRemoved')}</span><span className="text-state-modified-text"><b>{cur.compare.modified}</b> {t('app.diffModified')}</span><span className="text-state-timestomped-text"><b>{cur.compare.timestomped}</b> {t('app.diffTimeOnly')}</span><span className="text-on-surface-muted"><b>{cur.compare.unchanged}</b> {t('app.diffUnchanged')}</span></div> : <div className="text-sm text-on-surface-muted">{t('app.firstBaselineDesc')}</div>}
                <button className="mt-3 text-primary text-sm font-medium inline-flex items-center gap-1" onClick={() => setFiles(!files)}><Icon name={files ? 'expand_less' : 'expand_more'} />{files ? t('app.hideFiles') : t('app.showFiles')}</button>
              </div>
              {files && <div className="mt-3 border border-border rounded-md overflow-hidden"><FileList dirId={cur.dirId} version={cur.version} /></div>}
            </Card>
            <Card title={t('app.decision')}>
              {err && <div className="mb-4"><ErrorBox error={err} /></div>}
              <Field label={t('app.decisionNote')} hint={t('app.decisionHint')}><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('app.decisionPlaceholder')} disabled={!canDecide} /></Field>
              <div className="flex items-center gap-3 mt-4">
                <Button variant="success" icon="verified" disabled={!canDecide} title={canDecide ? '' : t('app.onlyAuditor')} onClick={() => setConfirm('approve')}>{t('app.approve')}</Button>
                <Button variant="dangerOutline" icon="cancel" disabled={!canDecide || !note.trim()} title={!canDecide ? t('app.onlyAuditor') : !note.trim() ? t('app.needNote') : ''} onClick={() => setConfirm('reject')}>{t('app.reject')}</Button>
                {!canDecide && <span className="text-sm text-on-surface-muted inline-flex items-center gap-1"><Icon name="lock" className="!text-[16px]" />{t('app.onlyAuditor')}</span>}
              </div>
            </Card>
          </div>
        </div>
      )}
      {confirm && <Confirm title={confirm === 'approve' ? t('app.confirmApproveTitle') : t('app.confirmRejectTitle')} confirmLabel={confirm === 'approve' ? t('app.confirmApproveBtn') : t('app.reject')} variant={confirm === 'approve' ? 'success' : 'danger'} busy={busy} onConfirm={() => decide(confirm)} onClose={() => setConfirm(null)}>
        {confirm === 'approve' ? t('app.confirmApproveDesc') : t('app.confirmRejectDesc')}</Confirm>}
    </>
  );
}
