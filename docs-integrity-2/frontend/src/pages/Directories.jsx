import { useState } from 'react';
import { api } from '../api';
import { useAuth, useData, useToast } from '../state';
import { useI18n } from '../i18n';
import { Alert, Button, Card, Drawer, EmptyState, ErrorBox, Field, Icon, Input, Mono, PageHeader, Select, Spinner, Switch, Tag } from '../ui';
import { href } from '../router';
import { runJob } from '../jobs';

function DirectoryForm({ dir, onClose, onSaved }) {
  const toast = useToast();
  const { t } = useI18n();
  const presets = [
    ['*/1 * * * *', t('cron.everyMin')],
    ['*/5 * * * *', t('cron.everyNMin', { n: 5 })],
    ['*/15 * * * *', t('cron.everyNMin', { n: 15 })],
    ['0 * * * *', t('cron.everyHour')],
    ['0 2 * * *', t('cron.dailyAt', { time: '02:00' })],
    ['custom', t('cron.custom') + '…']
  ];
  const editing = !!dir;
  const [name, setName] = useState(dir?.name || '');
  const [path, setPath] = useState(dir?.path || '');
  const [preset, setPreset] = useState(dir ? (presets.some((p) => p[0] === dir.scanCron) ? dir.scanCron : 'custom') : '*/5 * * * *');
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
      toast.success(editing ? t('dir.updated') : t('dir.added'), t('dir.writtenLedger'));
      onSaved();
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return (
    <Drawer title={editing ? t('dir.editTitle', { id: dir.dirId }) : t('dir.addTitle')} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!name || (!editing && !path)} onClick={save}>{editing ? t('common.saveChanges') : t('dir.saveDir')}</Button></>}>
      <div className="space-y-5">
        {error && <ErrorBox error={error} />}
        <Field label={t('dir.name')} required><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('dir.namePlaceholder')} /></Field>
        <Field label={t('dir.path')} required hint={editing ? t('dir.pathHintEdit') : t('dir.pathHintAdd')}>
          <Input value={path} disabled={editing} onChange={(e) => setPath(e.target.value)} className="font-mono" placeholder="/data/accounting" />
        </Field>
        <Field label={t('dir.schedule')} required>
          <Select value={preset} onChange={(e) => setPreset(e.target.value)}>{presets.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        </Field>
        {preset === 'custom' && <Field label={t('dir.cronExpr')} hint={t('dir.cronHint')}><Input value={cron} onChange={(e) => setCron(e.target.value)} className="font-mono" /></Field>}
        <Field label={t('dir.exclude')} hint={t('dir.excludeHint')}><Input value={exclude} onChange={(e) => setExclude(e.target.value)} className="font-mono" /></Field>
        <div className="flex items-center justify-between"><span className="text-sm font-medium">{t('dir.enableMonitoring')}</span><Switch checked={enabled} onChange={setEnabled} label={t('dir.enableMonitoring')} /></div>
        <Alert tone="info">{t('dir.baselineNotice')}</Alert>
      </div>
    </Drawer>
  );
}

export default function Directories() {
  const { can } = useAuth();
  const { t, ago, cronText } = useI18n();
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
    try { await api.patch(`/directories/${d.dirId}`, { enabled }); reload(); } catch (e) { toast.error(t('dir.updateFail'), e.message); }
  }
  async function scanNow(d) {
    setScanning((s) => ({ ...s, [d.dirId]: true }));
    await runJob(() => api.post(`/directories/${d.dirId}/scans`), toast, { title: t('dir.scanTitle', { id: d.dirId }), t });
    setScanning((s) => ({ ...s, [d.dirId]: false }));
    reload();
  }

  return (
    <>
      <PageHeader title={t('dir.title')} subtitle={t('dir.subtitle')}
        actions={isAdmin && <Button variant="primary" icon="add" onClick={() => setForm({})}>{t('dir.add')}</Button>} />
      <Card pad={false}>
        <div className="flex items-center gap-3 p-4 border-b border-border">
          <div className="relative flex-1 max-w-sm"><Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-muted" /><Input className="pl-10" placeholder={t('dir.searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('dir.searchPlaceholder')} /></div>
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="!w-44" aria-label={t('dir.filterAll')}><option value="all">{t('dir.filterAll')}</option><option value="on">{t('dir.filterOn')}</option><option value="off">{t('dir.filterOff')}</option></Select>
        </div>
        {items.length === 0 ? <EmptyState icon="folder_off" title={data.items.length ? t('dir.noMatch') : t('dash.noDirsTitle')} action={isAdmin && !data.items.length && <Button variant="primary" icon="add" onClick={() => setForm({})}>{t('dir.addFirst')}</Button>}>{data.items.length ? t('dir.noMatchDesc') : t('dir.addFirstDesc')}</EmptyState> : (
          <div className="overflow-x-auto"><table className="grid-table">
            <thead><tr><th>{t('dir.thId')}</th><th>{t('dir.thName')}</th><th>{t('dir.thPath')}</th><th>{t('dir.thSchedule')}</th><th>{t('dir.thBaseline')}</th><th>{t('dir.thLastScan')}</th>{isAdmin && <th>{t('dir.thMonitoring')}</th>}<th>{t('dir.thActions')}</th></tr></thead>
            <tbody>{items.map((d) => (
              <tr key={d.dirId}>
                <td><Mono>{d.dirId}</Mono></td>
                <td className="font-medium">{d.name}</td>
                <td><Mono className="text-on-surface-muted">{d.path}</Mono></td>
                <td><div>{cronText(d.scanCron)}</div><Mono className="text-on-surface-muted">{d.scanCron}</Mono></td>
                <td>{d.activeBaselineVersion ? <span className="font-medium">v{d.activeBaselineVersion}</span> : <Tag kind={d.pendingBaselineVersion ? 'PROPOSED' : 'NO_BASELINE'} small />}</td>
                <td>{d.lastScan ? <div className="space-y-1"><Tag kind={d.lastScan.verdict} small /><div className="text-xs text-on-surface-muted">{ago(d.lastScan.startedAt)}</div></div> : <span className="text-on-surface-muted">{t('common.never')}</span>}</td>
                {isAdmin && <td><Switch checked={d.enabled} onChange={(v) => toggle(d, v)} label={`${t('dir.thMonitoring')}: ${d.name}`} /></td>}
                <td><div className="flex items-center gap-1.5">
                  {isAdmin && <Button size="sm" icon="play_arrow" loading={scanning[d.dirId]} disabled={!d.activeBaselineVersion} title={d.activeBaselineVersion ? t('dir.scanTipOk') : t('dir.scanTipNeed')} onClick={() => scanNow(d)}>{t('dir.scanNow')}</Button>}
                  {isAdmin && <Button size="sm" icon="edit" onClick={() => setForm(d)} aria-label={`${t('common.edit')} ${d.name}`}>{t('common.edit')}</Button>}
                  <a className="inline-flex items-center gap-1 text-primary text-[13px] font-medium px-2 py-1.5 hover:underline" href={href(`/directories/${d.dirId}/baselines`)}>{t('nav.baselines')}</a>
                </div></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      {form && <DirectoryForm dir={form.dirId ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </>
  );
}
