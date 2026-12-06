import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { Alert, Button, Card, Confirm, CopyValue, EmptyState, ErrorBox, KV, Mono, PageHeader, Pagination, Spinner, Steps, Tabs, Tag } from '../ui';
import { fmtBytes, fmtDate, ago, shortHash } from '../format';
import { href } from '../router';
import { runJob } from '../jobs';

function Files({ dirId, version }) {
  const [offset, setOffset] = useState(0);
  const size = 50;
  const { data, error, loading } = useData(() => api.get(`/directories/${dirId}/baselines/${version}`, { page: offset / size, pageSize: size }), [dirId, version, offset]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return (
    <>
      <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>Path</th><th>SHA-256</th><th>Size</th><th>Modified</th></tr></thead>
        <tbody>{data.entries.map((e) => <tr key={e.path}><td><Mono>{e.path}</Mono></td><td><Mono className="text-on-surface-muted" title={e.sha256}>{shortHash(e.sha256, 12, 8)}</Mono></td><td>{fmtBytes(e.size)}</td><td className="text-on-surface-muted">{fmtDate(new Date(e.mtimeMs).toISOString())}</td></tr>)}</tbody></table></div>
      <Pagination total={data.total} limit={size} offset={offset} onChange={setOffset} />
    </>
  );
}

export default function DirectoryBaselines({ params }) {
  const { dirId } = params;
  const { can } = useAuth();
  const toast = useToast();
  const { data: dir, error: e1, loading: l1, reload: r1 } = useData(() => api.get(`/directories/${dirId}`), [dirId], ['baseline.approved', 'baseline.rejected', 'baseline.proposed', 'directory.updated']);
  const { data: bl, error: e2, reload: r2 } = useData(() => api.get(`/directories/${dirId}/baselines`), [dirId], ['baseline.approved', 'baseline.rejected', 'baseline.proposed', 'resync.completed']);
  const [tab, setTab] = useState('versions');
  const [confirm, setConfirm] = useState(false);
  const [job, setJob] = useState(null);
  const [fileVersion, setFileVersion] = useState(null);

  if (l1 && !dir) return <Spinner />;
  if (e1 || e2) return <ErrorBox error={e1 || e2} />;
  const items = bl?.items || [];
  const active = items.find((b) => b.status === 'APPROVED');
  const open = items.find((b) => b.status === 'PROPOSED' || b.status === 'DRAFT');

  async function propose() {
    setConfirm(false);
    setJob({ step: 'Starting…' });
    await runJob(() => api.post(`/directories/${dirId}/baselines`, {}), toast, { title: 'Baseline proposal', onStep: (j) => setJob({ step: j.step, status: j.status }) });
    setJob(null); r1(); r2();
  }
  const stepIndex = !job ? -1 : /Syncing/.test(job.step) ? 2 : /writing/i.test(job.step) ? 1 : 0;

  return (
    <>
      <PageHeader title={`Baselines of ${dir.dirId}`} subtitle={dir.name}
        actions={<><a href={href('/directories')} className="text-primary text-sm font-medium px-2">← Directories</a>{can('ADMIN') && <Button variant="primary" icon="add_task" disabled={!!open || !!job} title={open ? 'Wait for the pending baseline to be decided' : ''} onClick={() => setConfirm(true)}>Propose new baseline</Button>}</>} />
      <Card className="mb-6">
        <dl className="grid grid-cols-5 gap-6">
          <KV label="Name">{dir.name}</KV>
          <KV label="Server path"><Mono>{dir.path}</Mono></KV>
          <KV label="Active baseline">{active ? <span className="font-semibold">v{active.version}</span> : <Tag kind="NO_BASELINE" small />}</KV>
          <KV label="Files">{active ? active.fileCount : '—'}</KV>
          <KV label="Total size">{active ? fmtBytes(active.totalBytes) : '—'}</KV>
          <KV label="FTH (file-tree hash)" className="col-span-5">{active ? <CopyValue value={active.ftHash} label="FTH" /> : '—'}</KV>
        </dl>
      </Card>
      {job && (
        <Card className="mb-6" title="Capturing baseline" subtitle="Hashing every file and writing the result to the ledger in chunks">
          <Steps current={stepIndex} steps={[{ label: 'Scan the directory' }, { label: 'Write chunks to the ledger' }, { label: 'Wait for auditor approval', sub: 'Next step' }]} />
          <p className="text-sm text-on-surface-muted mt-5 flex items-center gap-2"><span className="icon spin">progress_activity</span>{job.step}</p>
        </Card>
      )}
      {open && !job && <div className="mb-6"><Alert tone="warn" title={`Baseline v${open.version} is waiting for an auditor`}>Proposed by {open.proposedBy.enrollmentId} · {ago(open.proposedAt)}. <a className="underline font-medium" href={href('/baselines')}>Open the approval queue</a></Alert></div>}
      <Card pad={false}>
        <div className="px-5 pt-2"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'versions', label: 'Versions', count: items.length }, { value: 'files', label: 'Files' }]} /></div>
        {tab === 'versions' ? (items.length === 0 ? <EmptyState icon="fact_check" title="No baseline yet">Propose a baseline to fingerprint the directory. An auditor from the Audit Org must approve it.</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>Version</th><th>Status</th><th>Files</th><th>FTH</th><th>Proposed by</th><th>Decided by</th><th>Note</th><th /></tr></thead>
            <tbody>{items.map((b) => (
              <tr key={b.version}>
                <td className="font-semibold">v{b.version}</td><td><Tag kind={b.status} small /></td><td>{b.fileCount}</td>
                <td><CopyValue value={b.ftHash} short={10} label="FTH" /></td>
                <td><div>{b.proposedBy.enrollmentId}</div><div className="text-xs text-on-surface-muted">{fmtDate(b.proposedAt)}</div></td>
                <td>{b.decidedBy ? <><div>{b.decidedBy.enrollmentId}</div><div className="text-xs text-on-surface-muted">{fmtDate(b.decidedAt)}</div></> : <span className="text-on-surface-muted">—</span>}</td>
                <td className="max-w-[220px] text-on-surface-muted">{b.decisionNote || '—'}</td>
                <td><Button size="sm" onClick={() => { setFileVersion(b.version); setTab('files'); }}>View files</Button></td>
              </tr>))}</tbody></table></div>
        )) : (items.length === 0 ? <EmptyState icon="description" title="No files to show" /> : (
          <><div className="px-5 py-3 flex items-center gap-3 border-b border-border text-sm">Baseline version
            <select aria-label="Baseline version" className="border border-border-strong rounded-md px-2 py-1" value={fileVersion || items[0].version} onChange={(e) => setFileVersion(Number(e.target.value))}>{items.map((b) => <option key={b.version} value={b.version}>v{b.version} ({b.status})</option>)}</select></div>
            <Files dirId={dirId} version={fileVersion || items[0].version} /></>
        ))}
      </Card>
      {confirm && <Confirm title="Propose a new baseline?" confirmLabel="Capture and propose" variant="primary" onConfirm={propose} onClose={() => setConfirm(false)}>
        The system will scan <Mono>{dir.path}</Mono>, write the file fingerprints to the ledger and wait for an auditor to approve them. Until then, scans keep using the current baseline.</Confirm>}
    </>
  );
}
