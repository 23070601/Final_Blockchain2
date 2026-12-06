const dtf = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const tf = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export const fmtDate = (iso) => (iso ? dtf.format(new Date(iso)) : '—');
export const fmtTime = (iso) => (iso ? tf.format(new Date(iso)) : '—');
export function ago(iso) {
  if (!iso) return '—';
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
export const fmtDuration = (ms) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const fmtBytes = (n) => {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
};
export const shortHash = (h, a = 8, b = 6) => (h ? (h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h) : '—');
export const cronText = (c) => {
  const m = /^\*\/(\d+) \* \* \* \*$/.exec(c || '');
  if (m) return m[1] === '1' ? 'Every minute' : `Every ${m[1]} minutes`;
  if (c === '0 * * * *') return 'Every hour';
  if (/^\d+ \d+ \* \* \*$/.test(c || '')) { const [mi, h] = c.split(' '); return `Daily at ${h.padStart(2, '0')}:${mi.padStart(2, '0')}`; }
  return 'Custom schedule';
};
export const ROLE_LABEL = { ADMIN: 'Security Administrator', AUDITOR: 'Auditor' };
export const ORG_LABEL = { ADMIN: 'Security Org', AUDITOR: 'Audit Org' };
