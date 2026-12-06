'use strict';
const path = require('path');
const { PdfDocument } = require('./pdf');

const FONT = path.resolve(__dirname, '../../fonts/DejaVuSans.ttf');

/** Neutralise spreadsheet formula injection (=, +, -, @, tab, CR) in CSV cells. */
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function scanCsv(scan, findings) {
  const head = ['scan_id', 'dir_id', 'baseline_version', 'scan_started_at', 'verdict', 'path', 'type', 'severity', 'mtime_forged', 'mtime_direction', 'expected_sha256', 'expected_mtime_ms', 'actual_sha256', 'actual_mtime_ms'];
  const rows = findings.map((f) => [
    scan.scanId, scan.dirId, scan.baselineVersion, scan.startedAt, scan.verdict, f.path, f.type, f.severity, f.mtimeForged, f.mtimeDirection || '',
    f.expected ? f.expected.sha256 : '', f.expected ? f.expected.mtimeMs : '', f.actual ? f.actual.sha256 : '', f.actual ? f.actual.mtimeMs : ''
  ]);
  if (!rows.length) rows.push([scan.scanId, scan.dirId, scan.baselineVersion, scan.startedAt, scan.verdict, '', '', '', '', '', '', '', '', '']);
  return '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const NAVY = [31, 58, 95], MUTED = [107, 114, 128], RED = [220, 38, 38], GREEN = [21, 128, 61], BORDER = [229, 231, 235];
const TYPE_COLOR = { MODIFIED: [234, 88, 12], TIMESTOMPED: [124, 58, 237], ADDED: [37, 99, 235], DELETED: [220, 38, 38] };
const TYPE_LABEL = { MODIFIED: 'Modified', TIMESTOMPED: 'Timestomped', ADDED: 'Added', DELETED: 'Deleted' };
const SEV_LABEL = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' };
const short = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—');
const fmt = (iso) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '—');

function scanPdf({ scan, findings, baseline, directory, incident, generatedBy }) {
  const doc = new PdfDocument(FONT, { title: `Integrity scan report ${scan.scanId}` });
  const M = 40, W = doc.W - 2 * M;
  let y = 0;
  const header = () => {
    doc.rect(0, 0, doc.W, 56, NAVY);
    doc.text(M, 28, 'DocGuard Chain', 16, [255, 255, 255]);
    doc.text(M, 45, 'Tamper-proof document integrity monitoring on Hyperledger Fabric', 8.5, [190, 205, 230]);
    y = 84;
  };
  const ensure = (h) => {
    if (y + h > doc.H - 50) { footer(); doc.addPage(); header(); }
  };
  const pageNo = () => doc.pages.length;
  const footer = () => {
    doc.hline(M, M + W, doc.H - 38, BORDER);
    doc.text(M, doc.H - 24, `Generated ${fmt(new Date().toISOString())} by ${generatedBy}. Verify these values against the Fabric ledger.`, 7.5, MUTED);
    const label = `Page ${pageNo()}`;
    doc.text(M + W - doc.width(label, 7.5), doc.H - 24, label, 7.5, MUTED);
  };
  const kv = (k, v, x, w) => {
    doc.text(x, y, k, 8, MUTED);
    const lines = doc.wrap(String(v), 9.5, w);
    lines.forEach((l, i) => doc.text(x, y + 12 + i * 12, l, 9.5));
    return 12 + lines.length * 12;
  };

  header();
  doc.text(M, y, 'Integrity Scan Report', 20, NAVY);
  y += 18;
  doc.text(M, y, scan.scanId, 9, MUTED);
  y += 22;

  const tampered = scan.verdict === 'TAMPERED';
  doc.rect(M, y, W, 34, tampered ? [254, 242, 242] : [220, 252, 231]);
  doc.rect(M, y, 4, 34, tampered ? RED : GREEN);
  doc.text(M + 14, y + 15, tampered ? 'TAMPERING DETECTED' : 'INTEGRITY VERIFIED', 12, tampered ? RED : GREEN);
  doc.text(M + 14, y + 28, tampered ? 'The directory no longer matches the baseline approved on the ledger.' : 'The directory matches the baseline approved on the ledger.', 8.5, [55, 65, 81]);
  y += 54;

  const col = W / 3;
  let h1 = kv('Directory', `${scan.dirId}${directory ? ' — ' + directory.name : ''}`, M, col - 8);
  let h2 = kv('Path', directory ? directory.path : '—', M + col, col - 8);
  let h3 = kv('Baseline', `v${scan.baselineVersion}${baseline ? ' (' + baseline.status + ')' : ''}`, M + 2 * col, col - 8);
  y += Math.max(h1, h2, h3) + 10;
  h1 = kv('Scan started', fmt(scan.startedAt), M, col - 8);
  h2 = kv('Duration', `${(scan.durationMs / 1000).toFixed(1)} s`, M + col, col - 8);
  h3 = kv('Files scanned', String(scan.filesScanned), M + 2 * col, col - 8);
  y += Math.max(h1, h2, h3) + 10;
  h1 = kv('Ledger transaction', scan.txId || '—', M, W - 8);
  y += h1 + 14;

  doc.text(M, y, 'Root hash comparison', 12, NAVY);
  y += 8;
  doc.hline(M, M + W, y, BORDER);
  y += 16;
  const baseFth = baseline ? baseline.ftHash : null, baseMth = baseline ? baseline.mtHash : null;
  const hashRow = (label, expected, actual) => {
    const same = expected && expected === actual;
    doc.text(M, y, label, 9, MUTED);
    doc.text(M + 60, y, `baseline  ${expected || '—'}`, 7.5);
    doc.text(M + 60, y + 11, `this scan  ${actual}`, 7.5);
    const tag = same ? 'MATCH' : 'DIFFERENT';
    doc.text(M + W - doc.width(tag, 8), y + 5, tag, 8, same ? GREEN : RED);
    y += 30;
  };
  hashRow('FTH', baseFth, scan.ftHash);
  hashRow('MTH', baseMth, scan.mtHash);

  doc.text(M, y, 'Summary', 12, NAVY);
  y += 8;
  doc.hline(M, M + W, y, BORDER);
  y += 18;
  const cells = [['Unchanged', scan.summary.unchanged, MUTED], ['Modified', scan.summary.modified, TYPE_COLOR.MODIFIED], ['Timestomped', scan.summary.timestomped, TYPE_COLOR.TIMESTOMPED], ['Added', scan.summary.added, TYPE_COLOR.ADDED], ['Deleted', scan.summary.deleted, TYPE_COLOR.DELETED]];
  cells.forEach(([label, n, c], i) => {
    const x = M + (W / 5) * i;
    doc.text(x, y, String(n), 18, c);
    doc.text(x, y + 14, label, 8.5, MUTED);
  });
  y += 38;
  if (incident) {
    doc.text(M, y, `Incident ${incident.incidentId}: ${SEV_LABEL[incident.severity]} severity, status ${incident.status}`, 9, [55, 65, 81]);
    y += 20;
  }

  doc.text(M, y, `Findings (${findings.length})`, 12, NAVY);
  y += 8;
  doc.hline(M, M + W, y, BORDER);
  y += 16;
  const cx = [M, M + 72, M + 132];
  const tableHead = () => {
    doc.rect(M, y - 11, W, 16, [243, 244, 246]);
    doc.text(cx[0] + 4, y, 'Type', 8, MUTED);
    doc.text(cx[1], y, 'Severity', 8, MUTED);
    doc.text(cx[2], y, 'Path and hashes', 8, MUTED);
    y += 16;
  };
  if (!findings.length) {
    doc.text(M, y, 'No differences from the approved baseline.', 9.5, MUTED);
    y += 16;
  } else {
    tableHead();
    for (const f of findings) {
      const pathLines = doc.wrap(f.path, 9, M + W - cx[2] - 4);
      const detail = `expected ${short(f.expected && f.expected.sha256)}   actual ${short(f.actual && f.actual.sha256)}${f.mtimeForged ? '   mtime forged' : f.mtimeDirection ? '   mtime ' + f.mtimeDirection.toLowerCase() : ''}`;
      const rowH = pathLines.length * 12 + 14;
      if (y + rowH > doc.H - 50) { footer(); doc.addPage(); header(); tableHead(); }
      doc.text(cx[0] + 4, y, TYPE_LABEL[f.type], 8.5, TYPE_COLOR[f.type]);
      doc.text(cx[1], y, SEV_LABEL[f.severity], 8.5, f.severity === 'CRITICAL' ? RED : [55, 65, 81]);
      pathLines.forEach((l, i) => doc.text(cx[2], y + i * 12, l, 9));
      doc.text(cx[2], y + pathLines.length * 12, detail, 7, MUTED);
      y += rowH;
      doc.hline(M, M + W, y - 8, BORDER, 0.3);
    }
  }
  footer();
  return doc.build();
}

module.exports = { scanCsv, scanPdf, csvCell };
