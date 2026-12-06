import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { Button, Card, CopyValue, ErrorBox, Field, Icon, Input, KV, Mono, PageHeader, Select } from '../ui';
import { fmtDate } from '../format';
import { href } from '../router';

function Diff({ expected, given, at }) {
  return <Mono>{[...given].map((c, i) => <span key={i} className={i === at ? 'bg-state-deleted text-white' : expected[i] !== c ? 'text-state-deleted-text' : ''}>{c}</span>)}</Mono>;
}

export default function Attestation() {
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
      <PageHeader title="Attestation lookup" subtitle="Ask the ledger whether a fingerprint matches the baseline approved by the auditors." />
      <Card className="max-w-3xl mx-auto mb-6">
        <div className="space-y-4">
          <Field label="Directory"><Select value={chosen} onChange={(e) => setDirId(e.target.value)}>{items.map((d) => <option key={d.dirId} value={d.dirId}>{d.name} ({d.dirId})</option>)}</Select></Field>
          <Field label="File-tree hash (FTH) to verify" hint="Leave empty to verify the directory's most recent scan."><Input className="font-mono" value={ft} onChange={(e) => setFt(e.target.value)} placeholder="64 hexadecimal characters" /></Field>
          <div className="flex justify-end"><Button variant="primary" icon="verified" loading={busy} disabled={!chosen} onClick={check}>Verify against the ledger</Button></div>
        </div>
        <p className="text-xs text-on-surface-muted mt-4 flex items-center gap-1.5"><Icon name="info" className="!text-[16px]" />The answer comes straight from the chaincode on the ledger, independent of the application database.</p>
      </Card>
      {err && <div className="max-w-3xl mx-auto"><ErrorBox error={err} /></div>}
      {res && (
        <Card className={`max-w-3xl mx-auto border-2 ${res.verified ? '!border-status-approved/50' : '!border-state-deleted/50'}`}>
          <div className="flex items-center gap-5">
            <div className={`w-20 h-20 rounded-full flex items-center justify-center ${res.verified ? 'bg-status-approved-bg text-status-approved' : 'bg-state-deleted-bg text-state-deleted'}`}><Icon name={res.verified ? 'verified_user' : 'gpp_bad'} fill className="!text-[44px]" /></div>
            <div><h2 className={`text-xl font-bold ${res.verified ? 'text-status-approved-text' : 'text-state-deleted-text'}`}>{res.verified ? 'Verified: the hash matches the approved baseline' : 'Mismatch: the records may have been altered'}</h2>
              <p className="text-on-surface-muted mt-1">Checked {res.source}.</p></div>
          </div>
          <dl className="grid grid-cols-2 gap-5 mt-6 pt-6 border-t border-border">
            <KV label="Directory">{res.directory.name} ({res.directory.dirId})</KV>
            <KV label="Approved baseline">{res.baselineVersion ? `v${res.baselineVersion}` : '—'}</KV>
            {res.verified ? <>
              <KV label="Approved by">{res.approvedBy?.enrollmentId} <span className="text-on-surface-muted">({res.approvedBy?.mspId === 'Org2MSP' ? 'Audit Org' : 'Security Org'})</span></KV>
              <KV label="Approved at">{fmtDate(res.approvedAt)}</KV>
              <KV label="Approval transaction" className="col-span-2">{res.approvalTxId ? <CopyValue value={res.approvalTxId} label="transaction" /> : '—'}</KV>
              <KV label="Block">{res.approvalBlock != null ? <a className="text-primary hover:underline" href={href('/ledger')}>#{res.approvalBlock}</a> : '—'}</KV>
            </> : <>
              <KV label="Expected (ledger)" className="col-span-2"><Mono>{res.expectedFtHash || '—'}</Mono></KV>
              <KV label="Provided" className="col-span-2">{res.expectedFtHash ? <Diff expected={res.expectedFtHash} given={res.ftHash} at={res.firstDifference} /> : <Mono>{res.ftHash}</Mono>}</KV>
              {res.firstDifference != null && <KV label="First difference">Character {res.firstDifference + 1}</KV>}
            </>}
          </dl>
        </Card>
      )}
    </>
  );
}
