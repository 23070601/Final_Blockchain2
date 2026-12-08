import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { useI18n } from '../i18n';
import { Alert, Card, CopyValue, ErrorBox, Icon, KV, Mono, PageHeader, Spinner, STATE_DOT, Tag } from '../ui';
import { fmtDuration } from '../format';
import { href } from '../router';
import { ExportMenu } from './Scans';

const RANK = { UNCHANGED: 0, TIMESTOMPED: 1, ADDED: 2, MODIFIED: 3, DELETED: 4 };

function Node({ node, depth, open, toggle, selected, select, filter }) {
  const { t, tagLabel } = useI18n();
  if (filter !== 'ALL' && node.state !== filter && !(node.kind === 'dir' && RANK[node.state] > 0 && hasState(node, filter))) return null;
  const isOpen = open[node.path || node.name + depth] ?? (node.kind === 'dir' && node.state !== 'UNCHANGED');
  const key = node.path || node.name + depth;
  const pad = { paddingLeft: 8 + depth * 18 };
  if (node.kind === 'dir') {
    return (
      <div>
        <button className="w-full flex items-center gap-2 py-1.5 pr-3 hover:bg-surface-subtle text-left" style={pad} onClick={() => toggle(key, isOpen)}>
          <Icon name={isOpen ? 'expand_more' : 'chevron_right'} className="!text-[18px] text-on-surface-muted" /><Icon name={isOpen ? 'folder_open' : 'folder'} fill className={`!text-[18px] ${node.state === 'UNCHANGED' ? 'text-on-surface-muted' : 'text-state-modified'}`} />
          <span className="flex-1 truncate font-medium">{depth === 0 ? t('sd.rootNode') : node.name}</span><span className={`w-2.5 h-2.5 rounded-full ${STATE_DOT[node.state]}`} title={tagLabel(node.state)} />
        </button>
        {isOpen && node.children.map((c) => <Node key={c.name + c.kind} node={c} depth={depth + 1} open={open} toggle={toggle} selected={selected} select={select} filter={filter} />)}
      </div>
    );
  }
  return (
    <button className={`w-full flex items-center gap-2 py-1.5 pr-3 text-left ${selected === node.path ? 'bg-primary-container' : 'hover:bg-surface-subtle'}`} style={{ paddingLeft: 8 + depth * 18 + 20 }} onClick={() => select(node)}>
      <Icon name="description" className="!text-[18px] text-on-surface-muted" />
      <span className={`flex-1 truncate ${node.state === 'DELETED' ? 'line-through text-state-deleted-text' : ''}`}>{node.name}</span>
      <Tag kind={node.state} small />
    </button>
  );
}
function hasState(node, state) { return node.kind === 'file' ? node.state === state : node.children.some((c) => hasState(c, state)); }

function Compare({ label, a, b }) {
  const diff = a !== b;
  return (<tr><td className="text-on-surface-muted w-40">{label}</td><td className={diff ? 'bg-state-deleted-bg/60' : ''}><Mono>{a ?? '—'}</Mono></td><td className={diff ? 'bg-state-deleted-bg/60' : ''}><Mono>{b ?? '—'}</Mono></td></tr>);
}

export default function ScanDetail({ params }) {
  const { scanId } = params;
  const { t, fmtDate, tagLabel } = useI18n();
  const { data: s, error, loading } = useData(() => api.get(`/scans/${scanId}`, { pageSize: 500 }), [scanId], ['incident.opened', 'scan.completed']);
  const { data: diff } = useData(() => api.get(`/scans/${scanId}/diff`), [scanId], ['incident.opened']);
  const [open, setOpen] = useState({});
  const [sel, setSel] = useState(null);
  const [filter, setFilter] = useState('ALL');
  if (loading && !s) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const isTampered = s.verdict === 'TAMPERED';
  const same = (a, b) => a === b;
  const file = sel;
  return (
    <>
      <PageHeader title={t('sd.title')} subtitle={<Mono>{s.scanId}</Mono>} actions={<><a href={href('/scans')} className="text-primary text-sm font-medium px-2">{t('sd.backScans')}</a><ExportMenu scanId={s.scanId} /></>} />
      <div className={`rounded-lg border p-5 mb-5 flex items-center gap-5 ${isTampered ? 'border-state-deleted/40 bg-state-deleted-bg' : 'border-status-approved/30 bg-status-approved-bg'}`}>
        <Icon name={isTampered ? 'gpp_bad' : 'verified_user'} fill className={`!text-[40px] ${isTampered ? 'text-state-deleted' : 'text-status-approved'}`} />
        <div className="flex-1"><div className={`text-lg font-bold ${isTampered ? 'text-state-deleted-text' : 'text-status-approved-text'}`}>{isTampered ? t('tag.TAMPERED') : t('sd.verified')}</div>
          <div className="text-sm">{isTampered ? t('sd.tamperMsg', { count: s.totalFindings, version: s.baselineVersion }) : t('sd.cleanMsg', { count: s.filesScanned, version: s.baselineVersion })}</div></div>
        {s.incident && <a href={href(`/incidents/${s.incident.incidentId}`)} className="inline-flex items-center gap-2 rounded-md bg-surface border border-border px-4 py-2 text-sm font-medium text-primary">{t('sd.openIncident')} <Tag kind={s.incident.status} small /></a>}
      </div>
      <Card className="mb-5"><dl className="grid grid-cols-5 gap-5"><KV label={t('dash.thDirectory')}>{s.directory?.name} <span className="text-on-surface-muted">({s.dirId})</span></KV><KV label={t('dir.thBaseline')}>v{s.baselineVersion}</KV><KV label={t('scan.thStarted')}>{fmtDate(s.startedAt)}</KV><KV label={t('scan.thDuration')}>{fmtDuration(s.durationMs)}</KV><KV label={t('sd.filesScanned')}>{s.filesScanned}</KV>
        <KV label={t('sd.ledgerTx')} className="col-span-5">{s.txId ? <CopyValue value={s.txId} label={t('app.tx')} /> : '—'}</KV></dl></Card>
      <Card className="mb-5" title={t('sd.rootCompare')} subtitle={t('sd.rootSub')}>
        <div className="space-y-4">{[[t('sd.fthContent'), s.baseline?.ftHash, s.ftHash], [t('sd.mthTime'), s.baseline?.mtHash, s.mtHash]].map(([label, exp, act]) => (
          <div key={label}><div className="text-xs font-semibold text-on-surface-muted mb-1.5">{label}</div>
            <div className={`rounded-md border px-3 py-2 space-y-1 ${exp === act ? 'border-status-approved/30 bg-status-approved-bg/40' : 'border-state-deleted/30 bg-state-deleted-bg/50'}`}>
              <div className="flex gap-3"><span className="w-36 shrink-0 text-xs text-on-surface-muted pt-0.5">{t('sd.baselineV', { version: s.baselineVersion })}</span><Mono className="!text-[11.5px]">{exp ?? '—'}</Mono></div>
              <div className="flex gap-3"><span className="w-36 shrink-0 text-xs text-on-surface-muted pt-0.5">{t('sd.thisScan')}</span><Mono className="!text-[11.5px]">{act}</Mono></div></div></div>))}</div>
        <div className="mt-3 flex gap-2 text-xs">{[['FTH', same(s.baseline?.ftHash, s.ftHash)], ['MTH', same(s.baseline?.mtHash, s.mtHash)]].map(([n, ok]) => <span key={n} className={`rounded-full px-2.5 py-1 font-medium ${ok ? 'bg-status-approved-bg text-status-approved-text' : 'bg-state-deleted-bg text-state-deleted-text'}`}>{n} {ok ? t('sd.matches') : t('sd.differs')}</span>)}</div>
      </Card>
      <div className="grid grid-cols-12 gap-5">
        <Card className="col-span-5" title={t('sd.treeTitle')} pad={false} action={<select aria-label={t('sd.allStates')} className="border border-border-strong rounded-md px-2 py-1 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="ALL">{t('sd.allStates')}</option>{['MODIFIED', 'TIMESTOMPED', 'ADDED', 'DELETED'].map((k) => <option key={k} value={k}>{tagLabel(k)}</option>)}</select>}>
          <div className="px-4 py-2 border-b border-border flex flex-wrap gap-3 text-xs text-on-surface-muted">{Object.keys(STATE_DOT).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><i className={`w-2.5 h-2.5 rounded-full ${STATE_DOT[k]}`} />{tagLabel(k)}</span>)}</div>
          <div className="py-1 max-h-[480px] overflow-auto text-[13px]">{!diff ? <Spinner /> : <Node node={diff.root} depth={0} open={open} toggle={(k, cur) => setOpen({ ...open, [k]: !cur })} selected={sel?.path} select={setSel} filter={filter} />}</div>
        </Card>
        <Card className="col-span-7" title={t('sd.fileDetail')}>
          {!file ? <div className="text-on-surface-muted py-10 text-center">{t('sd.selectPrompt')}</div> : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3"><Mono className="font-semibold">{file.path}</Mono><div className="flex gap-2"><Tag kind={file.state} />{file.severity && <Tag kind={file.severity} />}</div></div>
              {file.mtimeForged && <Alert tone="danger" title={t('sd.forgedTitle')}>{t('sd.forgedDesc')}</Alert>}
              {file.state === 'TIMESTOMPED' && <Alert tone="warn" title={t('sd.metaTitle')}>{t('sd.metaDesc', { dir: file.mtimeDirection === 'BACKWARD' ? t('sd.backward') : t('sd.forward') })}</Alert>}
              <table className="grid-table"><thead><tr><th /><th>{t('sd.expected')}</th><th>{t('sd.actual')}</th></tr></thead><tbody>
                <Compare label="SHA-256" a={file.expected?.sha256} b={file.actual?.sha256} />
                <Compare label={t('sd.modifiedTime')} a={file.expected ? fmtDate(new Date(file.expected.mtimeMs).toISOString()) : null} b={file.actual ? fmtDate(new Date(file.actual.mtimeMs).toISOString()) : null} /></tbody></table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
