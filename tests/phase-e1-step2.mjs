/**
 * Ledgexia Phase E1 Step 2 - Complete Recurring Financial Execution Test Suite
 * Verifies atomic execution, double-entry postings, lease safety, crash recovery,
 * schedule advancement, multi-tab concurrency, and backup validation in real Chrome + IndexedDB.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8093;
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
  console.log(`[Phase E1 Step 2 Suite] Server running at ${BASE_URL}`);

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

    const page = await browser.newPage();
    page.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [PageError] ${err.message}`);
    });

    await page.goto(`${BASE_URL}/recurring.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. Atomic Financial Execution + Double-Entry + Schedule Advancement + Version Increment
    const t1 = await page.evaluate(async () => {
      const { RecurringExecutionEngine } = await import('./js/features/recurring-execution.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { storage } = await import('./js/data/storage.js');

      await storage.persistEntityMutation('accounts', { id: 'acc_e1s2_chk', name: 'E1S2 Checking', type: 'checking', balance: 1000, currency: 'USD' });
      await storage.persistEntityMutation('recurring', {
        id: 'rec_e1s2_1',
        name: 'Cloud Hosting',
        amount: 50,
        type: 'bill',
        frequency: 'monthly',
        nextDate: '2026-12-01',
        category: 'Infrastructure',
        accountId: 'acc_e1s2_chk',
        currency: 'USD',
        status: 'active'
      });

      const verBefore = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;
      const res = await RecurringExecutionEngine.executeOccurrence('rec_e1s2_1', '2026-12-01', { tabId: 'tab_a' });
      const verAfter = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;

      const acc = await idbEngine.get('accounts', 'acc_e1s2_chk');
      const rec = await idbEngine.get('recurring', 'rec_e1s2_1');
      const exec = await idbEngine.get('recurring_executions', 'rec_e1s2_1:2026-12-01');
      const tx = res.transaction ? await idbEngine.get('transactions', res.transaction.id) : null;
      const je = res.journalEntry ? await idbEngine.get('journal_entries', res.journalEntry.id) : null;
      const allPostings = await idbEngine.getAll('journal_postings');
      const jePostings = je ? allPostings.filter(p => p.journalEntryId === je.id) : [];
      const debitSum = jePostings.reduce((s, p) => s + (p.debitMinor || 0), 0);
      const creditSum = jePostings.reduce((s, p) => s + (p.creditMinor || 0), 0);

      return {
        res,
        verBefore,
        verAfter,
        accBal: acc?.balance,
        nextDate: rec?.nextDate,
        execStatus: exec?.status,
        txExists: Boolean(tx),
        jeExists: Boolean(je),
        postingsCount: jePostings.length,
        balanced: debitSum > 0 && debitSum === creditSum
      };
    });

    assert(t1.res.success && t1.txExists && t1.jeExists, '1a. Atomic execution persisted transaction and journal entry in IDB');
    assert(t1.postingsCount >= 2 && t1.balanced, '1b. Journal postings balanced (debits == credits)');
    assert(t1.accBal === 950, `1c. Account balance updated atomically (1000 -> ${t1.accBal})`);
    assert(t1.nextDate === '2027-01-01', `1d. Schedule nextDate advanced atomically (${t1.nextDate})`);
    assert(t1.execStatus === 'completed', '1e. Occurrence marked completed in recurring_executions');
    assert(t1.verAfter === t1.verBefore + 1, `1f. Workspace version incremented (${t1.verBefore} -> ${t1.verAfter})`);

    // 2. Idempotency & Concurrent Execution
    const t2 = await page.evaluate(async () => {
      const { RecurringExecutionEngine } = await import('./js/features/recurring-execution.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { storage } = await import('./js/data/storage.js');

      const retryRes = await RecurringExecutionEngine.executeOccurrence('rec_e1s2_1', '2026-12-01', { tabId: 'tab_a' });

      await storage.persistEntityMutation('recurring', {
        id: 'rec_e1s2_conc',
        name: 'Concurrent Sub',
        amount: 20,
        type: 'subscription',
        frequency: 'monthly',
        nextDate: '2026-12-05',
        category: 'Software',
        accountId: 'acc_e1s2_chk',
        currency: 'USD',
        status: 'active'
      });

      const [r1, r2] = await Promise.all([
        RecurringExecutionEngine.executeOccurrence('rec_e1s2_conc', '2026-12-05', { tabId: 'tab_1' }),
        RecurringExecutionEngine.executeOccurrence('rec_e1s2_conc', '2026-12-05', { tabId: 'tab_2' })
      ]);
      const txs = (await idbEngine.getAll('transactions')).filter(t => t.occurrenceKey === 'rec_e1s2_conc:2026-12-05');
      return { retryRes, successCount: [r1, r2].filter(r => r.success).length, txCount: txs.length };
    });
    assert(t2.retryRes.success === false && /completed/i.test(t2.retryRes.error), '2a. Retry of completed occurrence rejected');
    assert(t2.successCount === 1 && t2.txCount === 1, '2b. Concurrent execution from two tabs produced exactly 1 transaction');

    // 3. Lease Safety (Active Lease Blocks, Expired Lease Reclaimed)
    const t3 = await page.evaluate(async () => {
      const { RecurringExecutionEngine } = await import('./js/features/recurring-execution.js');
      const { storage } = await import('./js/data/storage.js');
      await storage.persistEntityMutation('recurring', {
        id: 'rec_e1s2_lease',
        name: 'Lease Test',
        amount: 10,
        type: 'bill',
        frequency: 'monthly',
        nextDate: '2026-12-06',
        category: 'Utilities',
        accountId: 'acc_e1s2_chk',
        currency: 'USD',
        status: 'active'
      });

      const c1 = await RecurringExecutionEngine.claimExecution('rec_e1s2_lease', '2026-12-06', 'tab_owner', 30000);
      const blocked = await RecurringExecutionEngine.claimExecution('rec_e1s2_lease', '2026-12-06', 'tab_intruder', 30000);

      // Simulate expired lease
      await storage.persistEntityMutation('recurring_executions', {
        ...c1.record,
        leaseExpiresAt: new Date(Date.now() - 5000).toISOString()
      });
      const reclaimed = await RecurringExecutionEngine.executeOccurrence('rec_e1s2_lease', '2026-12-06', { tabId: 'tab_recover' });
      return { c1Ok: c1.success, blockedOk: !blocked.success, reclaimedOk: reclaimed.success };
    });
    assert(t3.c1Ok && t3.blockedOk, '3a. Active lease blocks another tab');
    assert(t3.reclaimedOk, '3b. Expired lease safely reclaimed and executed');

    // 4. Schedule Calculations (Daily, Weekly, Monthly Month-End, Yearly Leap Year, Pause/Cancel)
    const t4 = await page.evaluate(async () => {
      const { RecurringExecutionEngine } = await import('./js/features/recurring-execution.js');
      return {
        daily: RecurringExecutionEngine.advanceDate('2026-12-08', 'daily'),
        weekly: RecurringExecutionEngine.advanceDate('2026-12-08', 'weekly'),
        monthEnd: RecurringExecutionEngine.advanceDate('2026-01-31', 'monthly'),
        leapYear: RecurringExecutionEngine.advanceDate('2024-02-29', 'yearly'),
        dueList: RecurringExecutionEngine.getDueOccurrences({
          id: 'rec_due',
          status: 'active',
          frequency: 'monthly',
          nextDate: '2026-10-01',
          endDate: '2026-11-15'
        }, '2026-12-08'),
        pausedDue: RecurringExecutionEngine.getDueOccurrences({
          id: 'rec_p',
          status: 'paused',
          frequency: 'monthly',
          nextDate: '2026-10-01'
        }, '2026-12-08')
      };
    });
    assert(t4.daily === '2026-12-09' && t4.weekly === '2026-12-15', '4a. Daily and weekly schedule advancement accurate');
    assert(t4.monthEnd === '2026-02-28' && t4.leapYear === '2025-02-28', '4b. Month-end and leap-year clamping accurate');
    assert(t4.dueList.length === 2 && t4.pausedDue.length === 0, '4c. Due occurrence detection respects endDate and paused status');

    // 5. Backup Validation Compatibility
    const t5 = await page.evaluate(async () => {
      const { Importer } = await import('./js/data/importer.js');
      const validWithExec = Importer.validateBackupPayload({
        schemaVersion: 1,
        accounts: [{ id: 'a1', name: 'A1', balance: 100 }],
        transactions: [],
        recurring: [{ id: 'r1', name: 'R1', amount: 10, accountId: 'a1' }],
        recurring_executions: [{ idempotencyKey: 'r1:2026-12-01', recurringId: 'r1', status: 'completed' }]
      });
      const invalidExec = Importer.validateBackupPayload({
        schemaVersion: 1,
        accounts: [{ id: 'a1', name: 'A1', balance: 100 }],
        transactions: [],
        recurring_executions: [{ status: 'completed' }]
      });
      return { validOk: validWithExec.valid, invalidRejected: !invalidExec.valid };
    });
    assert(t5.validOk && t5.invalidRejected, '5. Backup validation accepts valid recurring_executions and rejects malformed records');

    assert(pageErrors === 0, `6. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E1 Step 2 Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E1 Step 2 Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
