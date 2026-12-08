import { api } from './api';

/** Run a background job started by the API and report the outcome with a toast. Returns the finished job. */
export async function runJob(start, toast, { title, onStep, t } = {}) {
  const tr = t || ((k, v) => {
    const fallback = {
      'job.failedTitle': `${v?.title} failed`,
      'job.startedTitle': `${v?.title} started`,
      'job.working': 'Working in the background…',
      'job.scanCleanTitle': 'Scan clean',
      'job.scanCleanMsg': 'The directory matches the approved baseline.',
      'job.tamperTitle': 'Tampering detected',
      'job.tamperMsg': `Incident ${v?.id || ''} was opened.`,
      'job.incompleteTitle': 'Scan incomplete',
      'job.incompleteMsg': 'Some files could not be read.',
      'job.baselineTitle': 'Baseline proposed',
      'job.baselineMsg': `Version ${v?.version}: ${v?.count} files fingerprinted. An auditor must approve it.`
    };
    return fallback[k] || k;
  });
  let accepted;
  try {
    accepted = await start();
  } catch (e) {
    toast.error(tr('job.failedTitle', { title }), e.message);
    return null;
  }
  toast.info(tr('job.startedTitle', { title }), tr('job.working'));
  const job = await api.waitJob(accepted.jobId, onStep);
  if (job.status === 'FAILED') {
    toast.error(tr('job.failedTitle', { title }), job.error?.message || 'Unknown error');
  } else if (job.kind === 'scan.run') {
    const r = job.result || {};
    if (r.verdict === 'CLEAN') toast.success(tr('job.scanCleanTitle'), tr('job.scanCleanMsg'));
    else if (r.verdict === 'TAMPERED') toast.push({ type: 'critical', title: tr('job.tamperTitle'), message: tr('job.tamperMsg', { id: r.incidentId || '' }), duration: 10000 });
    else toast.push({ type: 'error', title: tr('job.incompleteTitle'), message: r.note || tr('job.incompleteMsg') });
  } else if (job.kind === 'baseline.propose') {
    toast.success(tr('job.baselineTitle'), tr('job.baselineMsg', { version: job.result.version, count: job.result.fileCount }));
  }
  return job;
}
