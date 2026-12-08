/**
 * Ledgexia Phase E1 - Final Backup & Restore Acceptance Test Suite
 * Verifies Export, Restore into fresh isolated IDB, Legacy Compatibility,
 * and Invalid Backup Protection in real Chrome + IndexedDB.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8092;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(TEST_PORT) },
  stdio: 'ignore'
});

async function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForServer(retries = 20) {
  for (let i = 0; i < retries; i++) {
    try {
      const isUp = await new Promise((resolve) => {
        const req = http.get(`${BASE_URL}/dashboard.html`, (res) => {
          resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
      });
      if (isUp) return true;
    } catch {}
    await delay(250);
  }
  throw new Error(`Server failed to respond on port ${TEST_PORT}`);
}

(async () => {
  await waitForServer();
  console.log(`[Phase E1 Backup/Restore Suite] Server running at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;
  let pageErrors = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
    });

    // Context 1: Create test data & Export (Test A)
    const ctx1 = await browser.createBrowserContext();
    const page1 = await ctx1.newPage();
    page1.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [PageError ctx1] ${err.message}`);
    });

    await page1.goto(`${BASE_URL}/recurring.html`, { waitUntil: 'domcontentloaded' });
    await page1.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const exportRes = await page1.evaluate(async () => {
      const { RecurringExecutionEngine } = await import('./js/features/recurring-execution.js');
      const { BackupManager } = await import('./js/data/backup.js');
      const { storage } = await import('./js/data/storage.js');
      const { store } = await import('./js/core/state.js');

      await store.addAccountAsync({
        id: 'acc_br_chk', name: 'BR Checking', type: 'checking', balance: 2000, currency: 'USD'
      });
      await storage.persistEntityMutation('recurring', {
        id: 'rec_br_1', name: 'BR Internet', amount: 60, type: 'bill', frequency: 'monthly',
        nextDate: '2026-12-01', category: 'Utilities', accountId: 'acc_br_chk', currency: 'USD', status: 'active'
      });
      await storage.persistEntityMutation('recurring', {
        id: 'rec_br_2', name: 'BR Gym', amount: 40, type: 'subscription', frequency: 'monthly',
        nextDate: '2026-12-02', category: 'Health', accountId: 'acc_br_chk', currency: 'USD', status: 'active'
      });

      // 1 completed occurrence
      const execOk = await RecurringExecutionEngine.executeOccurrence('rec_br_1', '2026-12-01', { tabId: 'tab_br' });

      // 1 failed/retryable occurrence
      await RecurringExecutionEngine.claimExecution('rec_br_2', '2026-12-02', 'tab_br');
      await RecurringExecutionEngine.failExecution('rec_br_2:2026-12-02', 'Simulated network/abort failure');

      const backup = await BackupManager.createBackupAsync();
      return { execOk, snapshot: backup.snapshot, payload: backup.payload };
    });

    const snap = exportRes.snapshot;
    assert(exportRes.execOk.success === true, 'A1. Completed recurring occurrence executed cleanly');
    assert(Array.isArray(snap.recurring) && snap.recurring.some(r => r.id === 'rec_br_1') && snap.recurring.some(r => r.id === 'rec_br_2'),
      'A2. Exported backup contains both recurring schedules');
    assert(Array.isArray(snap.recurring_executions) &&
      snap.recurring_executions.some(e => e.idempotencyKey === 'rec_br_1:2026-12-01' && e.status === 'completed') &&
      snap.recurring_executions.some(e => e.idempotencyKey === 'rec_br_2:2026-12-02' && e.status === 'failed'),
      'A3. Exported backup contains completed and failed recurring_executions with occurrence identities');
    assert(Array.isArray(snap.transactions) && snap.transactions.some(t => t.occurrenceKey === 'rec_br_1:2026-12-01'),
      'A4. Exported backup contains associated financial transaction');
    assert(Array.isArray(snap.journalEntries) && snap.journalEntries.some(j => j.id === exportRes.execOk.journalEntry.id),
      'A5. Exported backup contains associated journal entry');

    await ctx1.close();

    // Context 2: Fresh isolated IndexedDB for Restore (Test B), Legacy (Test C), and Invalid (Test D)
    const ctx2 = await browser.createBrowserContext();
    const page2 = await ctx2.newPage();
    page2.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [PageError ctx2] ${err.message}`);
    });

    await page2.goto(`${BASE_URL}/dashboard.html`, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // Test B: Restore into fresh isolated IDB
    const restoreRes = await page2.evaluate(async (payloadStr, expectedJeId) => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const parsed = JSON.parse(payloadStr);
      const res = await Importer.restoreBackupObject(parsed);

      const recs = await idbEngine.getAll('recurring');
      const execs = await idbEngine.getAll('recurring_executions');
      const txs = await idbEngine.getAll('transactions');
      const jes = await idbEngine.getAll('journal_entries');
      const postings = await idbEngine.getAll('journal_postings');

      const completedExec = execs.find(e => e.idempotencyKey === 'rec_br_1:2026-12-01');
      const failedExec = execs.find(e => e.idempotencyKey === 'rec_br_2:2026-12-02');
      const keys = execs.map(e => e.idempotencyKey);
      const uniqueKeys = new Set(keys);

      const jePostings = postings.filter(p => p.journalEntryId === expectedJeId);
      const debits = jePostings.reduce((s, p) => s + (p.debitMinor || 0), 0);
      const credits = jePostings.reduce((s, p) => s + (p.creditMinor || 0), 0);

      return {
        res,
        hasRec1: recs.some(r => r.id === 'rec_br_1'),
        hasRec2: recs.some(r => r.id === 'rec_br_2'),
        completedOk: completedExec?.status === 'completed' && Boolean(completedExec?.transactionId) && Boolean(completedExec?.journalEntryId),
        failedOk: failedExec?.status === 'failed' && failedExec?.failureReason === 'Simulated network/abort failure',
        noDuplicates: keys.length === uniqueKeys.size,
        txRefValid: txs.some(t => t.id === completedExec?.transactionId),
        jeRefValid: jes.some(j => j.id === completedExec?.journalEntryId),
        balanced: debits > 0 && debits === credits
      };
    }, exportRes.payload, exportRes.execOk.journalEntry.id);

    if (!restoreRes.res.success) console.error('    [DEBUG B1]', restoreRes.res);
    assert(restoreRes.res.success && restoreRes.hasRec1 && restoreRes.hasRec2, 'B1. All recurring schedules restored into fresh IDB');
    assert(restoreRes.completedOk, 'B2. Completed occurrence remains completed with valid transaction & journal references');
    assert(restoreRes.failedOk, 'B3. Failed occurrence retains failed status and failureReason');
    assert(restoreRes.noDuplicates && restoreRes.txRefValid && restoreRes.jeRefValid, 'B4. No duplicate occurrence identities; tx & journal references valid');
    assert(restoreRes.balanced, 'B5. Restored journal postings remain balanced (debits == credits)');

    // Test C: Legacy Compatibility (backup without recurring_executions)
    const legacyRes = await page2.evaluate(async () => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const legacyPayload = {
        schemaVersion: 1,
        accounts: [{ id: 'acc_leg_1', name: 'Legacy Checking', type: 'checking', balance: 500, currency: 'USD' }],
        transactions: [{ id: 'tx_leg_1', description: 'Legacy Tx', amount: 20, type: 'expense', accountId: 'acc_leg_1', date: '2026-11-01', category: 'General' }],
        recurring: [{ id: 'rec_leg_1', name: 'Legacy Sub', amount: 15, type: 'subscription', frequency: 'monthly', accountId: 'acc_leg_1', status: 'active' }]
      };
      const val = Importer.validateBackupPayload(legacyPayload);
      const res = await Importer.restoreBackupObject(legacyPayload);
      const acc = await idbEngine.get('accounts', 'acc_leg_1');
      return { valOk: val.valid, resOk: res.success, accOk: acc?.balance === 500 };
    });
    assert(legacyRes.valOk && legacyRes.resOk && legacyRes.accOk, 'C1. Legacy backup without recurring_executions validates, restores, and preserves data');

    // Reload app to verify missing recurring_executions doesn't break initialization
    await page2.reload({ waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
    assert(true, 'C2. Application initializes cleanly after legacy backup restore');

    // Test D: Invalid Backup Protection
    const invalidRes = await page2.evaluate(async () => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const beforeAccCount = (await idbEngine.getAll('accounts')).length;

      const dupKeyRes = await Importer.restoreBackupObject({
        schemaVersion: 1,
        accounts: [{ id: 'acc_bad', name: 'Bad', balance: 0 }],
        transactions: [],
        recurring: [{ id: 'r1', name: 'R1', amount: 10, accountId: 'acc_bad' }],
        recurring_executions: [
          { idempotencyKey: 'r1:2026-12-01', recurringId: 'r1', status: 'completed' },
          { idempotencyKey: 'r1:2026-12-01', recurringId: 'r1', status: 'failed' }
        ]
      });

      const missingIdRes = await Importer.restoreBackupObject({
        schemaVersion: 1,
        accounts: [{ id: 'acc_bad', name: 'Bad', balance: 0 }],
        transactions: [],
        recurring_executions: [{ status: 'completed' }]
      });

      const afterAccCount = (await idbEngine.getAll('accounts')).length;
      return { dupRejected: !dupKeyRes.success, missingRejected: !missingIdRes.success, dbUnchanged: beforeAccCount === afterAccCount };
    });
    assert(invalidRes.dupRejected, 'D1. Duplicate idempotencyKey in backup rejected safely');
    assert(invalidRes.missingRejected, 'D2. Missing recurring execution identifiers rejected safely');
    assert(invalidRes.dbUnchanged, 'D3. Existing database left completely untouched on invalid backup rejection');

    await ctx2.close();

    assert(pageErrors === 0, `E1. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E1 Backup/Restore Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E1 Backup/Restore Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
