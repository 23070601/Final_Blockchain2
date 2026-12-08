const { chromium } = require('playwright');
const { execSync } = require('child_process');
// Usage: cd backend && PORT=5055 DEMO=1 npm run dev:mock   then   node ../frontend/e2e/ui-flow.cjs  (needs: npm i -D playwright)
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5055';
const errors = [];
(async () => {
  const browser = await chromium.launch();
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/fonts\.g|ERR_INTERNET|Failed to load resource: net::ERR/.test(m.text()) && errors.push('console: ' + m.text()));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/api/')) errors.push(`HTTP ${r.status()} ${r.url().replace(BASE, '')}`); }); return p; };
  const SHOTS = process.env.SHOT_DIR || '/tmp/ui-shots';
  require('fs').mkdirSync(SHOTS, { recursive: true });
  const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png` });
  const login = async (p, u, pw) => { await p.goto(BASE + '/#/login'); await p.fill('input[autocomplete=username]', u); await p.fill('input[autocomplete=current-password]', pw); await p.click('button[type=submit]'); await p.waitForSelector('text=Overview', { timeout: 8000 }); };

  const admin = await mk();
  await admin.goto(BASE + '/#/login'); await shot(admin, '01-login');
  await login(admin, 'hang.nt', 'Admin@2026');
  await admin.waitForSelector('text=Integrity status'); await admin.waitForTimeout(500); await shot(admin, '02-dashboard');

  // attack the demo folder, then scan from the UI
  console.log(execSync('node dev/tamper.js data/demo-docs all', { cwd: require('path').resolve(__dirname, '../../backend') }).toString().trim());
  await admin.goto(BASE + '/#/directories'); await admin.waitForSelector('text=Accounting records 2026'); await shot(admin, '03-directories');
  await admin.click('button:has-text("Scan now")');
  await admin.waitForSelector('text=Tampering detected', { timeout: 15000 }); await admin.waitForTimeout(600); await shot(admin, '04-scan-toast');

  await admin.goto(BASE + '/#/scans'); await admin.waitForSelector('tbody tr'); await shot(admin, '05-scans');
  await admin.click('tbody tr:first-child a'); await admin.waitForSelector('text=Directory tree'); await admin.waitForTimeout(500);
  await admin.click('text=2026-q1.csv, text=supply-agreement.txt').catch(() => {});
  await admin.click('button:has-text("supply-agreement.txt")'); await admin.waitForSelector('text=Modification time forged'); await shot(admin, '06-scan-detail-diff');

  await admin.goto(BASE + '/#/incidents'); await admin.waitForSelector('tbody tr'); await shot(admin, '07-incidents');
  await admin.click('tbody tr a'); await admin.waitForSelector('text=Acknowledge incident'); await shot(admin, '08-incident-detail');
  await admin.click('button:has-text("Acknowledge incident")'); await admin.waitForSelector('text=Mark as resolved');
  await admin.fill('textarea', 'Restored files from backup and rotated credentials'); await admin.click('button:has-text("Mark as resolved")'); await admin.waitForSelector('text=Waiting for an Auditor');
  await shot(admin, '09-incident-resolved');

  // propose a new baseline as admin
  await admin.goto(BASE + '/#/directories/DIR-0001/baselines'); await admin.waitForSelector('text=Propose new baseline');
  await admin.click('button:has-text("Propose new baseline")'); await admin.click('button:has-text("Capture and propose")');
  await admin.waitForSelector('text=waiting for an auditor', { timeout: 15000 }); await shot(admin, '10-baseline-proposed');
  await admin.goto(BASE + '/#/baselines'); await admin.waitForSelector('text=Baseline approvals'); await admin.waitForSelector('text=Approval queue'); await shot(admin, '11-approvals-admin-locked');

  // auditor: approve, close incident, attestation
  const aud = await mk();
  await login(aud, 'lananh.pt', 'Auditor@2026');
  await aud.goto(BASE + '/#/baselines'); await aud.waitForSelector('text=Approval queue');
  await aud.click('text=Show file list'); await aud.waitForTimeout(500); await shot(aud, '12-approvals-auditor');
  await aud.click('button:has-text("Approve")'); await aud.click('button:has-text("Approve and write to ledger")'); await aud.waitForSelector('text=approved', { timeout: 10000 }); await aud.waitForTimeout(400); await shot(aud, '13-approved');
  await aud.goto(BASE + '/#/incidents'); await aud.click('tbody tr a'); await aud.waitForSelector('text=Close incident'); await aud.click('button:has-text("Close incident")'); await aud.waitForSelector('text=This incident is closed'); await shot(aud, '14-incident-closed');
  await aud.goto(BASE + '/#/attestation'); await aud.waitForSelector('text=Verify against the ledger'); await aud.fill('input.font-mono', 'a'.repeat(64)); await aud.click('button:has-text("Verify against the ledger")'); await aud.waitForSelector('text=Mismatch'); await shot(aud, '15-attestation-fail');
  await aud.fill('input.font-mono', ''); await aud.click('button:has-text("Verify against the ledger")'); await aud.waitForSelector('text=Verified:'); await shot(aud, '16-attestation-ok');
  await aud.goto(BASE + '/#/ledger'); await aud.waitForSelector('text=Chain height'); await aud.waitForTimeout(600); await aud.click('tbody tr:first-child'); await aud.waitForTimeout(300); await shot(aud, '17-ledger');
  await aud.click('tbody tr.bg-surface-subtle button'); await aud.waitForSelector('text=Endorsements'); await shot(aud, '18-ledger-tx');
  // auditor must not see user management
  const vis = await aud.locator('text=User management').count(); console.log('auditor sees Users menu:', vis > 0);

  await admin.goto(BASE + '/#/users'); await admin.waitForSelector('text=Daemon Scanner'); await admin.click('text=Permission matrix').catch(() => {}); await admin.click('button:has-text("Show")'); await shot(admin, '19-users');
  await admin.goto(BASE + '/#/dashboard'); await admin.waitForTimeout(800); await shot(admin, '20-dashboard-after');
  console.log('UI errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e.message.split('\n')[0]); console.log('UI errors so far:', errors); process.exit(1); });
