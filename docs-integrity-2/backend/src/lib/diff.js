'use strict';
/**
 * Helpers that work on baseline entries and on-chain findings (no disk access).
 * - compareEntries: baseline-vs-baseline comparison used on the approval screen
 * - buildDiffTree: coloured folder tree for the Diff Viewer
 */

const SEVERITY_ORDER = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
// "Worst state" order used to roll a folder's state up from its children
const STATE_RANK = { UNCHANGED: 0, TIMESTOMPED: 1, ADDED: 2, MODIFIED: 3, DELETED: 4 };

function compareEntries(baseEntries, newEntries) {
  const b = new Map(baseEntries.map((e) => [e.path, e]));
  const n = new Map(newEntries.map((e) => [e.path, e]));
  const out = { added: 0, deleted: 0, modified: 0, timestomped: 0, unchanged: 0 };
  for (const [p, e] of n) {
    const o = b.get(p);
    if (!o) out.added += 1;
    else if (o.sha256 !== e.sha256) out.modified += 1;
    else if (o.mth !== e.mth) out.timestomped += 1;
    else out.unchanged += 1;
  }
  for (const p of b.keys()) if (!n.has(p)) out.deleted += 1;
  return out;
}

function newDir(name) {
  return { name, kind: 'dir', state: 'UNCHANGED', children: [] };
}

/**
 * Build a tree from baseline entries plus findings.
 * Files that are in the baseline and have no finding are UNCHANGED; ADDED files come from findings only.
 */
function buildDiffTree(baselineEntries, findings, rootName = '/') {
  const byPath = new Map(findings.map((f) => [f.path, f]));
  const root = newDir(rootName);
  const place = (filePath, state, extra = {}) => {
    const parts = filePath.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.children.find((c) => c.kind === 'dir' && c.name === part);
      if (!next) {
        next = newDir(part);
        node.children.push(next);
      }
      node = next;
    }
    node.children.push({ name: parts[parts.length - 1], kind: 'file', path: filePath, state, ...extra });
  };
  for (const e of baselineEntries) {
    const f = byPath.get(e.path);
    place(e.path, f ? f.type : 'UNCHANGED', f ? { severity: f.severity, mtimeForged: f.mtimeForged, mtimeDirection: f.mtimeDirection, expected: f.expected, actual: f.actual } : { expected: { sha256: e.sha256, mtimeMs: e.mtimeMs }, actual: { sha256: e.sha256, mtimeMs: e.mtimeMs } });
  }
  const known = new Set(baselineEntries.map((e) => e.path));
  for (const f of findings) {
    if (!known.has(f.path)) place(f.path, f.type, { severity: f.severity, mtimeForged: f.mtimeForged, mtimeDirection: f.mtimeDirection, expected: f.expected, actual: f.actual });
  }
  const finish = (node) => {
    if (node.kind === 'file') return node.state;
    node.children.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
    let worst = 'UNCHANGED';
    for (const c of node.children) {
      const s = finish(c);
      if (STATE_RANK[s] > STATE_RANK[worst]) worst = s;
    }
    node.state = worst;
    return worst;
  };
  finish(root);
  return root;
}

const maxSeverity = (list) => list.reduce((m, s) => (SEVERITY_ORDER.indexOf(s) > SEVERITY_ORDER.indexOf(m) ? s : m), 'LOW');

module.exports = { compareEntries, buildDiffTree, maxSeverity, SEVERITY_ORDER };
