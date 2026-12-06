import { api } from '../api';
import { useData } from '../state';
import { Card, EmptyState, ErrorBox, Icon, PageHeader, Spinner, Stat, Tag, Mono } from '../ui';
import { ago, fmtDate, shortHash } from '../format';
import { href } from '../router';

function Series({ series }) {
  const max = Math.max(1, ...series.map((s) => s.clean + s.tampered));
  return (
    <div>
      <div className="flex items-end gap-3 h-44 px-1" role="img" aria-label="Scans per day over the last 7 days">
        {series.map((s) => (
          <div key={s.date} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
            <div className="text-xs text-on-surface-muted">{s.clean + s.tampered || ''}</div>
            <div className="w-full max-w-10 flex flex-col justify-end rounded-t overflow-hidden" style={{ height: `${((s.clean + s.tampered) / max) * 100}%`, minHeight: s.clean + s.tampered ? 4 : 0 }}>
              <div className="bg-state-deleted" style={{ flex: s.tampered }} /><div className="bg-status-approved" style={{ flex: s.clean }} />
            </div>
            <div className="text-[11px] text-on-surface-muted">{new Date(s.date).toLocaleDateString('en-GB', { weekday: 'short' })}</div>
          </div>
        ))}
      </div>
      <div className="flex gap-5 mt-3 text-xs text-on-surface-muted"><span className="inline-flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm bg-status-approved" />Clean</span><span className="inline-flex items-center gap-1.5"><i className="w-3 h-3 rounded-sm bg-state-deleted" />Tampering detected</span></div>
    </div>
  );
}

export default function Dashboard() {
  const { data, error, loading, reload } = useData(() => api.get('/dashboard'), [], ['scan.completed', 'incident.opened', 'incident.updated', 'baseline.proposed', 'baseline.approved', 'baseline.rejected', 'directory.updated', 'resync.completed']);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const { kpis, directories, series, incidents, activity } = data;
  return (
    <>
      <PageHeader title="Overview" subtitle="Live integrity status of every monitored directory, verified against the ledger." />
      <div className="grid grid-cols-4 gap-4 mb-6">
        <Stat label="Monitored directories" value={kpis.directories} icon="folder_managed" hint={`${kpis.activeDirectories} active`} />
        <Stat label="Scans today" value={kpis.scansToday} icon="radar" tone="accent" />
        <Stat label="Open incidents" value={kpis.openIncidents} icon="report" tone={kpis.openIncidents ? 'danger' : 'ok'} hint={kpis.incidentCounts.OPEN ? `${kpis.incidentCounts.OPEN} new` : 'none new'} />
        <Stat label="Baselines awaiting approval" value={kpis.pendingBaselines} icon="hourglass_top" tone={kpis.pendingBaselines ? 'warn' : 'ok'} />
      </div>
      <div className="grid grid-cols-5 gap-6 mb-6">
        <Card className="col-span-3" title="Integrity status" subtitle="Latest scan result per directory" pad={false}>
          {directories.length === 0 ? <EmptyState icon="folder_off" title="No directories yet">Add a directory to start monitoring.</EmptyState> : (
            <ul>{directories.map((d) => (
              <li key={d.dirId} className="flex items-center gap-4 px-5 py-4 border-b border-border last:border-0">
                <div className={`w-1.5 self-stretch rounded ${d.integrity === 'TAMPERED' ? 'bg-state-deleted' : d.integrity === 'INTACT' ? 'bg-status-approved' : 'bg-border-strong'}`} />
                <div className="flex-1 min-w-0"><div className="font-semibold truncate">{d.name}</div><Mono className="text-on-surface-muted">{d.dirId} · {d.path}</Mono></div>
                <div className="text-right text-xs text-on-surface-muted w-28">{d.lastScan ? <>Last scan<br /><span className="text-on-surface">{ago(d.lastScan.startedAt)}</span></> : 'Never scanned'}</div>
                <Tag kind={d.integrity} />
                <a className="text-primary text-sm font-medium hover:underline" href={href(d.lastScan ? `/scans/${d.lastScan.scanId}` : `/directories/${d.dirId}/baselines`)}>Details</a>
              </li>))}</ul>
          )}
        </Card>
        <Card className="col-span-2" title="Scans in the last 7 days"><Series series={series} /></Card>
      </div>
      <div className="grid grid-cols-5 gap-6">
        <Card className="col-span-3" title="Latest incidents" action={<a className="text-primary text-sm font-medium" href={href('/incidents')}>View all</a>} pad={false}>
          {incidents.length === 0 ? <EmptyState icon="verified_user" title="No incidents">Everything matches the approved baselines.</EmptyState> : (
            <table className="grid-table"><thead><tr><th>Incident</th><th>Directory</th><th>Severity</th><th>Status</th><th>Detected</th></tr></thead>
              <tbody>{incidents.map((i) => (
                <tr key={i.incidentId}><td><a className="text-primary font-medium hover:underline" href={href(`/incidents/${i.incidentId}`)}><Mono nowrap>{shortHash(i.incidentId, 14, 8)}</Mono></a></td><td>{i.dirName || i.dirId}</td><td><Tag kind={i.severity} small /></td><td><Tag kind={i.status} small /></td><td className="text-on-surface-muted">{ago(i.openedAt)}</td></tr>))}</tbody></table>
          )}
        </Card>
        <Card className="col-span-2" title="Recent ledger activity" subtitle="Committed blocks">
          {activity.length === 0 ? <p className="text-on-surface-muted">No ledger activity yet.</p> : (
            <ol className="relative border-l-2 border-border ml-2 space-y-5">{activity.map((e) => (
              <li key={e.eventId} className="pl-5 relative"><span className="absolute -left-[7px] top-1 w-3 h-3 rounded-full bg-accent border-2 border-surface" />
                <div className="text-sm font-medium">Block #{e.blockNumber} · {e.function}</div><div className="text-xs text-on-surface-muted">{e.eventName} · {ago(e.txTimestamp)}</div><Mono className="text-on-surface-muted">{shortHash(e.txId, 10, 6)}</Mono></li>))}</ol>
          )}
        </Card>
      </div>
    </>
  );
}
