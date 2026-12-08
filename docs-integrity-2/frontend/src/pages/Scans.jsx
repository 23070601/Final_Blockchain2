import { useState } from 'react';
import { api } from '../api';
import { useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Button, Card, EmptyState, ErrorBox, Input, Mono, PageHeader, Pagination, Select, Spinner, Tag } from '../ui';
import { fmtDuration } from '../format';
import { href } from '../router';

export const Chips = ({ s }) => {
  const { t, tagLabel } = useI18n();
  return (
    <div className="flex flex-wrap gap-1.5">
      {[['modified', 'MODIFIED', 'bg-state-modified-bg text-state-modified-text'], ['timestomped', 'TIMESTOMPED', 'bg-state-timestomped-bg text-state-timestomped-text'], ['added', 'ADDED', 'bg-state-added-bg text-state-added-text'], ['deleted', 'DELETED', 'bg-state-deleted-bg text-state-deleted-text']].filter(([k]) => s[k] > 0).map(([k, tag, c]) => <span key={k} className={`rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{tagLabel(tag)} {s[k]}</span>)}
      {!s.modified && !s.timestomped && !s.added && !s.deleted && <span className="text-xs text-on-surface-muted">{t('scan.noChanges')}</span>}
    </div>
  );
};

export function ExportMenu({ scanId }) {
  const toast = useToast();
  const { t } = useI18n();
  const [busy, setBusy] = useState(null);
  const go = async (fmt) => { setBusy(fmt); try { await api.download(`/reports/scans/${scanId}?format=${fmt}`, `${scanId}.${fmt}`); } catch (e) { toast.error(t('scan.exportFailed'), e.message); } finally { setBusy(null); } };
  return <div className="flex gap-1.5"><Button size="sm" icon="picture_as_pdf" loading={busy === 'pdf'} onClick={() => go('pdf')}>PDF</Button><Button size="sm" icon="csv" loading={busy === 'csv'} onClick={() => go('csv')}>CSV</Button></div>;
}

export default function Scans() {
  const { t, fmtDate } = useI18n();
  const [f, setF] = useState({ dirId: '', verdict: '', from: '', to: '' });
  const [offset, setOffset] = useState(0);
  const limit = 15;
  const dirs = useData(() => api.get('/directories'), []);
  const { data, error, loading, reload } = useData(() => api.get('/scans', { ...f, from: f.from ? new Date(f.from).toISOString() : '', to: f.to ? new Date(f.to + 'T23:59:59').toISOString() : '', limit, offset }), [f, offset], ['scan.completed', 'incident.opened', 'resync.completed']);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setOffset(0); };
  return (
    <>
      <PageHeader title={t('scan.title')} subtitle={t('scan.subtitle')} />
      <Card pad={false}>
        <div className="flex flex-wrap items-end gap-3 p-4 border-b border-border">
          <label className="text-xs font-medium text-on-surface-muted">{t('dash.thDirectory')}<Select value={f.dirId} onChange={set('dirId')} className="mt-1 !w-56"><option value="">{t('dir.filterAll')}</option>{(dirs.data?.items || []).map((d) => <option key={d.dirId} value={d.dirId}>{d.name}</option>)}</Select></label>
          <label className="text-xs font-medium text-on-surface-muted">{t('scan.verdict')}<Select value={f.verdict} onChange={set('verdict')} className="mt-1 !w-52"><option value="">{t('scan.all')}</option><option value="CLEAN">{t('tag.CLEAN')}</option><option value="TAMPERED">{t('tag.TAMPERED')}</option></Select></label>
          <label className="text-xs font-medium text-on-surface-muted">{t('scan.from')}<Input type="date" value={f.from} onChange={set('from')} className="mt-1" /></label>
          <label className="text-xs font-medium text-on-surface-muted">{t('scan.to')}<Input type="date" value={f.to} onChange={set('to')} className="mt-1" /></label>
          <Button icon="refresh" onClick={reload}>{t('common.refresh')}</Button>
        </div>
        {loading && !data ? <Spinner /> : error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : data.items.length === 0 ? <EmptyState icon="radar" title={t('scan.emptyTitle')}>{t('scan.emptyDesc')}</EmptyState> : (
          <>
            <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>{t('scan.thScan')}</th><th>{t('dash.thDirectory')}</th><th>{t('dir.thBaseline')}</th><th>{t('scan.thStarted')}</th><th>{t('scan.thDuration')}</th><th>{t('bl.files')}</th><th>{t('scan.verdict')}</th><th>{t('scan.thChanges')}</th><th>{t('dash.thIncident')}</th><th>{t('scan.thReport')}</th></tr></thead>
              <tbody>{data.items.map((s) => (
                <tr key={s.scanId} className={s.verdict === 'TAMPERED' ? 'shadow-[inset_3px_0_0_var(--color-state-deleted)]' : ''}>
                  <td><a className="text-primary font-medium hover:underline" href={href(`/scans/${s.scanId}`)}><Mono nowrap>{s.scanId.replace('SCAN-', '')}</Mono></a></td>
                  <td>{s.dirName || s.dirId}</td><td>v{s.baselineVersion}</td><td className="whitespace-nowrap">{fmtDate(s.startedAt)}</td><td>{fmtDuration(s.durationMs)}</td><td>{s.filesScanned}</td>
                  <td><Tag kind={s.verdict} small /></td><td><Chips s={s.summary} /></td>
                  <td>{s.incidentId ? <a className="text-primary hover:underline" href={href(`/incidents/${s.incidentId}`)}>{t('common.open')}</a> : '—'}</td>
                  <td><ExportMenu scanId={s.scanId} /></td>
                </tr>))}</tbody></table></div>
            <Pagination total={data.total} limit={limit} offset={offset} onChange={setOffset} />
          </>
        )}
      </Card>
    </>
  );
}
