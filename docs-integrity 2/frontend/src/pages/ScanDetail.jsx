import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { Alert, Card, CopyValue, ErrorBox, Icon, KV, Mono, PageHeader, Spinner, STATE_DOT, STATE_LABEL, Tag } from '../ui';
import { fmtBytes, fmtDate, fmtDuration } from '../format';
import { href } from '../router';
import { ExportMenu } from './Scans';

const RANK = { UNCHANGED: 0, TIMESTOMPED: 1, ADDED: 2, MODIFIED: 3, DELETED: 4 };

function Node({ node, depth, open, toggle, selected, select, filter }) {
  if (filter !== 'ALL' && node.state !== filter && !(node.kind === 'dir' && RANK[node.state] > 0 && hasState(node, filter))) return null;
  const isOpen = open[node.path || node.name + depth] ?? (node.kind === 'dir' && node.state !== 'UNCHANGED');
  const key = node.path || node.name + depth;
  const pad = { paddingLeft: 8 + depth * 18 };
  if (node.kind === 'dir') {
    return (
      <div>
        <button className="w-full flex items-center gap-2 py-1.5 pr-3 hover:bg-surface-subtle text-left" style={pad} onClick={() => toggle(key, isOpen)}>
          <Icon name={isOpen ? 'expand_more' : 'chevron_right'} className="!text-[18px] text-on-surface-muted" /><Icon name={isOpen ? 'folder_open' : 'folder'} fill className={`!text-[18px] ${node.state === 'UNCHANGED' ? 'text-on-surface-muted' : 'text-state-modified'}`} />
          <span className="flex-1 truncate font-medium">{depth === 0 ? 'Monitored root' : node.name}</span><span className={`w-2.5 h-2.5 rounded-full ${STATE_DOT[node.state]}`} title={STATE_LABEL[node.state]} />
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
  const { data: s, error, loading } = useData(() => api.get(`/scans/${scanId}`, { pageSize: 500 }), [scanId], ['incident.opened', 'scan.completed']);
  const { data: diff } = useData(() => api.get(`/scans/${scanId}/diff`), [scanId], ['incident.opened']);
  const [open, setOpen] = useState({});
  const [sel, setSel] = useState(null);
  const [filter, setFilter] = useState('ALL');
  if (loading && !s) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  const t = s.verdict === 'TAMPERED';
  const same = (a, b) => a === b;
  const file = sel;
  return (
    <>
      <PageHeader title="Scan detail" subtitle={<Mono>{s.scanId}</Mono>} actions={<><a href={href('/scans')} className="text-primary text-sm font-medium px-2">← All scans</a><ExportMenu scanId={s.scanId} /></>} />
      <div className={`rounded-lg border p-5 mb-5 flex items-center gap-5 ${t ? 'border-state-deleted/40 bg-state-deleted-bg' : 'border-status-approved/30 bg-status-approved-bg'}`}>
        <Icon name={t ? 'gpp_bad' : 'verified_user'} fill className={`!text-[40px] ${t ? 'text-state-deleted' : 'text-status-approved'}`} />
        <div className="flex-1"><div className={`text-lg font-bold ${t ? 'text-state-deleted-text' : 'text-status-approved-text'}`}>{t ? 'Tampering detected' : 'Integrity verified'}</div>
          <div className="text-sm">{t ? `${s.totalFindings} difference(s) from baseline v${s.baselineVersion} approved on the ledger.` : `All ${s.filesScanned} files match baseline v${s.baselineVersion}.`}</div></div>
        {s.incident && <a href={href(`/incidents/${s.incident.incidentId}`)} className="inline-flex items-center gap-2 rounded-md bg-surface border border-border px-4 py-2 text-sm font-medium text-primary">Open incident <Tag kind={s.incident.status} small /></a>}
      </div>
      <Card className="mb-5"><dl className="grid grid-cols-5 gap-5"><KV label="Directory">{s.directory?.name} <span className="text-on-surface-muted">({s.dirId})</span></KV><KV label="Baseline">v{s.baselineVersion}</KV><KV label="Started">{fmtDate(s.startedAt)}</KV><KV label="Duration">{fmtDuration(s.durationMs)}</KV><KV label="Files scanned">{s.filesScanned}</KV>
        <KV label="Ledger transaction" className="col-span-5">{s.txId ? <CopyValue value={s.txId} label="transaction" /> : '—'}</KV></dl></Card>
      <Card className="mb-5" title="Root hash comparison" subtitle="If both root hashes match, no file changed. Otherwise the tree is walked to find the changed branch.">
        <div className="space-y-4">{[['FTH (content)', s.baseline?.ftHash, s.ftHash], ['MTH (modified time)', s.baseline?.mtHash, s.mtHash]].map(([label, exp, act]) => (
          <div key={label}><div className="text-xs font-semibold text-on-surface-muted mb-1.5">{label}</div>
            <div className={`rounded-md border px-3 py-2 space-y-1 ${exp === act ? 'border-status-approved/30 bg-status-approved-bg/40' : 'border-state-deleted/30 bg-state-deleted-bg/50'}`}>
              <div className="flex gap-3"><span className="w-36 shrink-0 text-xs text-on-surface-muted pt-0.5">Baseline v{s.baselineVersion}</span><Mono className="!text-[11.5px]">{exp ?? '—'}</Mono></div>
              <div className="flex gap-3"><span className="w-36 shrink-0 text-xs text-on-surface-muted pt-0.5">This scan</span><Mono className="!text-[11.5px]">{act}</Mono></div></div></div>))}</div>
        <div className="mt-3 flex gap-2 text-xs">{[['FTH', same(s.baseline?.ftHash, s.ftHash)], ['MTH', same(s.baseline?.mtHash, s.mtHash)]].map(([n, ok]) => <span key={n} className={`rounded-full px-2.5 py-1 font-medium ${ok ? 'bg-status-approved-bg text-status-approved-text' : 'bg-state-deleted-bg text-state-deleted-text'}`}>{n} {ok ? 'matches' : 'differs'}</span>)}</div>
      </Card>
      <div className="grid grid-cols-12 gap-5">
        <Card className="col-span-5" title="Directory tree" pad={false} action={<select aria-label="Filter by state" className="border border-border-strong rounded-md px-2 py-1 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="ALL">All states</option>{['MODIFIED', 'TIMESTOMPED', 'ADDED', 'DELETED'].map((k) => <option key={k} value={k}>{STATE_LABEL[k]}</option>)}</select>}>
          <div className="px-4 py-2 border-b border-border flex flex-wrap gap-3 text-xs text-on-surface-muted">{Object.keys(STATE_DOT).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><i className={`w-2.5 h-2.5 rounded-full ${STATE_DOT[k]}`} />{STATE_LABEL[k]}</span>)}</div>
          <div className="py-1 max-h-[480px] overflow-auto text-[13px]">{!diff ? <Spinner /> : <Node node={diff.root} depth={0} open={open} toggle={(k, cur) => setOpen({ ...open, [k]: !cur })} selected={sel?.path} select={setSel} filter={filter} />}</div>
        </Card>
        <Card className="col-span-7" title="File detail">
          {!file ? <div className="text-on-surface-muted py-10 text-center">Select a file in the tree to compare it with the baseline.</div> : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3"><Mono className="font-semibold">{file.path}</Mono><div className="flex gap-2"><Tag kind={file.state} />{file.severity && <Tag kind={file.severity} />}</div></div>
              {file.mtimeForged && <Alert tone="danger" title="Modification time forged">The content changed but the modification time stayed exactly as it was. This is the signature of a timestomping attack: only the content hash exposes it.</Alert>}
              {file.state === 'TIMESTOMPED' && <Alert tone="warn" title="Metadata tampering">The content is intact but the modification time moved {file.mtimeDirection === 'BACKWARD' ? 'backward' : 'forward'}.</Alert>}
              <table className="grid-table"><thead><tr><th /><th>Expected (baseline)</th><th>Actual</th></tr></thead><tbody>
                <Compare label="SHA-256" a={file.expected?.sha256} b={file.actual?.sha256} />
                <Compare label="Modified time" a={file.expected ? fmtDate(new Date(file.expected.mtimeMs).toISOString()) : null} b={file.actual ? fmtDate(new Date(file.actual.mtimeMs).toISOString()) : null} /></tbody></table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
