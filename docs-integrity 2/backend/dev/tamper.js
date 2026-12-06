'use strict';
/**
 * Attack simulator for demos. Usage: node dev/tamper.js <docs-dir> <scenario>
 *   modify      change one byte of a file (mtime changes naturally)
 *   timestomp   change content, then roll the modification time back to what it was (classic anti-forensics)
 *   touch       only change a file's modification time (content intact)
 *   add         drop an unknown file
 *   delete      remove a file
 *   all         timestomp + add + delete
 */
const fs = require('fs');
const path = require('path');

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else if (e.isFile()) out.push(p);
  }
  return out.sort();
}

function run(dir, scenario) {
  const files = listFiles(dir);
  if (!files.length) throw new Error(`No files in ${dir}`);
  const target = files[0];
  const st = fs.statSync(target);
  const actions = {
    modify() { fs.appendFileSync(target, ' '); return `Modified ${target}`; },
    timestomp() { fs.appendFileSync(target, ' tampered'); fs.utimesSync(target, st.atime, st.mtime); return `Changed content of ${target} and restored its old modification time`; },
    touch() { const t = new Date(st.mtimeMs - 86400000); fs.utimesSync(target, t, t); return `Moved the modification time of ${target} back by one day`; },
    add() { const f = path.join(dir, 'backdoor.txt'); fs.writeFileSync(f, 'unauthorized'); return `Added ${f}`; },
    delete() { const t = files[files.length - 1]; fs.unlinkSync(t); return `Deleted ${t}`; }
  };
  if (scenario === 'all') return ['timestomp', 'add', 'delete'].map((s) => actions[s]());
  if (!actions[scenario]) throw new Error(`Unknown scenario "${scenario}". Use: modify | timestomp | touch | add | delete | all`);
  return [actions[scenario]()];
}

if (require.main === module) {
  try {
    const [dir, scenario] = process.argv.slice(2);
    if (!dir || !scenario) throw new Error('Usage: node dev/tamper.js <docs-dir> <modify|timestomp|touch|add|delete|all>');
    run(path.resolve(dir), scenario).forEach((m) => console.log('[tamper]', m));
  } catch (e) {
    console.error('[tamper]', e.message);
    process.exit(1);
  }
}

module.exports = { run };
