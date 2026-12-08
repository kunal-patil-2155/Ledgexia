/**
 * Ledgexia Phase E5 + E6 - Investment Tracking & Net Worth Management Test Suite
 * Verifies v8 IndexedDB schema, E5 holdings/purchases/sales/valuations/gains/allocation,
 * E6 consolidated net worth, E3 EMI non-duplication, snapshots, and backup/restore.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8087;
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
  console.log(`[Phase E5+E6 Suite] Server running at ${BASE_URL}`);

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

    await page.goto(`${BASE_URL}/investments.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. E5 Investment Lifecycle, Gains, Valuation, Currency Isolation
    const e5 = await page.evaluate(async () => {
      const { InvestmentEngine } = await import('./js/features/investments/investment-engine.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const db = await idbEngine.open();
      const txBefore = (await idbEngine.getAll('transactions')).length;
      const jeBefore = (await idbEngine.getAll('journal_entries')).length;

      const c1 = await InvestmentEngine.createInvestment({
        id: 'inv_e5_1', name: 'Nifty ETF', category: 'etf', quantity: 10, investedAmount: 1000, currency: 'INR'
      });
      await InvestmentEngine.recordPurchase('inv_e5_1', { quantity: 10, amount: 1200 }); // total qty 20, invested 2200
      const badSale = await InvestmentEngine.recordSale('inv_e5_1', { quantity: 25, saleAmount: 3000 });
      const sale1 = await InvestmentEngine.recordSale('inv_e5_1', { quantity: 10, saleAmount: 1500 }); // cost basis 1100, realized +400
      await InvestmentEngine.updateValuation('inv_e5_1', { valuation: 1600 }); // remaining invested 1100, val 1600 -> unrealized +500

      await InvestmentEngine.createInvestment({
        id: 'inv_e5_usd', name: 'US Stock', category: 'stock', quantity: 5, investedAmount: 500, currency: 'USD'
      });

      const txAfter = (await idbEngine.getAll('transactions')).length;
      const jeAfter = (await idbEngine.getAll('journal_entries')).length;

      const allInvs = await idbEngine.getAll('investments');
      const summary = InvestmentEngine.computePortfolioSummary(allInvs);

      return {
        dbVersion: db.version,
        createdOk: c1.success,
        badSaleRejected: !badSale.success,
        realizedGain: sale1.realizedGainMinor,
        inrUnrealized: summary.INR?.unrealizedGainMinor,
        inrRealized: summary.INR?.realizedGainMinor,
        usdVal: summary.USD?.totalValuationMinor,
        zeroAccountingMutations: txBefore === txAfter && jeBefore === jeAfter
      };
    });

    assert(e5.dbVersion === 8, `1a. IndexedDB upgraded cleanly to v8 (got v${e5.dbVersion})`);
    assert(e5.createdOk && e5.badSaleRejected, '1b. Investment created and invalid sale (> holdings) rejected');
    assert(e5.realizedGain === 40000 && e5.inrRealized === 40000 && e5.inrUnrealized === 50000,
      '1c. Realized (+400) and Unrealized (+500) gains calculated accurately in minor units');
    assert(e5.usdVal === 50000 && e5.zeroAccountingMutations, '1d. Currency isolated and zero artificial transactions/JEs created');

    // 2. E6 Net Worth + Other Assets + E2/E3 Non-Duplication + Snapshots
    await page.goto(`${BASE_URL}/net-worth.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const e6 = await page.evaluate(async () => {
      const { NetWorthEngine } = await import('./js/features/networth/net-worth-engine.js');
      const { LiabilityEngine } = await import('./js/features/liabilities/liability-engine.js');
      const { EmiEngine } = await import('./js/features/emi/emi-engine.js');
      const { store } = await import('./js/core/state.js');
      const { BackupManager } = await import('./js/data/backup.js');

      await store.addAccountAsync({ id: 'acc_e6_inr', name: 'INR Bank', type: 'checking', balance: 5000, currency: 'INR' });
      await LiabilityEngine.createLiability({ id: 'liab_e6_1', name: 'INR Loan', type: 'personal_loan', creditor: 'SBI', originalAmount: 2000, currency: 'INR' });
      await EmiEngine.createSchedule({ id: 'emi_e6_1', liabilityId: 'liab_e6_1', tenureMonths: 6, annualInterestRate: 10 });
      await NetWorthEngine.createOtherAsset({ id: 'oa_e6_1', name: 'Gold Coin', category: 'gold', currentValuation: 1000, currency: 'INR' });

      const snap1 = await NetWorthEngine.captureSnapshot({
        date: '2026-12-08',
        currency: 'INR',
        accounts: store.getState().accounts
      });
      const dupSnap = await NetWorthEngine.captureSnapshot({
        date: '2026-12-08',
        currency: 'INR',
        accounts: store.getState().accounts
      });

      const backup = await BackupManager.createBackupAsync();

      return {
        snapOk: snap1.success,
        dupRejected: !dupSnap.success,
        // Cash 5000 + Inv 1600 + Other 1000 = 7600; Liab 2000 (EMI not double-counted); NetWorth = 5600
        assets: snap1.snapshot?.totalAssetsMinor,
        liabs: snap1.snapshot?.totalLiabilitiesMinor,
        netWorth: snap1.snapshot?.netWorthMinor,
        hasBackupStores: Array.isArray(backup.snapshot.investments) && Array.isArray(backup.snapshot.other_assets) && Array.isArray(backup.snapshot.net_worth_snapshots),
        payload: backup.payload
      };
    });

    assert(e6.snapOk && e6.dupRejected, '2a. Net worth snapshot captured and duplicate date+currency rejected');
    assert(e6.assets === 760000 && e6.liabs === 200000 && e6.netWorth === 560000,
      `2b. Net worth = Assets (7600) - Liabilities (2000) = 5600 without double-counting E3 EMI`);
    assert(e6.hasBackupStores, '2c. Backup export includes E5 investments and E6 other_assets & net_worth_snapshots');

    await ctx1.close();

    // 3. Restore into fresh isolated IDB
    const ctx2 = await browser.createBrowserContext();
    const page2 = await ctx2.newPage();
    await page2.goto(`${BASE_URL}/net-worth.html`, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const rRes = await page2.evaluate(async (payloadStr) => {
      const { Importer } = await import('./js/data/importer.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await Importer.restoreBackupObject(JSON.parse(payloadStr));
      const invs = await idbEngine.getAll('investments');
      const snaps = await idbEngine.getAll('net_worth_snapshots');
      return { resOk: res.success, invCount: invs.length, snapCount: snaps.length };
    }, e6.payload);

    assert(rRes.resOk && rRes.invCount >= 2 && rRes.snapCount >= 1, '3. Backup restored E5 investments and E6 snapshots into fresh IDB');

    await ctx2.close();
    assert(pageErrors === 0, `4. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E5+E6 Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E5+E6 Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
