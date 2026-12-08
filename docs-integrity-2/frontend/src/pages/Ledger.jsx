import { Fragment, useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { useI18n } from '../i18n';
import { Card, CopyValue, Drawer, EmptyState, ErrorBox, Icon, Input, JsonView, KV, Button, Mono, PageHeader, Spinner, Stat, Tabs, Tag } from '../ui';
import { shortHash } from '../format';

function TxDrawer({ txId, onClose }) {
  const { t, fmtDate, orgLabel } = useI18n();
  const { data, error, loading } = useData(() => api.get(`/ledger/transactions/${txId}`), [txId]);
  return (
    <Drawer title={t('led.txDrawer')} onClose={onClose} width="w-[560px]">
      {loading ? <Spinner /> : error ? <ErrorBox error={error} /> : (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-4">
            <KV label={t('led.txId')} className="col-span-2"><CopyValue value={data.txId} label={t('app.tx')} /></KV>
            <KV label={t('led.ccFn')}><Mono>{data.function}</Mono></KV><KV label={t('led.validation')}><Tag kind={data.validationCode === 'VALID' ? 'VALID' : 'REJECTED'} label={data.validationCode} small /></KV>
            <KV label={t('led.blockLabel')}>#{data.blockNumber}</KV><KV label={t('led.thTime')}>{fmtDate(data.timestamp)}</KV>
            <KV label={t('led.signedBy')}>{data.creator || '—'} <span className="text-on-surface-muted">({data.creatorMsp})</span></KV><KV label={t('led.appUser')}>{data.appUser || '—'}</KV>
            {data.blockHash && <KV label={t('led.blockHash')} className="col-span-2"><CopyValue value={data.blockHash} short={16} label={t('led.blockHash')} /></KV>}
          </dl>
          <div><div className="text-xs text-on-surface-muted mb-2">{t('led.endorsements')}</div>
            <div className="flex gap-2">{data.endorsers.map((m) => <span key={m} className="inline-flex items-center gap-1.5 rounded-full bg-status-approved-bg text-status-approved-text px-3 py-1 text-xs font-medium"><Icon name="check_circle" fill className="!text-[14px]" />{m} · {orgLabel(m)}</span>)}</div></div>
          <div><div className="text-xs text-on-surface-muted mb-2">{t('led.eventsEmitted')}</div>{data.events.length ? <JsonView value={data.events} /> : <p className="text-sm text-on-surface-muted">{t('led.noEvents')}</p>}</div>
        </div>
      )}
    </Drawer>
  );
}

function Blocks({ onTx }) {
  const { t, fmtDate } = useI18n();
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
      <div className="flex items-center gap-1 overflow-x-auto pb-4 mb-2" aria-label={t('led.tabBlocks')}>
        {list.slice(0, 5).map((b, k) => (
          <div key={b.number} className="flex items-center">
            <button onClick={() => setOpen({ ...open, [b.number]: true })} className="w-44 shrink-0 rounded-lg border border-border bg-surface p-3 text-left hover:border-primary">
              <div className="text-xs text-on-surface-muted">{t('led.blockLabel')}</div><div className="text-lg font-bold">#{b.number}</div><Mono className="text-on-surface-muted">{shortHash(b.hash, 8, 4)}</Mono></button>
            {k < 4 && <Icon name="link" className="mx-1 text-accent" />}
          </div>))}
      </div>
      <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>{t('led.thBlock')}</th><th>{t('led.thTime')}</th><th>{t('led.thTxs')}</th><th>{t('led.thDataHash')}</th><th>{t('led.thPrevHash')}</th></tr></thead>
        <tbody>{list.map((b) => (
          <Fragment key={b.number}>
            <tr className="cursor-pointer" onClick={() => setOpen({ ...open, [b.number]: !open[b.number] })}>
              <td className="font-semibold"><span className="inline-flex items-center gap-1"><Icon name={open[b.number] ? 'expand_more' : 'chevron_right'} className="!text-[18px]" />#{b.number}</span></td><td>{fmtDate(b.timestamp)}</td><td>{b.txCount}</td>
              <td><Mono className="text-on-surface-muted" title={b.dataHash}>{shortHash(b.dataHash, 10, 6)}</Mono></td><td><Mono className="text-on-surface-muted" title={b.previousHash}>{shortHash(b.previousHash, 10, 6)}</Mono></td>
            </tr>
            {open[b.number] && b.txs.map((tx) => (
              <tr key={b.number + tx.txId} className="bg-surface-subtle"><td colSpan={5} className="!py-2.5 !pl-12">
                <button className="flex items-center gap-3 text-left w-full" onClick={() => onTx(tx.txId)}><Mono className="text-primary">{shortHash(tx.txId, 14, 8)}</Mono><span className="font-medium">{tx.function || t('led.txFallback')}</span><Tag kind={tx.validationCode === 'VALID' ? 'VALID' : 'REJECTED'} label={tx.validationCode} small /><span className="text-on-surface-muted text-xs">{tx.creatorMsp}</span></button></td></tr>))}
          </Fragment>))}</tbody></table></div>
      {last && last.number > 0 && <div className="p-4 text-center"><Button loading={more} onClick={loadMore}>{t('led.loadMore')}</Button></div>}
    </>
  );
}

function History() {
  const { t, fmtDate } = useI18n();
  const [key, setKey] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); setErr(null); setRes(null); try { setRes(await api.get(`/ledger/history/${encodeURIComponent(key.trim())}`)); } catch (e) { setErr(e); } finally { setBusy(false); } }
  return (
    <div className="p-5">
      <div className="flex gap-3 max-w-2xl"><Input className="font-mono" placeholder={t('led.keyPlaceholder')} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key && go()} aria-label={t('led.tabHistory')} /><Button variant="primary" icon="history" loading={busy} disabled={!key.trim()} onClick={go}>{t('led.showHistory')}</Button></div>
      <p className="text-xs text-on-surface-muted mt-2">{t('led.keysHint')} <Mono>dir~DIR-0001</Mono>, <Mono>base~DIR-0001~1</Mono>, <Mono>scan~DIR-0001~SCAN-…</Mono>, <Mono>inc~INC-…</Mono></p>
      {err && <div className="mt-4"><ErrorBox error={err} /></div>}
      {res && (res.items.length === 0 ? <EmptyState icon="history" title={t('led.noHistory')} /> : (
        <ol className="relative border-l-2 border-border ml-3 mt-6 space-y-6">{res.items.map((h, i) => (
          <li key={h.txId} className="pl-6 relative"><span className="absolute -left-[9px] top-0.5 w-4 h-4 rounded-full bg-accent border-2 border-surface" />
            <div className="flex items-center gap-3"><span className="font-semibold">{t('led.versionN', { n: i + 1 })}</span>{h.status && <Tag kind={h.status} small />}<span className="text-xs text-on-surface-muted">{fmtDate(h.timestamp)}{h.blockNumber != null ? ` · ${t('id.blockN', { n: h.blockNumber })}` : ''}{h.appUser ? t('id.viaUser', { user: h.appUser }) : ''}</span></div>
            <CopyValue value={h.txId} short={16} label={t('app.tx')} /><details className="mt-2"><summary className="text-sm text-primary cursor-pointer">{t('led.storedVal')}</summary><div className="mt-2"><JsonView value={h.value} /></div></details></li>))}</ol>))}
    </div>
  );
}

export default function Ledger() {
  const { t, orgLabel } = useI18n();
  const [tab, setTab] = useState('blocks');
  const [tx, setTx] = useState(null);
  const [search, setSearch] = useState('');
  const { data: s, error } = useData(() => api.get('/ledger/summary'), [], ['baseline.approved', 'scan.completed', 'incident.opened']);
  return (
    <>
      <PageHeader title={t('led.title')} subtitle={t('led.subtitle', { channel: s?.channel || 'docschannel' })} />
      {error && <ErrorBox error={error} />}
      {s && <div className="grid grid-cols-4 gap-4 mb-6">
        <Stat label={t('led.height')} value={s.height} icon="deployed_code" /><Stat label={t('led.txSeen')} value={s.ledgerTransactions} icon="receipt_long" tone="accent" />
        <Stat label={t('led.orgs')} value={s.organizations.length} icon="apartment" tone="ok" hint={`${orgLabel('Org1MSP')} · ${orgLabel('Org2MSP')}`} /><Stat label={t('led.channel')} value={s.channel} icon="hub" hint={s.mode === 'mock' ? t('led.simMode') : 'Hyperledger Fabric'} /></div>}
      <Card pad={false}>
        <div className="px-5 pt-2 flex items-center justify-between gap-4">
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'blocks', label: t('led.tabBlocks') }, { value: 'history', label: t('led.tabHistory') }]} />
          <div className="flex gap-2 pb-2"><Input className="!w-72 font-mono" placeholder={t('led.findPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search.trim() && setTx(search.trim())} aria-label={t('led.txId')} /><Button icon="search" disabled={!search.trim()} onClick={() => setTx(search.trim())}>{t('led.findBtn')}</Button></div>
        </div>
        {tab === 'blocks' ? <div className="p-5"><Blocks onTx={setTx} /></div> : <History />}
      </Card>
      {tx && <TxDrawer txId={tx} onClose={() => setTx(null)} />}
    </>
  );
}
