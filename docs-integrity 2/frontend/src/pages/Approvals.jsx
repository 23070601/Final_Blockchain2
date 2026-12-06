import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { Alert, Button, Card, Confirm, CopyValue, EmptyState, ErrorBox, Field, Icon, KV, Mono, PageHeader, Pagination, Spinner, Tag, Textarea } from '../ui';
import { ago, fmtBytes, fmtDate } from '../format';
import { href } from '../router';

function FileList({ dirId, version }) {
  const [offset, setOffset] = useState(0);
  const { data, loading } = useData(() => api.get(`/directories/${dirId}/baselines/${version}`, { page: offset / 25, pageSize: 25 }), [dirId, version, offset]);
  if (loading && !data) return <Spinner label="Loading files…" />;
  if (!data) return null;
  return (<><table className="grid-table"><thead><tr><th>Path</th><th>Size</th></tr></thead><tbody>{data.entries.map((e) => <tr key={e.path}><td><Mono>{e.path}</Mono></td><td>{fmtBytes(e.size)}</td></tr>)}</tbody></table><Pagination total={data.total} limit={25} offset={offset} onChange={setOffset} /></>);
}

export default function Approvals() {
  const { can } = useAuth();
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
      toast[kind === 'approve' ? 'success' : 'info'](kind === 'approve' ? 'Baseline approved' : 'Baseline rejected', `${cur.dirId} v${cur.version} was recorded on the ledger.`);
      setNote(''); setConfirm(null); reload();
    } catch (e) { setErr(e); setConfirm(null); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Baseline approvals" subtitle="Two-person rule: a baseline only becomes the reference after an auditor from another organization approves it." actions={<a className="text-primary text-sm font-medium" href={href('/directories')}>Baseline history is under each directory →</a>} />
      {result && (
        <div className="mb-6"><Alert tone={result.kind === 'approve' ? 'ok' : 'info'} title={`${result.dirId} v${result.version} ${result.kind === 'approve' ? 'approved' : 'rejected'}`}>
          <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1"><span>Transaction <CopyValue value={result.r.txId} short={12} label="transaction id" /></span><span>Block #{result.r.blockNumber}</span><a className="underline" href={href('/ledger')}>Open in ledger explorer</a></div></Alert></div>
      )}
      {items.length === 0 ? <Card><EmptyState icon="task_alt" title="No baselines awaiting approval">When an administrator proposes a baseline it appears here instantly.</EmptyState></Card> : (
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-4 space-y-3">
            <div className="text-xs font-semibold text-on-surface-muted uppercase tracking-wide">Approval queue ({items.length})</div>
            {items.map((b) => { const k = `${b.dirId}~${b.version}`; const on = cur && k === `${cur.dirId}~${cur.version}`; return (
              <button key={k} onClick={() => { setSel(k); setFiles(false); setErr(null); setNote(''); }} className={`w-full text-left rounded-lg border p-4 bg-surface transition-colors ${on ? 'border-primary ring-2 ring-primary/15' : 'border-border hover:border-border-strong'}`}>
                <div className="flex items-center justify-between"><span className="font-semibold">{b.dirName || b.dirId} <span className="text-on-surface-muted font-normal">v{b.version}</span></span><Tag kind="PROPOSED" small /></div>
                <div className="text-xs text-on-surface-muted mt-2">Proposed by {b.proposedBy.enrollmentId} · {ago(b.proposedAt)} · {b.fileCount} files</div></button>); })}
          </div>
          <div className="col-span-8 space-y-5">
            <Alert tone="info" icon="lock" title="Two-person rule enforced by the chaincode">The approver must belong to a different organization than the proposer ({cur.proposedBy.mspId}). The ledger rejects any other identity, even if this application were compromised.</Alert>
            <Card title={`${cur.dirName || cur.dirId} · baseline v${cur.version}`} subtitle={cur.dirId}>
              <dl className="grid grid-cols-3 gap-5">
                <KV label="Proposed by">{cur.proposedBy.enrollmentId} <span className="text-on-surface-muted">({cur.proposedBy.mspId === 'Org1MSP' ? 'Security Org' : 'Audit Org'})</span></KV>
                <KV label="Proposed at">{fmtDate(cur.proposedAt)}</KV>
                <KV label="Files / size">{cur.fileCount} files · {fmtBytes(cur.totalBytes)}</KV>
                <KV label="FTH (file-tree hash)" className="col-span-3"><CopyValue value={cur.ftHash} label="FTH" /></KV>
                <KV label="MTH (modified-time hash)" className="col-span-3"><CopyValue value={cur.mtHash} label="MTH" /></KV>
              </dl>
              <div className="mt-5 rounded-md bg-surface-subtle border border-border p-4">
                <div className="text-sm font-semibold mb-2">{cur.compare ? `Compared with current baseline v${cur.compare.againstVersion}` : 'First baseline for this directory'}</div>
                {cur.compare ? <div className="flex gap-6 text-sm"><span className="text-state-added-text"><b>{cur.compare.added}</b> added</span><span className="text-state-deleted-text"><b>{cur.compare.deleted}</b> removed</span><span className="text-state-modified-text"><b>{cur.compare.modified}</b> modified</span><span className="text-state-timestomped-text"><b>{cur.compare.timestomped}</b> time-only changes</span><span className="text-on-surface-muted"><b>{cur.compare.unchanged}</b> unchanged</span></div> : <div className="text-sm text-on-surface-muted">There is nothing to compare against. Review the file list below against your source of truth.</div>}
                <button className="mt-3 text-primary text-sm font-medium inline-flex items-center gap-1" onClick={() => setFiles(!files)}><Icon name={files ? 'expand_less' : 'expand_more'} />{files ? 'Hide' : 'Show'} file list</button>
              </div>
              {files && <div className="mt-3 border border-border rounded-md overflow-hidden"><FileList dirId={cur.dirId} version={cur.version} /></div>}
            </Card>
            <Card title="Your decision">
              {err && <div className="mb-4"><ErrorBox error={err} /></div>}
              <Field label="Decision note" hint="Optional when approving, required when rejecting."><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked the file list against the paper originals" disabled={!canDecide} /></Field>
              <div className="flex items-center gap-3 mt-4">
                <Button variant="success" icon="verified" disabled={!canDecide} title={canDecide ? '' : 'Only an Auditor from the Audit Org can approve'} onClick={() => setConfirm('approve')}>Approve</Button>
                <Button variant="dangerOutline" icon="cancel" disabled={!canDecide || !note.trim()} title={!canDecide ? 'Only an Auditor from the Audit Org can reject' : !note.trim() ? 'A note is required to reject' : ''} onClick={() => setConfirm('reject')}>Reject</Button>
                {!canDecide && <span className="text-sm text-on-surface-muted inline-flex items-center gap-1"><Icon name="lock" className="!text-[16px]" />Only an Auditor from the Audit Org can decide.</span>}
              </div>
            </Card>
          </div>
        </div>
      )}
      {confirm && <Confirm title={confirm === 'approve' ? 'Approve this baseline?' : 'Reject this baseline?'} confirmLabel={confirm === 'approve' ? 'Approve and write to ledger' : 'Reject'} variant={confirm === 'approve' ? 'success' : 'danger'} busy={busy} onConfirm={() => decide(confirm)} onClose={() => setConfirm(null)}>
        {confirm === 'approve' ? 'This permanently records your approval on the ledger. From now on scans of this directory are compared with this baseline.' : 'The rejection and your note are permanently recorded on the ledger. The administrator must propose a new baseline.'}</Confirm>}
    </>
  );
}
