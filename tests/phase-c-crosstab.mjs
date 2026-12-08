/**
 * Ledgexia Phase C — Cross-Tab Concurrency & Data Consistency Test Suite
 * Uses real headless Google Chrome with multiple tabs sharing the same BrowserContext (IndexedDB + BroadcastChannel).
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8098;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(TEST_PORT) },
  stdio: 'ignore'
});

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer(retries = 25) {
  for (let i = 0; i < retries; i++) {
    try {
      const ok = await new Promise((resolve) => {
        const req = http.get(`${BASE_URL}/dashboard.html`, (res) => { res.resume(); resolve(res.statusCode === 200); });
        req.on('error', () => resolve(false));
      });
      if (ok) return true;
    } catch {}
    await delay(200);
  }
  throw new Error(`Server failed to respond on port ${TEST_PORT}`);
}

async function openTab(ctx, url = `${BASE_URL}/accounts.html`) {
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
  return page;
}

async function runTests() {
  await waitForServer();
  console.log(`[Phase C Cross-Tab Suite] Server running at ${BASE_URL}\n`);

  let browser;
  let passed = 0;
  let failed = 0;
  let pageErrors = 0;

  const assert = (cond, msg) => {
    if (cond) {
      console.log(`  ✓ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${msg}`);
      failed++;
    }
  };

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
    });

    const ctx = await browser.createBrowserContext();
    const tabA = await openTab(ctx);
    const tabB = await openTab(ctx);
    tabA.on('pageerror', () => pageErrors++);
    tabB.on('pageerror', () => pageErrors++);

    // Seed clean shared workspace in Tab A
    await tabA.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      await store.setState({ accounts: [], transactions: [], budgets: [], goals: [], recurring: [] }, true);
      await store.addAccountAsync({ id: 'acc_c1', name: 'Shared Checking', type: 'checking', balance: 2000, currency: 'USD' });
      await store.addAccountAsync({ id: 'acc_c2', name: 'Shared Savings', type: 'savings', balance: 1000, currency: 'USD' });
    });
    await delay(250);

    // 1. Live BroadcastChannel sync: Tab B refreshes from IndexedDB automatically
    const tabBHasSeed = await tabB.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      return store.getState().accounts.length === 2 && store.getState().accounts[0].balance === 2000;
    });
    assert(tabBHasSeed, '1. BroadcastChannel notifies Tab B and refreshes authoritative state from IndexedDB');

    // 2. Simultaneous writes from Tab A & Tab B: one commits, stale one is rejected & refreshed
    const [resA, resB] = await Promise.all([
      tabA.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        return await store.addTransactionAsync({ id: 'tx_sim_a', description: 'Sim A', type: 'expense', category: 'Dining', amount: 50, accountId: 'acc_c1' });
      }),
      tabB.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        return await store.addTransactionAsync({ id: 'tx_sim_b', description: 'Sim B', type: 'expense', category: 'Dining', amount: 75, accountId: 'acc_c1' });
      })
    ]);
    await delay(200);
    const oneWonOneStale = (resA.success && !resB.success && resB.staleConflict) || (resB.success && !resA.success && resA.staleConflict);
    assert(oneWonOneStale, '2. Simultaneous writes from two tabs prevent silent overwrite via stale-state conflict detection');

    // 3. Multiple mutations in same tab + concurrent account/transfer updates
    const multiSameTab = await tabA.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const r1 = await store.addTransactionAsync({ id: 'tx_seq_1', description: 'Seq 1', type: 'income', category: 'Income', amount: 200, accountId: 'acc_c1' });
      const r2 = await store.addTransactionAsync({ id: 'tx_seq_2', description: 'Transfer', type: 'transfer', category: 'Transfer', amount: 100, accountId: 'acc_c1', destinationAccountId: 'acc_c2' });
      const r3 = await store.editAccountAsync('acc_c2', { name: 'Shared Savings Updated' });
      return r1.success && r2.success && r3.success && store.getState().journalEntries.some(e => e.referenceTransactionId === 'tx_seq_2');
    });
    await delay(200);
    assert(multiSameTab, '3. Multiple sequential mutations, transfers, and account updates commit cleanly with journal postings');

    // 4. Stale-state conflict detection when BroadcastChannel is delayed/missed
    const staleManual = await tabB.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      store.crossTab.setKnownVersion(0); // Force stale version
      const r = await store.editAccountAsync('acc_c1', { balance: 99999 });
      return { success: r.success, staleConflict: r.staleConflict, balanceAfterRefresh: store.getState().accounts.find(a => a.id === 'acc_c1')?.balance };
    });
    assert(!staleManual.success && staleManual.staleConflict && staleManual.balanceAfterRefresh !== 99999,
      '4. Stale tab write is rejected before overwriting newer data and refreshes from IndexedDB');

    // 5. Tab termination during coordination: Tab C acquires lock, closes mid-flight -> Tab B still acquires lock
    const tabC = await openTab(ctx);
    tabC.on('pageerror', () => pageErrors++);
    // Start a long-running lock in Tab C, then close Tab C
    tabC.evaluate(() => {
      navigator.locks.request('ledgexia_write_lock', () => new Promise(r => setTimeout(r, 30000)));
    }).catch(() => {});
    await delay(100);
    await tabC.close();
    const afterCrashWrite = await tabB.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      return await store.addBudgetAsync({ id: 'bgt_after_crash', category: 'Travel', limit: 500, period: '2026-11' });
    });
    assert(afterCrashWrite.success === true, '5. Terminating a tab holding the Web Lock releases coordination cleanly for other tabs');

    // 6. Lock timeout and recovery
    const timeoutRes = await tabA.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const prevTimeout = store.crossTab.lockTimeoutMs;
      store.crossTab.lockTimeoutMs = 150;
      let releaseHolder;
      const holderPromise = navigator.locks.request('ledgexia_write_lock', () => new Promise(r => { releaseHolder = r; }));
      await new Promise(r => setTimeout(r, 30));
      let timedOutErr = null;
      try {
        await store.crossTab.withWriteLock('test', async () => 'should_not_run');
      } catch (e) {
        timedOutErr = e.message;
      }
      releaseHolder();
      await holderPromise;
      store.crossTab.lockTimeoutMs = prevTimeout;
      const recovered = await store.crossTab.withWriteLock('test', async () => 'recovered_ok');
      return { timedOutErr, recovered };
    });
    assert(Boolean(timeoutRes.timedOutErr) && timeoutRes.recovered === 'recovered_ok',
      '6. Lock timeout rejects cleanly without deadlock and recovers once lock is released');

    // 7. IndexedDB transaction abort & rollback does not bump version or corrupt state
    const abortRes = await tabA.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const verBefore = await store.crossTab.readAuthoritativeVersion();
      const origTx = IDBDatabase.prototype.transaction;
      let aborted = false;
      IDBDatabase.prototype.transaction = function(stores, mode) {
        const tx = origTx.call(this, stores, mode);
        if (!aborted && mode === 'readwrite') {
          aborted = true;
          setTimeout(() => { try { tx.abort(); } catch {} }, 0);
        }
        return tx;
      };
      const res = await store.addAccountAsync({ id: 'acc_abort_c', name: 'Abort C', type: 'checking', balance: 100 });
      IDBDatabase.prototype.transaction = origTx;
      const verAfter = await store.crossTab.readAuthoritativeVersion();
      return { success: res.success, verUnchanged: verBefore === verAfter, notInMem: !store.getState().accounts.some(a => a.id === 'acc_abort_c') };
    });
    assert(!abortRes.success && abortRes.verUnchanged && abortRes.notInMem,
      '7. IndexedDB tx.abort() rolls back memory and does not advance workspace_version');

    // 8. BroadcastChannel unavailable + duplicate/delayed notifications + IDB lease fallback
    const fallbackRes = await tabA.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      store.crossTab.close();
      const origBC = window.BroadcastChannel;
      window.BroadcastChannel = undefined;
      store.crossTab.init({ onRemoteChange: () => store.refreshFromIndexedDB() });
      const res = await store.addGoalAsync({ id: 'gol_no_bc', title: 'No BC Goal', targetAmount: 1000, currentAmount: 0 });
      // Also test IDB lease fallback directly
      const leaseOk = await store.crossTab._withIdbLeaseLock(async () => 'lease_ok');
      window.BroadcastChannel = origBC;
      store.crossTab.close();
      store.crossTab.init({ onRemoteChange: () => store.refreshFromIndexedDB() });
      return { goalOk: res.success, leaseOk };
    });
    assert(fallbackRes.goalOk && fallbackRes.leaseOk === 'lease_ok',
      '8. Graceful degradation when BroadcastChannel is unavailable and IndexedDB lease fallback works');

    // 9. Reopen new tab & verify authoritative IndexedDB hydration + Stage 3 disabled
    const tabD = await openTab(ctx);
    tabD.on('pageerror', () => pageErrors++);
    const reopenRes = await tabD.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      return {
        hasGoal: store.getState().goals.some(g => g.id === 'gol_no_bc'),
        hasBudget: store.getState().budgets.some(b => b.id === 'bgt_after_crash'),
        stage3Disabled: store.getState().accountingConfig?.DERIVED_BALANCES_ENABLED !== true &&
          store.getState().accountingConfig?.derivedBalancesEnabled !== true
      };
    });
    assert(reopenRes.hasGoal && reopenRes.hasBudget && reopenRes.stage3Disabled,
      '9. Reopened tab hydrates latest committed state from IndexedDB and keeps Stage 3 disabled');

    assert(pageErrors === 0, `10. Zero uncaught browser page errors during Phase C suite (observed=${pageErrors})`);

    console.log(`\n======================================================`);
    console.log(`[Phase C Cross-Tab Suite Summary] ${passed} Passed, ${failed} Failed.`);
    console.log(`======================================================\n`);
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('[Phase C Cross-Tab Suite] Exception:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
}

runTests();
