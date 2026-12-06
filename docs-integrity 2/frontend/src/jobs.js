import { api } from './api';

/** Run a background job started by the API and report the outcome with a toast. Returns the finished job. */
export async function runJob(start, toast, { title, onStep } = {}) {
  let accepted;
  try {
    accepted = await start();
  } catch (e) {
    toast.error(`${title} failed`, e.message);
    return null;
  }
  toast.info(`${title} started`, 'Working in the background…');
  const job = await api.waitJob(accepted.jobId, onStep);
  if (job.status === 'FAILED') {
    toast.error(`${title} failed`, job.error?.message || 'Unknown error');
  } else if (job.kind === 'scan.run') {
    const r = job.result || {};
    if (r.verdict === 'CLEAN') toast.success('Scan clean', 'The directory matches the approved baseline.');
    else if (r.verdict === 'TAMPERED') toast.push({ type: 'critical', title: 'Tampering detected', message: `Incident ${r.incidentId || ''} was opened.`, duration: 10000 });
    else toast.push({ type: 'error', title: 'Scan incomplete', message: r.note || 'Some files could not be read.' });
  } else if (job.kind === 'baseline.propose') {
    toast.success('Baseline proposed', `Version ${job.result.version}: ${job.result.fileCount} files fingerprinted. An auditor must approve it.`);
  }
  return job;
}
