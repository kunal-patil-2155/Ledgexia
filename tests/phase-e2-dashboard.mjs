/**
 * Ledgexia Phase E2 - Dashboard Liability Integration Test Suite
 * Verifies DashboardFeature + LiabilityEngine.computeSummary() in real Chrome + IndexedDB.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8090;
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
  console.log(`[Phase E2 Dashboard Suite] Server running at ${BASE_URL}`);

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

    await page.goto(`${BASE_URL}/dashboard.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. Dashboard loads cleanly with 0 E2 liabilities
    const t1 = await page.evaluate(async () => {
      const { DashboardFeature } = await import('./js/features/dashboard.js');
      await DashboardFeature.refreshLiabilitiesSummary();
      return {
        hasE2: DashboardFeature._hasE2Liabilities,
        netWorthText: document.getElementById('dash-net-worth')?.textContent || ''
      };
    });
    assert(t1.hasE2 === false && t1.netWorthText.length > 0, '1. Dashboard loads cleanly when no E2 liabilities exist');

    // 2-7. Create E2 liabilities (USD upcoming + USD overdue + INR) + legacy credit account (no double-count)
    const t2 = await page.evaluate(async () => {
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { DashboardFeature } = await import('./js/features/dashboard.js');
      const { store } = await import('./js/core/state.js');

      await store.addAccountAsync({ id: 'acc_legacy_cc', name: 'Legacy CC', type: 'credit', balance: 999, currency: 'USD' });

      const upcomingDate = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
      await LiabilityEngine.createLiability({
        id: 'liab_dash_usd1', name: 'USD Upcoming', type: 'personal_loan', creditor: 'BankA',
        originalAmount: 1000, currency: 'USD', dueDate: upcomingDate
      });
      await LiabilityEngine.createLiability({
        id: 'liab_dash_usd2', name: 'USD Overdue', type: 'credit_card', creditor: 'BankB',
        originalAmount: 500, currency: 'USD', dueDate: '2020-01-01'
      });
      await LiabilityEngine.createLiability({
        id: 'liab_dash_inr1', name: 'INR Loan', type: 'personal_loan', creditor: 'HDFC',
        originalAmount: 50000, currency: 'INR', dueDate: upcomingDate
      });

      await DashboardFeature.refreshLiabilitiesSummary();
      const usdSummary = DashboardFeature._liabilitySummaryByCurrency.USD;
      const inrSummary = DashboardFeature._liabilitySummaryByCurrency.INR;

      return {
        hasE2: DashboardFeature._hasE2Liabilities,
        usdOutstanding: usdSummary?.totalOutstandingMinor,
        usdUpcoming: usdSummary?.upcomingCount,
        usdOverdue: usdSummary?.overdueCount,
        inrOutstanding: inrSummary?.totalOutstandingMinor
      };
    });

    assert(t2.hasE2 === true, '2. Dashboard detects authoritative E2 liabilities');
    assert(t2.usdOutstanding === 150000 && t2.inrOutstanding === 5000000, '3. USD (1500) and INR (50000) liabilities remain strictly isolated');
    assert(t2.usdUpcoming === 1, '4. Upcoming liability count accurately represented (1)');
    assert(t2.usdOverdue === 1, '5. Overdue liability count accurately represented (1)');
    assert(t2.usdOutstanding === 150000, '6. Legacy credit account (999) is not double-counted into E2 USD total');
    assert(pageErrors === 0, `7. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E2 Dashboard Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E2 Dashboard Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
