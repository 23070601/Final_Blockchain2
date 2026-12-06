'use strict';
/** Prints the real route table (method, path, allowed roles) as Markdown: node dev/list-routes.js > ../docs/api/routes.md */
const { createApp } = require('../src/app');
const noop = {};
const { router } = createApp({ cfg: { corsOrigins: [] }, db: noop, hub: noop, ledger: noop, daemon: noop, projector: { appUsers: new Map() }, notifier: noop, jobs: noop });
const rows = router.routes.map((r) => ({ method: r.method, path: r.re.source }));
const names = router.routes.map((r, i) => {
  let p = r.re.source.replace(/\\\//g, '/').replace(/^\^/, '').replace(/\/\?\$$/, '');
  r.keys.forEach((k) => { p = p.replace('([^/]+)', `:${k}`); });
  const access = r.public ? 'public' : r.queryToken ? 'any signed-in user (token in query)' : r.roles ? r.roles.join(', ') : 'any signed-in user';
  return `| ${r.method} | \`${p}\` | ${access} |`;
});
console.log('# DocGuard Chain REST API: route table\n\nGenerated from the running router (`node dev/list-routes.js`), so it always matches the code.\nEvery route except the public ones needs `Authorization: Bearer <JWT>`. List endpoints return `{ items, ... }`. Errors are `{ code, message, details }`.\nLong tasks (propose baseline, run scan) return `202 { jobId }`; poll `GET /api/jobs/:jobId` or listen to `job.done` / `job.failed` on `/api/events`.\n');
console.log('| Method | Path | Allowed |\n|---|---|---|');
console.log(names.join('\n'));
console.log(`\n${rows.length} routes.`);
