import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { Alert, Button, Card, Drawer, EmptyState, ErrorBox, Field, Icon, Input, Mono, PageHeader, Select, Spinner, Switch, Tag } from '../ui';
import { ago, cronText } from '../format';
import { href } from '../router';
import { runJob } from '../jobs';

const PRESETS = [['*/1 * * * *', 'Every minute'], ['*/5 * * * *', 'Every 5 minutes'], ['*/15 * * * *', 'Every 15 minutes'], ['0 * * * *', 'Every hour'], ['0 2 * * *', 'Daily at 02:00'], ['custom', 'Custom cron…']];

function DirectoryForm({ dir, onClose, onSaved }) {
  const toast = useToast();
  const editing = !!dir;
  const [name, setName] = useState(dir?.name || '');
  const [path, setPath] = useState(dir?.path || '');
  const [preset, setPreset] = useState(dir ? (PRESETS.some((p) => p[0] === dir.scanCron) ? dir.scanCron : 'custom') : '*/5 * * * *');
  const [cron, setCron] = useState(dir?.scanCron || '*/5 * * * *');
  const [exclude, setExclude] = useState((dir?.excludePatterns || ['*.tmp']).join(', '));
  const [enabled, setEnabled] = useState(dir ? dir.enabled : true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setBusy(true); setError(null);
    const scanCron = preset === 'custom' ? cron.trim() : preset;
    const excludePatterns = exclude.split(',').map((s) => s.trim()).filter(Boolean);
    try {
      if (editing) await api.patch(`/directories/${dir.dirId}`, { name, scanCron, excludePatterns, enabled });
      else await api.post('/directories', { name, path, scanCron, excludePatterns, enabled });
      toast.success(editing ? 'Directory updated' : 'Directory added', 'The change was written to the ledger.');
      onSaved();
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return (
    <Drawer title={editing ? `Edit ${dir.dirId}` : 'Add monitored directory'} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name || (!editing && !path)} onClick={save}>{editing ? 'Save changes' : 'Save directory'}</Button></>}>
      <div className="space-y-5">
        {error && <ErrorBox error={error} />}
        <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Accounting records 2026" /></Field>
        <Field label="Server path" required hint={editing ? 'The monitored path cannot be changed after creation.' : 'Absolute path on the scanner host, e.g. /data/accounting'}>
          <Input value={path} disabled={editing} onChange={(e) => setPath(e.target.value)} className="font-mono" placeholder="/data/accounting" />
        </Field>
        <Field label="Scan schedule" required>
          <Select value={preset} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        </Field>
        {preset === 'custom' && <Field label="Cron expression" hint="Five fields: minute hour day month weekday"><Input value={cron} onChange={(e) => setCron(e.target.value)} className="font-mono" /></Field>}
        <Field label="Exclude patterns" hint="Comma separated, e.g. *.tmp, ~$*"><Input value={exclude} onChange={(e) => setExclude(e.target.value)} className="font-mono" /></Field>
        <div className="flex items-center justify-between"><span className="text-sm font-medium">Enable monitoring</span><Switch checked={enabled} onChange={setEnabled} label="Enable monitoring" /></div>
        <Alert tone="info">A directory needs a baseline approved by an auditor before scans become meaningful.</Alert>
      </div>
    </Drawer>
  );
}

export default function Directories() {
  const { can } = useAuth();
  const toast = useToast();
  const isAdmin = can('ADMIN');
  const { data, error, loading, reload } = useData(() => api.get('/directories'), [], ['directory.updated', 'scan.completed', 'baseline.approved', 'baseline.proposed', 'baseline.rejected', 'resync.completed']);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [form, setForm] = useState(null);
  const [scanning, setScanning] = useState({});

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const items = data.items.filter((d) => (filter === 'all' || String(d.enabled) === (filter === 'on' ? 'true' : 'false')) && (`${d.name} ${d.path} ${d.dirId}`.toLowerCase().includes(q.toLowerCase())));

  async function toggle(d, enabled) {
    try { await api.patch(`/directories/${d.dirId}`, { enabled }); reload(); } catch (e) { toast.error('Could not update', e.message); }
  }
  async function scanNow(d) {
    setScanning((s) => ({ ...s, [d.dirId]: true }));
    await runJob(() => api.post(`/directories/${d.dirId}/scans`), toast, { title: `Scan of ${d.dirId}` });
    setScanning((s) => ({ ...s, [d.dirId]: false }));
    reload();
  }

  return (
    <>
      <PageHeader title="Monitored directories" subtitle="Folders fingerprinted on a schedule and compared with the baseline approved on the ledger."
        actions={isAdmin && <Button variant="primary" icon="add" onClick={() => setForm({})}>Add directory</Button>} />
      <Card pad={false}>
        <div className="flex items-center gap-3 p-4 border-b border-border">
          <div className="relative flex-1 max-w-sm"><Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-muted" /><Input className="pl-10" placeholder="Search by name, path or ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search directories" /></div>
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-44" aria-label="Filter by status"><option value="all">All directories</option><option value="on">Monitoring on</option><option value="off">Monitoring off</option></Select>
        </div>
        {items.length === 0 ? <EmptyState icon="folder_off" title={data.items.length ? 'No matching directories' : 'No directories yet'} action={isAdmin && !data.items.length && <Button variant="primary" icon="add" onClick={() => setForm({})}>Add your first directory</Button>}>{data.items.length ? 'Try a different search.' : 'Add a folder to start protecting its contents.'}</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table">
            <thead><tr><th>ID</th><th>Name</th><th>Path</th><th>Schedule</th><th>Baseline</th><th>Last scan</th>{isAdmin && <th>Monitoring</th>}<th>Actions</th></tr></thead>
            <tbody>{items.map((d) => (
              <tr key={d.dirId}>
                <td><Mono>{d.dirId}</Mono></td>
                <td className="font-medium">{d.name}</td>
                <td><Mono className="text-on-surface-muted">{d.path}</Mono></td>
                <td><div>{cronText(d.scanCron)}</div><Mono className="text-on-surface-muted">{d.scanCron}</Mono></td>
                <td>{d.activeBaselineVersion ? <span className="font-medium">v{d.activeBaselineVersion}</span> : <Tag kind={d.pendingBaselineVersion ? 'PROPOSED' : 'NO_BASELINE'} small />}</td>
                <td>{d.lastScan ? <div className="space-y-1"><Tag kind={d.lastScan.verdict} small /><div className="text-xs text-on-surface-muted">{ago(d.lastScan.startedAt)}</div></div> : <span className="text-on-surface-muted">Never</span>}</td>
                {isAdmin && <td><Switch checked={d.enabled} onChange={(v) => toggle(d, v)} label={`Monitoring for ${d.name}`} /></td>}
                <td><div className="flex items-center gap-1.5">
                  {isAdmin && <Button size="sm" icon="play_arrow" loading={scanning[d.dirId]} disabled={!d.activeBaselineVersion} title={d.activeBaselineVersion ? 'Run a scan now' : 'Needs an approved baseline first'} onClick={() => scanNow(d)}>Scan now</Button>}
                  {isAdmin && <Button size="sm" icon="edit" onClick={() => setForm(d)} aria-label={`Edit ${d.name}`}>Edit</Button>}
                  <a className="inline-flex items-center gap-1 text-primary text-[13px] font-medium px-2 py-1.5 hover:underline" href={href(`/directories/${d.dirId}/baselines`)}>Baselines</a>
                </div></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      {form && <DirectoryForm dir={form.dirId ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </>
  );
}
