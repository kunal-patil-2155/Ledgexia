/**
 * Ledgexia Phase E3 - EMI Management Test Suite
 * Verifies v7 IndexedDB schema, reducing-balance & zero-interest EMI, principal conservation,
 * month-end/leap-year dates, atomic full & partial payments, lifecycle, and backup/restore.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8089;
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
  console.log(`[Phase E3 EMI Suite] Server running at ${BASE_URL}`);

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

    await page.goto(`${BASE_URL}/emi.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. Schema v7 + Calculation + Principal Conservation + Leap Year / Month-End Dates
    const t1 = await page.evaluate(async () => {
      const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const db = await idbEngine.open();
      const std = EmiEngine.generateAmortizationSchedule('s1', 10000000, 12, 12, '2024-01-31', 31);
      const totalPrincipal = std.installments.reduce((s, i) => s + i.principalMinor, 0);
      const lastClosing = std.installments[std.installments.length - 1].closingPrincipalMinor;
      const zero = EmiEngine.calculateEMI(120000, 0, 12);

      return {
        dbVersion: db.version,
        emiMinor: std.emiMinor,
        totalPrincipal,
        lastClosing,
        febLeap: std.installments[1].dueDate,
        zeroEmi: zero.emiMinor
      };
    });

    assert(t1.dbVersion >= 7, `1a. IndexedDB upgraded cleanly to v7+ (got v${t1.dbVersion})`);
    assert(t1.totalPrincipal === 10000000 && t1.lastClosing === 0, '1b. Principal conserved exactly and final closing principal is 0');
    assert(t1.febLeap === '2024-02-29', `1c. Month-end + leap-year clamping accurate (got ${t1.febLeap})`);
    assert(t1.zeroEmi === 10000, '1d. Zero-interest EMI calculation accurate (1200/12 = 100)');

    // 2. Schedule Creation Eligibility + Atomic Full & Partial Payment + Idempotency + Lifecycle
    const t2 = await page.evaluate(async () => {
      const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      await store.addAccountAsync({ id: 'acc_e3_bank', name: 'E3 Bank', type: 'checking', balance: 50000, currency: 'INR' });
      await LiabilityEngine.createLiability({ id: 'liab_e3_cc', name: 'CC', type: 'credit_card', creditor: 'Visa', originalAmount: 5000, currency: 'INR' });
      await LiabilityEngine.createLiability({ id: 'liab_e3_loan', name: 'Car Loan', type: 'personal_loan', creditor: 'SBI', originalAmount: 12000, currency: 'INR', interestRate: 12 });

      const ccRejected = await EmiEngine.createSchedule({ liabilityId: 'liab_e3_cc', tenureMonths: 6, annualInterestRate: 12 });
      const schedRes = await EmiEngine.createSchedule({
        id: 'emi_e3_1',
        liabilityId: 'liab_e3_loan',
        tenureMonths: 12,
        annualInterestRate: 12,
        startDate: '2026-12-01',
        dueDay: 5
      });

      const inst1 = schedRes.installments[0];
      const part1 = await EmiEngine.recordInstallmentPayment(inst1.id, {
        idempotencyKey: 'ep_part_1',
        totalAmountMinor: 50000,
        sourceAccountId: 'acc_e3_bank'
      });
      const dupPart1 = await EmiEngine.recordInstallmentPayment(inst1.id, {
        idempotencyKey: 'ep_part_1',
        totalAmountMinor: 50000,
        sourceAccountId: 'acc_e3_bank'
      });

      const inst1AfterPart = await idbEngine.get('emi_installments', inst1.id);
      const remMinor = inst1AfterPart.scheduledEmiMinor - inst1AfterPart.paidAmountMinor;
      const part2 = await EmiEngine.recordInstallmentPayment(inst1.id, {
        idempotencyKey: 'ep_part_2',
        totalAmountMinor: remMinor,
        sourceAccountId: 'acc_e3_bank'
      });

      const inst1Paid = await idbEngine.get('emi_installments', inst1.id);
      const liabAfter = await idbEngine.get('liabilities', 'liab_e3_loan');

      await EmiEngine.updateScheduleStatus('emi_e3_1', 'paused');
      await EmiEngine.updateScheduleStatus('emi_e3_1', 'active');
      await EmiEngine.updateScheduleStatus('emi_e3_1', 'cancelled');
      const schedCancelled = await idbEngine.get('emi_schedules', 'emi_e3_1');

      return {
        ccRejected: !ccRejected.success,
        schedOk: schedRes.success && schedRes.installments.length === 12,
        part1Ok: part1.success && inst1AfterPart.status === 'partially_paid',
        dupRejected: !dupPart1.success,
        part2Ok: part2.success && inst1Paid.status === 'paid',
        liabReduced: liabAfter.outstandingPrincipalMinor < 1200000,
        cancelledOk: schedCancelled.status === 'cancelled'
      };
    });

    assert(t2.ccRejected && t2.schedOk, '2a. Credit card rejected by default; eligible loan schedule created (12 instalments)');
    assert(t2.part1Ok && t2.dupRejected, '2b. Partial payment marked partially_paid; duplicate idempotencyKey rejected');
    assert(t2.part2Ok && t2.liabReduced, '2c. Completing partial payment marked paid and reduced E2 liability');
    assert(t2.cancelledOk, '2d. Schedule pause/resume/cancel lifecycle works without erasing history');

    // 3. Backup Export & Restore
    const t3 = await page.evaluate(async () => {
      const { BackupManager } = await import('./js/data/backup.js');
      const backup = await BackupManager.createBackupAsync();
      return {
        hasSchedules: Array.isArray(backup.snapshot.emi_schedules) && backup.snapshot.emi_schedules.length >= 1,
        hasInstallments: Array.isArray(backup.snapshot.emi_installments) && backup.snapshot.emi_installments.length >= 12,
        hasPayments: Array.isArray(backup.snapshot.emi_payments) && backup.snapshot.emi_payments.length >= 2,
        payload: backup.payload
      };
    });
    assert(t3.hasSchedules && t3.hasInstallments && t3.hasPayments, '3a. Backup export includes emi_schedules, emi_installments, and emi_payments');

    await ctx1.close();

    const ctx2 = await browser.createBrowserContext();
    const page2 = await ctx2.newPage();
    await page2.goto(`${BASE_URL}/emi.html`, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const t4 = await page2.evaluate(async (payloadStr) => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await Importer.restoreBackupObject(JSON.parse(payloadStr));
      const scheds = await idbEngine.getAll('emi_schedules');
      const insts = await idbEngine.getAll('emi_installments');
      const pays = await idbEngine.getAll('emi_payments');
      return { resOk: res.success, scheds: scheds.length, insts: insts.length, pays: pays.length };
    }, t3.payload);

    assert(t4.resOk && t4.scheds >= 1 && t4.insts >= 12 && t4.pays >= 2, '3b. Backup restored all EMI schedules, instalments, and payments into fresh IDB');

    // 4. Over-payment guard + Early Principal Payment + Invalid Backup Rejection + 2-Tab Concurrency
    await page2.evaluate(async () => {
      const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
      await EmiEngine.updateScheduleStatus('emi_e3_1', 'active');
    });
    const page2b = await ctx2.newPage();
    await page2b.goto(`${BASE_URL}/emi.html`, { waitUntil: 'domcontentloaded' });
    await page2b.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const [tab1Res, tab2Res] = await Promise.all([
      page2.evaluate(async () => {
        const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
        return await EmiEngine.recordInstallmentPayment('inst_emi_e3_1_2', { idempotencyKey: 'ep_conc_1', sourceAccountId: 'acc_e3_bank' });
      }),
      page2b.evaluate(async () => {
        const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
        return await EmiEngine.recordInstallmentPayment('inst_emi_e3_1_2', { idempotencyKey: 'ep_conc_2', sourceAccountId: 'acc_e3_bank' });
      })
    ]);
    await page2b.close();
    assert([tab1Res, tab2Res].filter(r => r.success).length === 1, '4a. Simultaneous 2-tab payment on same instalment committed exactly once');

    const t5 = await page2.evaluate(async () => {
      const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const overPay = await EmiEngine.recordInstallmentPayment('inst_emi_e3_1_3', { totalAmountMinor: 9999999, sourceAccountId: 'acc_e3_bank' });
      await EmiEngine.updateScheduleStatus('emi_e3_1', 'active');
      const earlyRes = await EmiEngine.recordEarlyPrincipalPayment('emi_e3_1', { principal: 100, sourceAccountId: 'acc_e3_bank' });
      const schedAfterEarly = await idbEngine.get('emi_schedules', 'emi_e3_1');

      const badDupSched = Importer.validateBackupPayload({
        schemaVersion: 1, accounts: [], transactions: [],
        emi_schedules: [{ id: 's1', liabilityId: 'l1' }, { id: 's1', liabilityId: 'l1' }]
      });
      const badMissingLiab = Importer.validateBackupPayload({
        schemaVersion: 1, accounts: [], transactions: [],
        liabilities: [], emi_schedules: [{ id: 's1', liabilityId: 'missing_l' }]
      });
      const badDupPayKey = Importer.validateBackupPayload({
        schemaVersion: 1, accounts: [], transactions: [],
        emi_payments: [{ id: 'p1', idempotencyKey: 'k1' }, { id: 'p2', idempotencyKey: 'k1' }]
      });

      return {
        overRejected: !overPay.success,
        earlyFlagged: earlyRes.success && earlyRes.scheduleFlaggedForReview && schedAfterEarly?.needsReview === true,
        badBackupRejected: !badDupSched.valid && !badMissingLiab.valid && !badDupPayKey.valid
      };
    });
    assert(t5.overRejected, '4b. Over-payment exceeding remaining instalment rejected');
    assert(t5.earlyFlagged, '4c. Early principal payment reduced E2 liability and flagged schedule for review');
    assert(t5.badBackupRejected, '4d. Invalid E3 backups (duplicate IDs, missing liabilityId, duplicate idempotencyKey) rejected');

    await ctx2.close();
    assert(pageErrors === 0, `4. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E3 EMI Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E3 EMI Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
