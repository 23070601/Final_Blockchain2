import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { useI18n } from '../i18n';
import { Button, Card, CopyValue, ErrorBox, Field, Icon, Input, KV, Mono, PageHeader, Select } from '../ui';
import { href } from '../router';

function Diff({ expected, given, at }) {
  return <Mono>{[...given].map((c, i) => <span key={i} className={i === at ? 'bg-state-deleted text-white' : expected[i] !== c ? 'text-state-deleted-text' : ''}>{c}</span>)}</Mono>;
}

export default function Attestation() {
  const { t, fmtDate, orgLabel } = useI18n();
  const dirs = useData(() => api.get('/directories'), []);
  const [dirId, setDirId] = useState('');
  const [ft, setFt] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const items = dirs.data?.items || [];
  const chosen = dirId || items[0]?.dirId || '';

  async function check() {
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await api.get(`/attestations/${chosen}`, { ftHash: ft.trim().toLowerCase() })); } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHeader title={t('att.title')} subtitle={t('att.subtitle')} />
      <Card className="max-w-3xl mx-auto mb-6">
        <div className="space-y-4">
          <Field label={t('dash.thDirectory')}><Select value={chosen} onChange={(e) => setDirId(e.target.value)}>{items.map((d) => <option key={d.dirId} value={d.dirId}>{d.name} ({d.dirId})</option>)}</Select></Field>
          <Field label={t('att.fthLabel')} hint={t('att.fthHint')}><Input className="font-mono" value={ft} onChange={(e) => setFt(e.target.value)} placeholder={t('att.fthPlaceholder')} /></Field>
          <div className="flex justify-end"><Button variant="primary" icon="verified" loading={busy} disabled={!chosen} onClick={check}>{t('att.verifyBtn')}</Button></div>
        </div>
        <p className="text-xs text-on-surface-muted mt-4 flex items-center gap-1.5"><Icon name="info" className="!text-[16px]" />{t('att.directNote')}</p>
      </Card>
      {err && <div className="max-w-3xl mx-auto"><ErrorBox error={err} /></div>}
      {res && (
        <Card className={`max-w-3xl mx-auto border-2 ${res.verified ? '!border-status-approved/50' : '!border-state-deleted/50'}`}>
          <div className="flex items-center gap-5">
            <div className={`w-20 h-20 rounded-full flex items-center justify-center ${res.verified ? 'bg-status-approved-bg text-status-approved' : 'bg-state-deleted-bg text-state-deleted'}`}><Icon name={res.verified ? 'verified_user' : 'gpp_bad'} fill className="!text-[44px]" /></div>
            <div><h2 className={`text-xl font-bold ${res.verified ? 'text-status-approved-text' : 'text-state-deleted-text'}`}>{res.verified ? t('att.okTitle') : t('att.failTitle')}</h2>
              <p className="text-on-surface-muted mt-1">{t('att.checked', { source: res.source })}</p></div>
          </div>
          <dl className="grid grid-cols-2 gap-5 mt-6 pt-6 border-t border-border">
            <KV label={t('dash.thDirectory')}>{res.directory.name} ({res.directory.dirId})</KV>
            <KV label={t('att.approvedBaseline')}>{res.baselineVersion ? `v${res.baselineVersion}` : '—'}</KV>
            {res.verified ? <>
              <KV label={t('att.approvedBy')}>{res.approvedBy?.enrollmentId} <span className="text-on-surface-muted">({orgLabel(res.approvedBy?.mspId)})</span></KV>
              <KV label={t('att.approvedAt')}>{fmtDate(res.approvedAt)}</KV>
              <KV label={t('att.approvalTx')} className="col-span-2">{res.approvalTxId ? <CopyValue value={res.approvalTxId} label={t('app.tx')} /> : '—'}</KV>
              <KV label={t('att.block')}>{res.approvalBlock != null ? <a className="text-primary hover:underline" href={href('/ledger')}>#{res.approvalBlock}</a> : '—'}</KV>
            </> : <>
              <KV label={t('att.expected')} className="col-span-2"><Mono>{res.expectedFtHash || '—'}</Mono></KV>
              <KV label={t('att.provided')} className="col-span-2">{res.expectedFtHash ? <Diff expected={res.expectedFtHash} given={res.ftHash} at={res.firstDifference} /> : <Mono>{res.ftHash}</Mono>}</KV>
              {res.firstDifference != null && <KV label={t('att.firstDiff')}>{t('att.charPos', { n: res.firstDifference + 1 })}</KV>}
            </>}
          </dl>
        </Card>
      )}
    </>
  );
}
