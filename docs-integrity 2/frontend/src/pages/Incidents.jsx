import { useState } from 'react';
import { api } from '../api';
import { useData } from '../state';
import { Card, EmptyState, ErrorBox, Mono, PageHeader, Select, Spinner, Tabs, Tag } from '../ui';
import { ago, fmtDate, shortHash } from '../format';
import { href } from '../router';

export default function Incidents() {
  const [status, setStatus] = useState('');
  const [severity, setSeverity] = useState('');
  const { data, error, loading, reload } = useData(() => api.get('/incidents', { status, severity }), [status, severity], ['incident.opened', 'incident.updated', 'resync.completed']);
  const all = useData(() => api.get('/incidents'), [], ['incident.opened', 'incident.updated']);
  const c = all.data?.counts || {};
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  return (
    <>
      <PageHeader title="Incidents" subtitle="Each tampering detection opens an incident. An administrator investigates, an auditor closes it." />
      <Card pad={false}>
        <div className="px-5 pt-2"><Tabs value={status} onChange={setStatus} tabs={[{ value: '', label: 'All', count: total }, { value: 'OPEN', label: 'Open', count: c.OPEN || 0 }, { value: 'ACKNOWLEDGED', label: 'Acknowledged', count: c.ACKNOWLEDGED || 0 }, { value: 'RESOLVED', label: 'Resolved', count: c.RESOLVED || 0 }, { value: 'CLOSED', label: 'Closed', count: c.CLOSED || 0 }]} /></div>
        <div className="flex gap-3 p-4 border-b border-border"><Select value={severity} onChange={(e) => setSeverity(e.target.value)} className="!w-48" aria-label="Filter by severity"><option value="">All severities</option><option value="CRITICAL">Critical</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option></Select></div>
        {loading && !data ? <Spinner /> : error ? <div className="p-4"><ErrorBox error={error} onRetry={reload} /></div> : data.items.length === 0 ? <EmptyState icon="verified_user" title="No incidents here">Nothing matches this filter. That is good news if you are looking for open problems.</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table"><thead><tr><th>Incident</th><th>Directory</th><th>Severity</th><th>Findings</th><th>Status</th><th>Detected</th><th>Handled by</th><th /></tr></thead>
            <tbody>{data.items.map((i) => (
              <tr key={i.incidentId}>
                <td><div className="flex items-center gap-2">{i.status === 'OPEN' && i.severity === 'CRITICAL' && <span className="w-2 h-2 rounded-full bg-status-critical pulse-dot" aria-label="Needs attention" />}<a className="text-primary font-medium hover:underline" href={href(`/incidents/${i.incidentId}`)}><Mono nowrap>{shortHash(i.incidentId, 16, 8)}</Mono></a></div></td>
                <td>{i.dirName || i.dirId}</td><td><Tag kind={i.severity} small /></td><td>{i.findingCount}</td><td><Tag kind={i.status} small /></td>
                <td><div>{fmtDate(i.openedAt)}</div><div className="text-xs text-on-surface-muted">{ago(i.openedAt)}</div></td>
                <td className="text-on-surface-muted">{(i.closedBy || i.resolvedBy || i.ackBy)?.enrollmentId || '—'}</td>
                <td><a className="text-primary text-sm font-medium hover:underline" href={href(`/incidents/${i.incidentId}`)}>View</a></td>
              </tr>))}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
