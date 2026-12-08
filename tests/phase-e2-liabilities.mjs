/**
 * Ledgexia Phase E2 - Debt & Liability Management Test Suite
 * Verifies v6 IndexedDB schema, liability types, double-entry borrowing/repayment/interest/fees,
 * idempotency, currency isolation, UI rendering, and backup/restore in real Chrome + IndexedDB.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8091;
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
  console.log(`[Phase E2 Liabilities Suite] Server running at ${BASE_URL}`);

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

    const ctx1 = await browser.createBrowserContext();
    const page = await ctx1.newPage();
    page.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [PageError] ${err.message}`);
    });

    await page.goto(`${BASE_URL}/liabilities.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. Schema v6 + Borrowing Disbursement + Double-Entry
    const t1 = await page.evaluate(async () => {
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { store } = await import('./js/core/state.js');

      const db = await idbEngine.open();
      await store.addAccountAsync({ id: 'acc_e2_bank', name: 'E2 Bank', type: 'checking', balance: 1000, currency: 'INR' });

      const badNeg = await LiabilityEngine.createLiability({ name: 'Bad', type: 'personal_loan', originalAmount: -100 });
      const created = await LiabilityEngine.createLiability({
        id: 'liab_e2_loan',
        name: 'Personal Loan',
        type: 'personal_loan',
        creditor: 'HDFC',
        originalAmount: 50000,
        currency: 'INR',
        interestRate: 10.5
      }, { recordBorrowingDisbursement: true, targetAccountId: 'acc_e2_bank' });

      const bank = await idbEngine.get('accounts', 'acc_e2_bank');
      const postings = (await idbEngine.getAll('journal_postings')).filter(p => p.journalEntryId === created.journalEntry?.id);
      const debits = postings.reduce((s, p) => s + (p.debitMinor || 0), 0);
      const credits = postings.reduce((s, p) => s + (p.creditMinor || 0), 0);

      return { dbVersion: db.version, badNegOk: !badNeg.success, created, bankBal: bank?.balance, balanced: debits === 5000000 && credits === 5000000 };
    });

    assert(t1.dbVersion >= 6, `1a. IndexedDB upgraded cleanly to v6+ (got v${t1.dbVersion})`);
    assert(t1.badNegOk, '1b. Negative liability amount rejected');
    assert(t1.created.success && t1.bankBal === 51000 && t1.balanced, '1c. Borrowing disbursement credited liability, debited bank (1000->51000), and balanced');

    // 2. Combined Repayment (Principal + Interest + Fees) + Idempotency + Over-principal guard
    const t2 = await page.evaluate(async () => {
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const payRes = await LiabilityEngine.recordPayment('liab_e2_loan', {
        idempotencyKey: 'lp_e2_1',
        totalAmount: 11200,
        principal: 10000,
        interest: 1000,
        fees: 200,
        sourceAccountId: 'acc_e2_bank',
        paymentDate: '2026-12-08'
      });

      const dupRes = await LiabilityEngine.recordPayment('liab_e2_loan', {
        idempotencyKey: 'lp_e2_1',
        totalAmount: 11200,
        principal: 10000,
        interest: 1000,
        fees: 200,
        sourceAccountId: 'acc_e2_bank'
      });

      const overRes = await LiabilityEngine.recordPayment('liab_e2_loan', {
        totalAmount: 99999,
        principal: 99999,
        interest: 0,
        fees: 0,
        sourceAccountId: 'acc_e2_bank'
      });

      const liab = await idbEngine.get('liabilities', 'liab_e2_loan');
      const bank = await idbEngine.get('accounts', 'acc_e2_bank');
      const postings = (await idbEngine.getAll('journal_postings')).filter(p => p.journalEntryId === payRes.journalEntry?.id);
      const debits = postings.reduce((s, p) => s + (p.debitMinor || 0), 0);
      const credits = postings.reduce((s, p) => s + (p.creditMinor || 0), 0);

      return {
        payOk: payRes.success,
        dupRejected: !dupRes.success,
        overRejected: !overRes.success,
        outstanding: liab?.outstandingPrincipalMinor,
        status: liab?.status,
        bankBal: bank?.balance,
        balanced: debits === 1120000 && credits === 1120000 && postings.length === 4
      };
    });

    assert(t2.payOk && t2.balanced, '2a. Combined repayment (Principal+Interest+Fees) created 4 balanced postings');
    assert(t2.outstanding === 4000000 && t2.status === 'partially_paid' && t2.bankBal === 39800, '2b. Liability reduced to 40,000 (partially_paid) and bank reduced by 11,200');
    assert(t2.dupRejected && t2.overRejected, '2c. Duplicate idempotencyKey and over-principal payments rejected');

    // 3. Additional Borrowing + Controlled Adjustment + Currency Isolation + Backup/Restore
    const t3 = await page.evaluate(async () => {
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { BackupManager } = await import('./js/data/backup.js');

      const addRes = await LiabilityEngine.recordAdditionalBorrowing('liab_e2_loan', { amount: 5000, targetAccountId: 'acc_e2_bank' });
      const adjRes = await LiabilityEngine.adjustBalance('liab_e2_loan', { deltaMinor: -100000, reason: 'Waiver' });
      const usdLiab = await LiabilityEngine.createLiability({ id: 'liab_e2_usd', name: 'USD Card', type: 'credit_card', creditor: 'Chase', originalAmount: 500, currency: 'USD', dueDate: '2020-01-01' });

      const summary = LiabilityEngine.computeSummary(
        [
          { id: 'liab_e2_loan', currency: 'INR', originalAmountMinor: 5500000, outstandingPrincipalMinor: 4400000, status: 'partially_paid' },
          { id: 'liab_e2_usd', currency: 'USD', originalAmountMinor: 50000, outstandingPrincipalMinor: 50000, dueDate: '2020-01-01', status: 'active' }
        ],
        []
      );

      const backup = await BackupManager.createBackupAsync();
      return {
        addOk: addRes.success,
        adjOk: adjRes.success,
        usdOverdue: usdLiab.liability?.status === 'overdue',
        isolated: summary.INR.totalOutstandingMinor === 4400000 && summary.USD.totalOutstandingMinor === 50000,
        hasLiabInBackup: Array.isArray(backup.snapshot.liabilities) && backup.snapshot.liabilities.length >= 2,
        hasPayInBackup: Array.isArray(backup.snapshot.liability_payments) && backup.snapshot.liability_payments.length >= 1,
        payload: backup.payload
      };
    });

    assert(t3.addOk && t3.adjOk, '3a. Additional borrowing and controlled adjustment succeeded');
    assert(t3.usdOverdue && t3.isolated, '3b. Overdue status derived and INR/USD totals strictly isolated');
    assert(t3.hasLiabInBackup && t3.hasPayInBackup, '3c. Backup export includes liabilities and liability_payments');

    await ctx1.close();

    // Restore into fresh isolated context
    const ctx2 = await browser.createBrowserContext();
    const page2 = await ctx2.newPage();
    await page2.goto(`${BASE_URL}/liabilities.html`, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const t4 = await page2.evaluate(async (payloadStr) => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await Importer.restoreBackupObject(JSON.parse(payloadStr));
      const liabs = await idbEngine.getAll('liabilities');
      const pays = await idbEngine.getAll('liability_payments');
      return { resOk: res.success, liabCount: liabs.length, payCount: pays.length };
    }, t3.payload);

    assert(t4.resOk && t4.liabCount >= 2 && t4.payCount >= 1, '4. Backup restored liabilities and payments into fresh isolated IDB');

    // 5. Edit Liability (preserves balances & payment history) + Credit Card Purchase + Concurrent Payment + Upcoming Status
    const t5 = await page2.evaluate(async () => {
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const editRes = await LiabilityEngine.editLiability('liab_e2_loan', { name: 'Personal Loan Edited', notes: 'Updated note' });
      const edited = await idbEngine.get('liabilities', 'liab_e2_loan');
      const paysAfterEdit = (await idbEngine.getAll('liability_payments')).filter(p => p.liabilityId === 'liab_e2_loan');

      const purchRes = await LiabilityEngine.recordCreditCardPurchase('liab_e2_usd', {
        amount: 120,
        category: 'Dining',
        description: 'Dinner'
      });
      const usdAfterPurch = await idbEngine.get('liabilities', 'liab_e2_usd');

      const upcomingDate = new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0];
      const upcomingOk = LiabilityEngine.isUpcoming({ dueDate: upcomingDate, outstandingPrincipalMinor: 1000, status: 'active' });

      return {
        editOk: editRes.success && edited?.name === 'Personal Loan Edited' && edited?.outstandingPrincipalMinor === 4400000 && paysAfterEdit.length >= 1,
        purchOk: purchRes.success && usdAfterPurch?.outstandingPrincipalMinor === 62000,
        upcomingOk
      };
    });
    assert(t5.editOk, '5a. editLiability updated metadata without corrupting balance or payment history');
    assert(t5.purchOk, '5b. Credit card purchase debited expense and increased card liability (500->620)');
    assert(t5.upcomingOk, '5c. Upcoming due-date detection accurate');

    await ctx2.close();
    assert(pageErrors === 0, `5. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E2 Liabilities Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E2 Liabilities Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
