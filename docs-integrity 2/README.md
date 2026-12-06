# DocGuard Chain — tamper-proof document integrity monitoring on Hyperledger Fabric

Project 5, *Blockchain and Financial Technology*. DocGuard Chain fingerprints every file of a protected directory
(SHA-256, a file-tree hash and a modified-time hash), anchors the fingerprints on a permissioned Hyperledger Fabric
ledger and keeps comparing the live directory with the baseline that an auditor approved. Any silent edit, deletion,
injected file or **timestomp** (content changed, modification time forged) is detected, raised as an incident and
pushed to the browser in real time.

## What is in the box

| Part | Folder | Tech | Status |
|---|---|---|---|
| Fabric network (2 orgs, CA, CouchDB) | `network/` | fabric-samples test-network, Fabric 2.5 | verified on Docker (W1.1) |
| Chaincode `docsapp` | `chaincode/docsapp/` | Node.js, `fabric-contract-api` | verified on the network (W2.1) |
| Daemon Crypto Worker | `daemon/` | Node.js, fabric-gateway, node-cron | verified on the network (W3.1) |
| **Backend API** | `backend/` | Node.js (no web framework), PostgreSQL, SSE | **new**: 6 automated tests |
| **Web console** | `frontend/` | React, Tailwind (design exported from Stitch) | **new**: end-to-end browser test |
| **Docker Compose stack** | `docker-compose.yml` | Postgres, nginx | **new**: written, not yet run |

```
 Protected folder ──► Daemon (hash, diff, schedule) ──► Fabric ledger (Security Org + Audit Org must both endorse)
                                                              │ chaincode events
 Browser ◄── SSE ── Backend API ◄── Block Listener ───────────┘
   (React)            │  JWT + RBAC            │ rebuilds
                      └── PostgreSQL (7 tables, read model) ◄┘  (can be wiped and rebuilt from the ledger)
```

Roles. **Security Administrator** (Org1): directories, propose baselines, run scans, acknowledge and resolve incidents.
**Auditor** (Org2): approve or reject baselines, close incidents, attestation, reports. **Daemon Scanner** (service account):
writes scan results only. The chaincode enforces the same rules from each identity's certificate, so they hold even if the
web application is compromised.

## Quick start A: full demo without Docker or Fabric (2 minutes)

The mock mode runs the **real chaincode and the real Daemon code** in memory, so roles, the two-person rule, schema
checks and hashing behave exactly as on the network. Needs Node.js 22.13+ (built-in SQLite).

```bash
(cd chaincode/docsapp && npm install)          # fabric-contract-api
(cd daemon && npm install)                     # node-cron
(cd frontend && npm install && npm run build)  # or: npm run build:offline
cd backend
npm run dev:mock -- --demo                     # http://127.0.0.1:5000
```
Sign in as **hang.nt / Admin@2026** (Security Administrator) or **lananh.pt / Auditor@2026** (Auditor).
Attack the demo folder at any moment (the scheduler scans every minute, or press *Scan now*):
```bash
node dev/tamper.js data/demo-docs all     # timestomp + injected file + deleted file
node dev/tamper.js data/demo-docs timestomp | modify | touch | add | delete
```

## Quick start B: real Fabric network + Docker Compose

```bash
cd network
./01-prereq-check.sh && ./02-bootstrap-fabric.sh && ./03-network-up.sh
./05-enroll-identities.sh && ./06-deploy-chaincode.sh      # identities land in ../wallet
cd ..
cp .env.example .env     # set JWT_SECRET, POSTGRES_PASSWORD, FABRIC_ORGS_DIR
mkdir -p monitored-data  # put the files to protect here; register them in the UI as /data/...
docker compose up -d --build
```
Open http://localhost:3000. The compose stack joins the `fabric_test` Docker network created by the test network.
Without Docker for the app itself: `cd backend && cp .env.example .env && npm install && npm run migrate && npm start`
and `cd frontend && npm run dev` (UI on :5173, proxies `/api` to :5000).

## Demo script (maps to the slides)

1. **Overview** shows every directory *Intact*, verified against the ledger.
2. Run `tamper.js … all`. Press **Scan now** (or wait a minute): a red *CRITICAL incident* toast and a bell alert appear instantly; Telegram/e-mail if configured.
3. **Scan detail** → Diff Viewer: the coloured tree shows *Modified*, *Added*, *Deleted*; the first file carries the **"modification time forged"** banner.
4. **Incident**: Administrator *acknowledges* and *resolves* with notes; only the **Auditor** can *close* (separation of duties).
5. **Baselines → approvals**: propose a new baseline as Administrator; switch to the Auditor to review the diff against the current baseline and approve. The Administrator's buttons are disabled.
6. Try to cheat: `curl -X POST …/baselines/1/approve` with the admin token returns **403**; calling the chaincode with the admin identity returns `FORBIDDEN_ROLE`; an auditor-role identity of the proposer's own organization returns `FORBIDDEN_SAME_ORG` (see `backend/test/api.test.js`).
7. **Self-healing**: edit the database (`UPDATE scan_runs SET verdict='CLEAN'`), then *POST /api/admin/resync* as Administrator: the ledger overrides the forged rows.
8. **Attestation lookup**: a genuine FTH verifies against the ledger; a one-character change is rejected and the first differing character is highlighted.
9. **Ledger explorer**: blocks, transaction details (function, signer, endorsements, application user) and per-key history.

## Tests

```bash
cd backend && npm test               # 6 tests: full lifecycle, attacks, self-healing, RBAC, SSE, Telegram, outage, block decoder
cd daemon && npm test                # 6 tests (1 skipped when running as root)
cd chaincode/docsapp && npm test
cd tools && npm run test:hash        # 11 hashing cases
# Browser end-to-end (needs: npm i -D playwright && npx playwright install chromium)
cd backend && PORT=5055 DEMO=1 npm run dev:mock &   then   node ../frontend/e2e/ui-flow.cjs
```

## Security notes

* Passwords are hashed with scrypt; JWTs are HS256 with expiry; `alg=none` and tampered tokens are rejected; accounts can be locked with immediate effect; login attempts are throttled.
* The API never returns private keys, mnemonics or password hashes. CORS allows only the configured origins; strict security headers; request size limit; all input validated; CSV exports neutralise spreadsheet-formula injection.
* `ALLOWED_ROOTS` restricts which server folders can be registered. The backend refuses to start with a weak `JWT_SECRET`.
* The browser keeps the JWT in `sessionStorage` (cleared when the tab closes).

## Known limits (be upfront in the report)

* The backend signs ledger transactions with one Fabric identity per role (a custodial wallet), so the ledger shows `admin-hang` / `auditor-lan`; the application user behind each transaction is stored in PostgreSQL (`ledger_events.app_user`) and shown in the explorer.
* The Daemon watches folders on the machine where it runs (mount other hosts into it); there is no multi-agent mode yet.
* Mock mode simulates the ledger in memory. The Fabric Gateway code path, the PostgreSQL adapter and the Compose stack follow the same interfaces but must be exercised on a machine with Docker (checklist in `docs/WORKLOG.md`, entry 4).
* Raw chaincode error texts and Daemon console logs are still Vietnamese; the API wraps them with English messages (original text in `details.rawMessage`).

## Documents

`docs/WORKLOG.md` (what was done and how) · `docs/api/routes.md` (route table generated from the code) · `docs/api/openapi.yaml` (original design contract) · `docs/chaincode-spec.md` · `docs/hash-spec.md` · `docs/README.vi-w1-w3.md` (earlier Vietnamese README with the W1–W3 runbook).
