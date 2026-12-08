import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { useI18n } from '../i18n';
import { Card, EmptyState, ErrorBox, Mono, PageHeader, Select, Spinner, Tabs, Tag } from '../ui';
import { shortHash } from '../format';
import { href } from '../router';

export default function Incidents() {
  const { t, ago, fmtDate, tagLabel } = useI18n();
  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const { data, error, loading, reload } = useData(() => api.get('/incidents', { status, severity }), [status, severity], ['incident.opened', 'incident.updated', 'resync.completed']);
  const all = useData(() => api.get('/incidents'), [], ['incident.opened', 'incident.updated']);
  const c = all.data?.counts || {};
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  return (
    <>
      <PageHeader title={t('inc.title')} subtitle={t('inc.subtitle')} />
      <Card pad={false}>
        <div className="px-5 pt-2"><Tabs value={status} onChange={setStatus} tabs={[{ value: '', label: t('scan.all'), count: total }, { value: 'OPEN', label: t('tag.OPEN'), count: c.OPEN || 0 }, { value: 'ACKNOWLEDGED', label: t('tag.ACKNOWLEDGED'), count: c.ACKNOWLEDGED || 0 }, { value: 'RESOLVED', label: t('tag.RESOLVED'), count: c.RESOLVED || 0 }, { value: 'CLOSED', label: t('tag.CLOSED'), count: c.CLOSED || 0 }]} /></div>
        <div className="flex gap-3 p-4 border-b border-border"><Select value={severity} onChange={(e) => setSeverity(e.target.value)} className="!w-48" aria-label={t('inc.allSeverities')}><option value="">{t('inc.allSeverities')}</option><option value="CRITICAL">{tagLabel('CRITICAL')}</option><option value="HIGH">{tagLabel('HIGH')}</option><option value="MEDIUM">{tagLabel('MEDIUM')}</option><option value="LOW">{tagLabel('LOW')}</option></Select></div>
        {loading && !data ? <Spinner /> : error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : data.items.length === 0 ? <EmptyState icon="verified_user" title={t('inc.emptyTitle')}>{t('inc.emptyDesc')}</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>{t('dash.thIncident')}</th><th>{t('dash.thDirectory')}</th><th>{t('dash.thSeverity')}</th><th>{t('inc.thFindings')}</th><th>{t('dash.thStatus')}</th><th>{t('dash.thDetected')}</th><th>{t('inc.thHandledBy')}</th><th /></tr></thead>
            <tbody>{data.items.map((i) => (
              <tr key={i.incidentId}>
                <td><div className="flex items-center gap-2">{i.status === 'OPEN' && i.severity === 'CRITICAL' && <span className="w-2 h-2 rounded-full bg-status-critical pulse-dot" aria-label={t('inc.needsAttention')} />}<a className="text-primary font-medium hover:underline" href={href(`/incidents/${i.incidentId}`)}><Mono nowrap>{shortHash(i.incidentId, 16, 8)}</Mono></a></div></td>
                <td>{i.dirName || i.dirId}</td><td><Tag kind={i.severity} small /></td><td>{i.findingCount}</td><td><Tag kind={i.status} small /></td>
                <td><div>{fmtDate(i.openedAt)}</div><div className="text-xs text-on-surface-muted">{ago(i.openedAt)}</div></td>
                <td className="text-on-surface-muted">{(i.closedBy || i.resolvedBy || i.ackBy)?.enrollmentId || '—'}</td>
                <td><a className="text-primary text-sm font-medium hover:underline" href={href(`/incidents/${i.incidentId}`)}>{t('common.view')}</a></td>
              </tr>))}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
