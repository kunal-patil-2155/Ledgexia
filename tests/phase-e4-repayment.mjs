/**
 * Ledgexia Phase E4 - Repayment Strategies Test Suite
 * Verifies Avalanche, Snowball, Custom Priority, eligibility filtering, currency isolation,
 * deterministic simulation, and zero financial/accounting mutation in real Chrome.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8088;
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
  console.log(`[Phase E4 Repayment Suite] Server running at ${BASE_URL}`);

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

    await page.goto(`${BASE_URL}/repayment.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const res = await page.evaluate(async () => {
      const { RepaymentEngine } = await import('./js/features/repayment/repayment-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const liabs = [
        { id: 'l_high', name: 'High Rate Card', type: 'credit_card', currency: 'INR', outstandingPrincipalMinor: 5000000, interestRate: 24, minimumPaymentMinor: 200000, status: 'active' },
        { id: 'l_small', name: 'Small Loan', type: 'personal_loan', currency: 'INR', outstandingPrincipalMinor: 1000000, interestRate: 10, minimumPaymentMinor: 100000, status: 'active' },
        { id: 'l_norate', name: 'No Rate', type: 'borrowed_money', currency: 'INR', outstandingPrincipalMinor: 500000, interestRate: null, status: 'active' },
        { id: 'l_settled', name: 'Settled', type: 'personal_loan', currency: 'INR', outstandingPrincipalMinor: 0, interestRate: 12, status: 'settled' },
        { id: 'l_usd', name: 'USD Debt', type: 'personal_loan', currency: 'USD', outstandingPrincipalMinor: 50000, interestRate: 8, status: 'active' }
      ];

      const txBefore = (await idbEngine.getAll('transactions')).length;
      const jeBefore = (await idbEngine.getAll('journal_entries')).length;

      const cmp1 = RepaymentEngine.compareStrategies({
        liabilities: liabs,
        emiSchedules: [],
        currency: 'INR',
        monthlyExtraMinor: 200000,
        oneTimeExtraMinor: 100000,
        startDate: '2026-12-01',
        customOrderIds: ['l_small', 'l_high']
      });
      const cmp2 = RepaymentEngine.compareStrategies({
        liabilities: liabs,
        emiSchedules: [],
        currency: 'INR',
        monthlyExtraMinor: 200000,
        oneTimeExtraMinor: 100000,
        startDate: '2026-12-01',
        customOrderIds: ['l_small', 'l_high']
      });

      const txAfter = (await idbEngine.getAll('transactions')).length;
      const jeAfter = (await idbEngine.getAll('journal_entries')).length;

      return {
        avalancheFirst: cmp1.avalanche.timelines[0]?.id,
        snowballFirst: cmp1.snowball.timelines[0]?.id,
        customFirst: cmp1.custom.timelines[0]?.id,
        excludedReasons: cmp1.avalanche.excluded.map(e => e.id),
        avalancheSavesInterest: cmp1.avalanche.totalInterestMinor < cmp1.baseline.totalInterestMinor,
        noNegativeBalances: cmp1.avalanche.timelines.every(t => t.remainingMinor === 0),
        deterministic: JSON.stringify(cmp1) === JSON.stringify(cmp2),
        zeroDbMutations: txBefore === txAfter && jeBefore === jeAfter
      };
    });

    assert(res.avalancheFirst === 'l_high', `1. Avalanche prioritized highest interest rate (${res.avalancheFirst})`);
    assert(res.snowballFirst === 'l_norate', `2. Snowball prioritized smallest principal (${res.snowballFirst})`);
    assert(res.customFirst === 'l_small', `3. Custom priority followed user order (${res.customFirst})`);
    assert(res.excludedReasons.includes('l_norate') && res.excludedReasons.includes('l_settled') && res.excludedReasons.includes('l_usd'),
      '4. Missing-rate, settled, and non-matching currency debts excluded cleanly');
    assert(res.avalancheSavesInterest && res.noNegativeBalances, '5. Additional budget reduced interest vs baseline and reached 0 balance');
    assert(res.deterministic, '6. Simulation is 100% deterministic across repeated runs');
    assert(res.zeroDbMutations, '7. Simulation created zero transactions or journal entries');
    assert(pageErrors === 0, `8. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E4 Repayment Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E4 Repayment Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
