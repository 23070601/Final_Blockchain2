# DocGuard Chain REST API: route table

Generated from the running router (`node dev/list-routes.js`), so it always matches the code.
Every route except the public ones needs `Authorization: Bearer <JWT>`. List endpoints return `{ items, ... }`. Errors are `{ code, message, details }`.
Long tasks (propose baseline, run scan) return `202 { jobId }`; poll `GET /api/jobs/:jobId` or listen to `job.done` / `job.failed` on `/api/events`.

| Method | Path | Allowed |
|---|---|---|
| POST | `/api/auth/login` | public |
| GET | `/api/auth/me` | any signed-in user |
| GET | `/api/users` | ADMIN |
| POST | `/api/users` | ADMIN |
| PATCH | `/api/users/:userId` | ADMIN |
| POST | `/api/users/:userId/reset-password` | ADMIN |
| GET | `/api/directories` | any signed-in user |
| GET | `/api/directories/:dirId` | any signed-in user |
| POST | `/api/directories` | ADMIN |
| PATCH | `/api/directories/:dirId` | ADMIN |
| GET | `/api/directories/:dirId/baselines` | any signed-in user |
| GET | `/api/baselines/pending` | any signed-in user |
| POST | `/api/directories/:dirId/baselines` | ADMIN |
| GET | `/api/directories/:dirId/baselines/:version` | any signed-in user |
| POST | `/api/directories/:dirId/baselines/:version/approve` | AUDITOR |
| POST | `/api/directories/:dirId/baselines/:version/reject` | AUDITOR |
| GET | `/api/scans` | any signed-in user |
| GET | `/api/directories/:dirId/scans` | any signed-in user |
| POST | `/api/directories/:dirId/scans` | ADMIN |
| GET | `/api/scans/:scanId` | any signed-in user |
| GET | `/api/scans/:scanId/diff` | any signed-in user |
| GET | `/api/reports/scans/:scanId` | any signed-in user |
| GET | `/api/jobs/:jobId` | any signed-in user |
| GET | `/api/incidents` | any signed-in user |
| GET | `/api/incidents/:incidentId` | any signed-in user |
| POST | `/api/incidents/:incidentId/acknowledge` | ADMIN |
| POST | `/api/incidents/:incidentId/resolve` | ADMIN |
| POST | `/api/incidents/:incidentId/close` | AUDITOR |
| GET | `/api/ledger/summary` | any signed-in user |
| GET | `/api/ledger/blocks` | any signed-in user |
| GET | `/api/ledger/transactions/:txId` | any signed-in user |
| GET | `/api/ledger/history/:key` | any signed-in user |
| GET | `/api/ledger/events` | any signed-in user |
| GET | `/api/attestations/:dirId` | any signed-in user |
| GET | `/api/health` | public |
| GET | `/api/events` | any signed-in user (token in query) |
| GET | `/api/dashboard` | any signed-in user |
| GET | `/api/admin/status` | ADMIN |
| POST | `/api/admin/resync` | ADMIN |
| POST | `/api/admin/daemon/sync` | ADMIN |

40 routes.
