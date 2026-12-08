import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Alert, Button, Card, Confirm, CopyValue, EmptyState, ErrorBox, KV, Mono, PageHeader, Pagination, Spinner, Steps, Tabs, Tag } from '../ui';
import { fmtBytes, shortHash } from '../format';
import { href } from '../router';
import { runJob } from '../jobs';

function Files({ dirId, version }) {
  const { t, fmtDate } = useI18n();
  const [offset, setOffset] = useState(0);
  const size = 50;
  const { data, error, loading } = useData(() => api.get(`/directories/${dirId}/baselines/${version}`, { page: offset / size, pageSize: size }), [dirId, version, offset]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  return (
    <>
      <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>{t('dir.thPath')}</th><th>{t('bl.thSha')}</th><th>{t('bl.thSize')}</th><th>{t('bl.thModified')}</th></tr></thead>
        <tbody>{data.entries.map((e) => <tr key={e.path}><td><Mono>{e.path}</Mono></td><td><Mono className="text-on-surface-muted" title={e.sha256}>{shortHash(e.sha256, 12, 8)}</Mono></td><td>{fmtBytes(e.size)}</td><td className="text-on-surface-muted">{fmtDate(new Date(e.mtimeMs).toISOString())}</td></tr>)}</tbody></table></div>
      <Pagination total={data.total} limit={size} offset={offset} onChange={setOffset} />
    </>
  );
}

export default function DirectoryBaselines({ params }) {
  const { dirId } = params;
  const { can } = useAuth();
  const { t, fmtDate, ago, tagLabel } = useI18n();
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
    setJob({ step: t('bl.starting') });
    await runJob(() => api.post(`/directories/${dirId}/baselines`, {}), toast, { title: t('bl.jobTitle'), onStep: (j) => setJob({ step: j.step, status: j.status }), t });
    setJob(null); r1(); r2();
  }
  const stepIndex = !job ? -1 : /Syncing/.test(job.step) ? 2 : /writing/i.test(job.step) ? 1 : 0;

  return (
    <>
      <PageHeader title={t('bl.title', { id: dir.dirId })} subtitle={dir.name}
        actions={<><a href={href('/directories')} className="text-primary text-sm font-medium px-2">{t('bl.backDirs')}</a>{can('ADMIN') && <Button variant="primary" icon="add_task" disabled={!!open || !!job} title={open ? t('bl.waitPending') : ''} onClick={() => setConfirm(true)}>{t('bl.proposeBtn')}</Button>}</>} />
      <Card className="mb-6">
        <dl className="grid grid-cols-5 gap-6">
          <KV label={t('dir.thName')}>{dir.name}</KV>
          <KV label={t('dir.path')}><Mono>{dir.path}</Mono></KV>
          <KV label={t('bl.activeBaseline')}>{active ? <span className="font-semibold">v{active.version}</span> : <Tag kind="NO_BASELINE" small />}</KV>
          <KV label={t('bl.files')}>{active ? active.fileCount : '—'}</KV>
          <KV label={t('bl.totalSize')}>{active ? fmtBytes(active.totalBytes) : '—'}</KV>
          <KV label={t('bl.fthLabel')} className="col-span-5">{active ? <CopyValue value={active.ftHash} label="FTH" /> : '—'}</KV>
        </dl>
      </Card>
      {job && (
        <Card className="mb-6" title={t('bl.capturing')} subtitle={t('bl.capturingSub')}>
          <Steps current={stepIndex} steps={[{ label: t('bl.step1') }, { label: t('bl.step2') }, { label: t('bl.step3'), sub: t('bl.nextStep') }]} />
          <p className="text-sm text-on-surface-muted mt-5 flex items-center gap-2"><span className="icon spin">progress_activity</span>{job.step}</p>
        </Card>
      )}
      {open && !job && <div className="mb-6"><Alert tone="warn" title={t('bl.waitingTitle', { version: open.version })}>{t('bl.proposedByAgo', { user: open.proposedBy.enrollmentId, ago: ago(open.proposedAt) })} <a className="underline font-medium" href={href('/baselines')}>{t('bl.openQueue')}</a></Alert></div>}
      <Card pad={false}>
        <div className="px-5 pt-2"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'versions', label: t('bl.tabVersions'), count: items.length }, { value: 'files', label: t('bl.tabFiles') }]} /></div>
        {tab === 'versions' ? (items.length === 0 ? <EmptyState icon="fact_check" title={t('bl.emptyTitle')}>{t('bl.emptyDesc')}</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>{t('bl.thVersion')}</th><th>{t('dash.thStatus')}</th><th>{t('bl.files')}</th><th>FTH</th><th>{t('bl.thProposedBy')}</th><th>{t('bl.thDecidedBy')}</th><th>{t('bl.thNote')}</th><th /></tr></thead>
            <tbody>{items.map((b) => (
              <tr key={b.version}>
                <td className="font-semibold">v{b.version}</td><td><Tag kind={b.status} small /></td><td>{b.fileCount}</td>
                <td><CopyValue value={b.ftHash} short={10} label="FTH" /></td>
                <td><div>{b.proposedBy.enrollmentId}</div><div className="text-xs text-on-surface-muted">{fmtDate(b.proposedAt)}</div></td>
                <td>{b.decidedBy ? <><div>{b.decidedBy.enrollmentId}</div><div className="text-xs text-on-surface-muted">{fmtDate(b.decidedAt)}</div></> : <span className="text-on-surface-muted">—</span>}</td>
                <td className="max-w-[220px] text-on-surface-muted">{b.decisionNote || '—'}</td>
                <td><Button size="sm" onClick={() => { setFileVersion(b.version); setTab('files'); }}>{t('bl.viewFiles')}</Button></td>
              </tr>))}</tbody></table></div>
        )) : (items.length === 0 ? <EmptyState icon="description" title={t('bl.noFiles')} /> : (
          <><div className="px-5 py-3 flex items-center gap-3 border-b border-border text-sm">{t('bl.versionSelect')}
            <select aria-label={t('bl.versionSelect')} className="border border-border-strong rounded-md px-2 py-1" value={fileVersion || items[0].version} onChange={(e) => setFileVersion(Number(e.target.value))}>{items.map((b) => <option key={b.version} value={b.version}>v{b.version} ({tagLabel(b.status)})</option>)}</select></div>
            <Files dirId={dirId} version={fileVersion || items[0].version} /></>
        ))}
      </Card>
      {confirm && <Confirm title={t('bl.confirmTitle')} confirmLabel={t('bl.confirmBtn')} variant="primary" onConfirm={propose} onClose={() => setConfirm(false)}>
        {t('bl.confirmDesc', { path: dir.path })}</Confirm>}
    </>
  );
}
