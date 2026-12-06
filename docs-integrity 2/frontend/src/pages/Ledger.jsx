import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { Card, CopyValue, Drawer, EmptyState, ErrorBox, Icon, Input, JsonView, KV, Button, Mono, PageHeader, Spinner, Stat, Tabs, Tag } from '../ui';
import { fmtDate, shortHash } from '../format';

function TxDrawer({ txId, onClose }) {
  const { data, error, loading } = useData(() => api.get(`/ledger/transactions/${txId}`), [txId]);
  return (
    <Drawer title="Transaction" onClose={onClose} width="w-[560px]">
      {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-4">
            <KV label="Transaction ID" className="col-span-2"><CopyValue value={data.txId} label="transaction id" /></KV>
            <KV label="Chaincode function"><Mono>{data.function}</Mono></KV><KV label="Validation"><Tag kind={data.validationCode === 'VALID' ? 'VALID' : 'REJECTED'} label={data.validationCode} small /></KV>
            <KV label="Block">#{data.blockNumber}</KV><KV label="Time">{fmtDate(data.timestamp)}</KV>
            <KV label="Signed by">{data.creator || '—'} <span className="text-on-surface-muted">({data.creatorMsp})</span></KV><KV label="Application user">{data.appUser || '—'}</KV>
            {data.blockHash && <KV label="Block hash" className="col-span-2"><CopyValue value={data.blockHash} short={16} label="block hash" /></KV>}
          </dl>
          <div><div className="text-xs text-on-surface-muted mb-2">Endorsements (policy requires both organizations)</div>
            <div className="flex gap-2">{data.endorsers.map((m) => <span key={m} className="inline-flex items-center gap-1.5 rounded-full bg-status-approved-bg text-status-approved-text px-3 py-1 text-xs font-medium"><Icon name="check_circle" fill className="!text-[14px]" />{m} {m === 'Org1MSP' ? '· Security' : '· Audit'}</span>)}</div></div>
          <div><div className="text-xs text-on-surface-muted mb-2">Chaincode events emitted</div>{data.events.length ? <JsonView value={data.events} /> : <p className="text-sm text-on-surface-muted">This transaction emitted no events.</p>}</div>
        </div>
      )}
    </Drawer>
  );
}

function Blocks({ onTx }) {
  const [pages, setPages] = useState([]);
  const { data, error, loading, reload } = useData(() => api.get('/ledger/blocks', { limit: 10 }), [], ['baseline.proposed', 'baseline.approved', 'baseline.rejected', 'scan.completed', 'incident.opened', 'incident.updated', 'directory.updated']);
  const [open, setOpen] = useState({});
  const [more, setMore] = useState(false);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const list = [...data.items, ...pages];
  const last = list[list.length - 1];
  const loadMore = async () => { setMore(true); try { const r = await api.get('/ledger/blocks', { limit: 10, before: last.number }); setPages([...pages, ...r.items]); } finally { setMore(false); } };
  return (
    <>
      <div className="flex items-center gap-1 overflow-x-auto pb-4 mb-2" aria-label="Latest blocks">
        {list.slice(0, 5).map((b, k) => (
          <div key={b.number} className="flex items-center">
            <button onClick={() => setOpen({ ...open, [b.number]: true })} className="w-44 shrink-0 rounded-lg border border-border bg-surface p-3 text-left hover:border-primary">
              <div className="text-xs text-on-surface-muted">Block</div><div className="text-lg font-bold">#{b.number}</div><Mono className="text-on-surface-muted">{shortHash(b.hash, 8, 4)}</Mono></button>
            {k < 4 && <Icon name="link" className="mx-1 text-accent" />}
          </div>))}
      </div>
      <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>Block</th><th>Time</th><th>Transactions</th><th>Data hash</th><th>Previous hash</th></tr></thead>
        <tbody>{list.map((b) => (
          <>
            <tr key={b.number} className="cursor-pointer" onClick={() => setOpen({ ...open, [b.number]: !open[b.number] })}>
              <td className="font-semibold"><span className="inline-flex items-center gap-1"><Icon name={open[b.number] ? 'expand_more' : 'chevron_right'} className="!text-[18px]" />#{b.number}</span></td><td>{fmtDate(b.timestamp)}</td><td>{b.txCount}</td>
              <td><Mono className="text-on-surface-muted" title={b.dataHash}>{shortHash(b.dataHash, 10, 6)}</Mono></td><td><Mono className="text-on-surface-muted" title={b.previousHash}>{shortHash(b.previousHash, 10, 6)}</Mono></td>
            </tr>
            {open[b.number] && b.txs.map((t) => (
              <tr key={b.number + t.txId} className="bg-surface-subtle"><td colSpan={5} className="!py-2.5 !pl-12">
                <button className="flex items-center gap-3 text-left w-full" onClick={() => onTx(t.txId)}><Mono className="text-primary">{shortHash(t.txId, 14, 8)}</Mono><span className="font-medium">{t.function || 'transaction'}</span><Tag kind={t.validationCode === 'VALID' ? 'VALID' : 'REJECTED'} label={t.validationCode} small /><span className="text-on-surface-muted text-xs">{t.creatorMsp}</span></button></td></tr>))}
          </>))}</tbody></table></div>
      {last && last.number > 0 && <div className="p-4 text-center"><Button loading={more} onClick={loadMore}>Load older blocks</Button></div>}
    </>
  );
}

function History() {
  const [key, setKey] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); setErr(null); setRes(null); try { setRes(await api.get(`/ledger/history/${encodeURIComponent(key.trim())}`)); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (
    <div className="p-5">
      <div className="flex gap-3 max-w-2xl"><Input className="font-mono" placeholder="e.g. base~DIR-0001~1" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key && go()} aria-label="Ledger key" /><Button variant="primary" icon="history" loading={busy} disabled={!key.trim()} onClick={go}>Show history</Button></div>
      <p className="text-xs text-on-surface-muted mt-2">Keys: <Mono>dir~DIR-0001</Mono>, <Mono>base~DIR-0001~1</Mono>, <Mono>scan~DIR-0001~SCAN-…</Mono>, <Mono>inc~INC-…</Mono></p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {res && (res.items.length === 0 ? <EmptyState icon="history" title="No history for this key" /> : (
        <ol className="relative border-l-2 border-border ml-3 mt-6 space-y-6">{res.items.map((h, i) => (
          <li key={h.txId} className="pl-6 relative"><span className="absolute -left-[9px] top-0.5 w-4 h-4 rounded-full bg-accent border-2 border-surface" />
            <div className="flex items-center gap-3"><span className="font-semibold">Version {i + 1}</span>{h.status && <Tag kind={h.status} small />}<span className="text-xs text-on-surface-muted">{fmtDate(h.timestamp)}{h.blockNumber != null ? ` · block #${h.blockNumber}` : ''}{h.appUser ? ` · via ${h.appUser}` : ''}</span></div>
            <CopyValue value={h.txId} short={16} label="transaction id" /><details className="mt-2"><summary className="text-sm text-primary cursor-pointer">Stored value</summary><div className="mt-2"><JsonView value={h.value} /></div></details></li>))}</ol>))}
    </div>
  );
}

export default function Ledger() {
  const [tab, setTab] = useState('blocks');
  const [tx, setTx] = useState(null);
  const [search, setSearch] = useState('');
  const { data: s, error } = useData(() => api.get('/ledger/summary'), [], ['baseline.approved', 'scan.completed', 'incident.opened']);
  return (
    <>
      <PageHeader title="Ledger explorer" subtitle={`Channel ${s?.channel || 'docschannel'}: every change below is a transaction endorsed by both organizations.`} />
      {error && <ErrorBox error={error} />}
      {s && <div className="grid grid-cols-4 gap-4 mb-6">
        <Stat label="Chain height (blocks)" value={s.height} icon="deployed_code" /><Stat label="Ledger transactions seen" value={s.ledgerTransactions} icon="receipt_long" tone="accent" />
        <Stat label="Organizations" value={s.organizations.length} icon="apartment" tone="ok" hint="Security Org · Audit Org" /><Stat label="Channel" value={s.channel} icon="hub" hint={s.mode === 'mock' ? 'Simulated ledger (demo)' : 'Hyperledger Fabric'} /></div>}
      <Card pad={false}>
        <div className="px-5 pt-2 flex items-center justify-between gap-4">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'blocks', label: 'Blocks' }, { value: 'history', label: 'History by key' }]} />
          <div className="flex gap-2 pb-2"><Input className="!w-72 font-mono" placeholder="Find a transaction by ID" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search.trim() && setTx(search.trim())} aria-label="Transaction id" /><Button icon="search" disabled={!search.trim()} onClick={() => setTx(search.trim())}>Find</Button></div>
        </div>
        {tab === 'blocks' ? <div className="p-5"><Blocks onTx={setTx} /></div> : <History />}
      </Card>
      {tx && <TxDrawer txId={tx} onClose={() => setTx(null)} />}
    </>
  );
}
