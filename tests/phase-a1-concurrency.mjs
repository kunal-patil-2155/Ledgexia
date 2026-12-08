/**
 * Ledgexia Intelligence 2.0 — Phase A.1 Concurrency & Rollback Repair Test Suite
 * Exercises real headless Google Chrome + real LedgexiaDB v2 across:
 * 1. editRecurring rollback & overlapping recurring edit scenarios + reload
 * 2. editAccount concurrency with transactions, transfers, deletions & account edits + reload
 * 3. setState(..., true) exclusive lock rejections, rollback & concurrent metadata ops + reload
 * 4. Cross-entity lifecycle conflict guards, goal edits + contributions & cleanup
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8096;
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
        const req = http.get(`${BASE_URL}/dashboard.html`, (res) => resolve(res.statusCode === 200));
        req.on('error', () => resolve(false));
      });
      if (ok) return true;
    } catch {}
    await delay(200);
  }
  throw new Error(`Server failed to respond on port ${TEST_PORT}`);
}

async function navigateAndReady(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
}

async function withIsolatedPage(browser, counters, fn) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (err) => {
    counters.pageErrors++;
    console.error(`    [PageError] ${err.message}`);
  });
  try {
    return await fn(page);
  } finally {
    await ctx.close();
  }
}

(async () => {
  await waitForServer();
  console.log(`[Phase A.1 Concurrency Suite] Server running at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;
  const counters = { pageErrors: 0 };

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

    // =========================================================================
    // SUITE 1: editRecurring ROLLBACK & OVERLAPPING EDITS (6 REQUIRED SCENARIOS)
    // =========================================================================
    console.log('\n=== Suite 1: editRecurring Rollback, Overlapping Edits & Reload ===');
    const recResults = await withIsolatedPage(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/recurring.html`);

      const step1 = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        const baseRec = await store.addRecurringAsync({
          id: 'rec_conc_suite',
          name: 'Original Cloud Sync',
          amount: 19.99,
          frequency: 'monthly',
          category: 'Software',
          status: 'active',
          accountId: 'acc_main_checking'
        });

        // 1. Successful recurring edit
        const okRes = await store.editRecurringAsync('rec_conc_suite', {
          name: 'Updated Cloud Sync',
          amount: 24.99
        });
        const idbAfterOk = await idbEngine.get('recurring', 'rec_conc_suite');
        const memAfterOk = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const s1 = okRes.success === true &&
          idbAfterOk?.name === 'Updated Cloud Sync' && idbAfterOk?.amount === 24.99 &&
          memAfterOk?.name === 'Updated Cloud Sync' && memAfterOk?.amount === 24.99;

        // 2. Failed single recurring edit (abort IDB tx -> complete previous record restored)
        const origTx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTx.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const failRes = await store.editRecurringAsync('rec_conc_suite', {
          name: 'Aborted Cloud Sync',
          amount: 999.00,
          frequency: 'yearly',
          category: 'Entertainment'
        });
        IDBDatabase.prototype.transaction = origTx;

        const idbAfterFail = await idbEngine.get('recurring', 'rec_conc_suite');
        const memAfterFail = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const s2 = failRes.success === false &&
          store.persistenceStatus === 'ERROR' &&
          idbAfterFail?.name === 'Updated Cloud Sync' && idbAfterFail?.amount === 24.99 && idbAfterFail?.frequency === 'monthly' &&
          memAfterFail?.name === 'Updated Cloud Sync' && memAfterFail?.amount === 24.99 && memAfterFail?.frequency === 'monthly';

        // 3. Two overlapping recurring edits (both succeed)
        const [ov1, ov2] = await Promise.all([
          store.editRecurringAsync('rec_conc_suite', { amount: 55.00, name: 'Overlap Renamed' }),
          store.editRecurringAsync('rec_conc_suite', { frequency: 'yearly', category: 'Utilities' })
        ]);
        const idbAfterOv = await idbEngine.get('recurring', 'rec_conc_suite');
        const memAfterOv = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const s3 = ov1.success && ov2.success &&
          idbAfterOv?.amount === 55.00 && idbAfterOv?.name === 'Overlap Renamed' &&
          idbAfterOv?.frequency === 'yearly' && idbAfterOv?.category === 'Utilities' &&
          memAfterOv?.amount === 55.00 && memAfterOv?.frequency === 'yearly';

        // 4. First edit FAILS while second SUCCEEDS (proves complete rollback without clobbering 2nd edit)
        const origTx4 = IDBDatabase.prototype.transaction;
        let hitCount4 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx4.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('recurring')) {
            hitCount4++;
            if (hitCount4 === 1) {
              queueMicrotask(() => { try { tx.abort(); } catch {} });
            }
          }
          return tx;
        };
        const [fFirst, sSecond] = await Promise.all([
          store.editRecurringAsync('rec_conc_suite', { amount: 888.88, name: 'FailedFirstEdit' }),
          store.editRecurringAsync('rec_conc_suite', { frequency: 'weekly', category: 'Housing' })
        ]);
        IDBDatabase.prototype.transaction = origTx4;

        const idbAfter4 = await idbEngine.get('recurring', 'rec_conc_suite');
        const memAfter4 = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const s4 = fFirst.success === false && sSecond.success === true &&
          idbAfter4?.amount === 55.00 && idbAfter4?.name === 'Overlap Renamed' &&
          idbAfter4?.frequency === 'weekly' && idbAfter4?.category === 'Housing' &&
          memAfter4?.amount === 55.00 && memAfter4?.name === 'Overlap Renamed' &&
          memAfter4?.frequency === 'weekly' && memAfter4?.category === 'Housing';

        // 5. First edit SUCCEEDS while second FAILS (IDB never retains failed 2nd edit, memory keeps 1st edit)
        const origTx5 = IDBDatabase.prototype.transaction;
        let hitCount5 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx5.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('recurring')) {
            hitCount5++;
            if (hitCount5 === 2) {
              queueMicrotask(() => { try { tx.abort(); } catch {} });
            }
          }
          return tx;
        };
        const [sFirst, fSecond] = await Promise.all([
          store.editRecurringAsync('rec_conc_suite', { amount: 42.50, name: 'KeepFirstWinner' }),
          store.editRecurringAsync('rec_conc_suite', { amount: 9999.00, frequency: 'quarterly' })
        ]);
        IDBDatabase.prototype.transaction = origTx5;

        const idbAfter5 = await idbEngine.get('recurring', 'rec_conc_suite');
        const memAfter5 = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const s5 = sFirst.success === true && fSecond.success === false &&
          idbAfter5?.amount === 42.50 && idbAfter5?.name === 'KeepFirstWinner' && idbAfter5?.frequency === 'weekly' &&
          memAfter5?.amount === 42.50 && memAfter5?.name === 'KeepFirstWinner' && memAfter5?.frequency === 'weekly';

        return { s1, s2, s3, s4, s5, memAfter4, idbAfter4, memAfter5, idbAfter5, pendingLeft: store._pendingOps.length };
      });

      // 6. Reload page and verify final persisted state in IndexedDB & DOM
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
      const postReload = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const recMem = store.getState().recurring.find(r => r.id === 'rec_conc_suite');
        const recIdb = await idbEngine.get('recurring', 'rec_conc_suite');
        const tbodyText = document.getElementById('recurring-list-tbody')?.textContent || '';
        return {
          matches: recMem?.name === 'KeepFirstWinner' && recMem?.amount === 42.50 && recMem?.frequency === 'weekly' &&
            recIdb?.name === 'KeepFirstWinner' && recIdb?.amount === 42.50 && recIdb?.frequency === 'weekly' &&
            tbodyText.includes('KeepFirstWinner')
        };
      });

      return { ...step1, s6: postReload.matches };
    });

    assert(recResults.s1, 'R1: Successful editRecurringAsync updates both memory and IndexedDB');
    assert(recResults.s2, 'R2: Failed editRecurringAsync restores complete previous recurring record');
    assert(recResults.s3, 'R3: Two overlapping editRecurringAsync calls compose both patches into IndexedDB');
    assert(recResults.s4, 'R4: Overlapping 1st FAIL + 2nd SUCCEED reverts failed fields and keeps 2nd committed edit in memory & IDB');
    assert(recResults.s5, 'R5: Overlapping 1st SUCCEED + 2nd FAIL persists 1st edit cleanly and strips failed 2nd edit in memory & IDB');
    assert(recResults.s6 && recResults.pendingLeft === 0, 'R6: Post-reload IndexedDB & DOM preserve exact recurring state with zero leaked pending ops');

    // =========================================================================
    // SUITE 2: editAccount CONCURRENCY WITH TX, TRANSFERS, DELETIONS & RELOAD
    // =========================================================================
    console.log('\n=== Suite 2: editAccount Concurrency & Mixed Balance/Metadata Integrity ===');
    const accResults = await withIsolatedPage(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/accounts.html`);

      const accStep = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        await store.addAccountAsync({ id: 'acc_m1', name: 'Src Checking', type: 'checking', balance: 1000, institution: 'Bank A' });
        await store.addAccountAsync({ id: 'acc_m2', name: 'Dst Savings', type: 'savings', balance: 500, institution: 'Bank B' });

        // A1: editAccountAsync(metadata fail) + addTransactionAsync(-150 commit)
        const origTx1 = IDBDatabase.prototype.transaction;
        let hit1 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx1.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('accounts')) {
            hit1++;
            if (hit1 === 1) queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [a1Edit, a1Tx] = await Promise.all([
          store.editAccountAsync('acc_m1', { name: 'ShouldRevertName', institution: 'WrongInst' }),
          store.addTransactionAsync({ id: 'tx_a1', description: 'Grocery', amount: 150, type: 'expense', accountId: 'acc_m1', account: 'Src Checking' })
        ]);
        IDBDatabase.prototype.transaction = origTx1;

        const idbA1 = await idbEngine.get('accounts', 'acc_m1');
        const memA1 = store.getState().accounts.find(a => a.id === 'acc_m1');
        const ok1 = a1Edit.success === false && a1Tx.success === true &&
          idbA1?.name === 'Src Checking' && idbA1?.institution === 'Bank A' && idbA1?.balance === 850 &&
          memA1?.name === 'Src Checking' && memA1?.balance === 850;

        // A2: editAccountAsync(metadata commit) + addTransactionAsync(-200 fail) -> IDB must NOT leak -200
        const origTx2 = IDBDatabase.prototype.transaction;
        let hit2 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx2.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('transactions')) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [a2Edit, a2Tx] = await Promise.all([
          store.editAccountAsync('acc_m1', { name: 'Premier Checking' }),
          store.addTransactionAsync({ id: 'tx_a2_fail', description: 'AbortTx', amount: 200, type: 'expense', accountId: 'acc_m1', account: 'Premier Checking' })
        ]);
        IDBDatabase.prototype.transaction = origTx2;

        const idbA2 = await idbEngine.get('accounts', 'acc_m1');
        const memA2 = store.getState().accounts.find(a => a.id === 'acc_m1');
        const ok2 = a2Edit.success === true && a2Tx.success === false &&
          idbA2?.name === 'Premier Checking' && idbA2?.balance === 850 &&
          memA2?.name === 'Premier Checking' && memA2?.balance === 850;

        // A3: editAccountAsync(balance + name FAIL) + transfer(300 acc_m1 -> acc_m2 COMMIT)
        // Starting balance acc_m1=850, acc_m2=500. editAccount attempts balance=2000 (+1150) & name='BadBal' (ABORT).
        // Transfer moves 300 -> acc_m1=550, acc_m2=800.
        const origTx3 = IDBDatabase.prototype.transaction;
        let hit3 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx3.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('accounts')) {
            hit3++;
            if (hit3 === 1) queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [a3Edit, a3Trf] = await Promise.all([
          store.editAccountAsync('acc_m1', { name: 'BadBal', balance: 2000 }),
          store.addTransactionAsync({
            id: 'tx_a3_trf',
            description: 'Transfer M1->M2',
            type: 'transfer',
            amount: 300,
            accountId: 'acc_m1',
            account: 'Premier Checking',
            destinationAccountId: 'acc_m2',
            destinationAccount: 'Dst Savings'
          })
        ]);
        IDBDatabase.prototype.transaction = origTx3;

        const idbA3_1 = await idbEngine.get('accounts', 'acc_m1');
        const idbA3_2 = await idbEngine.get('accounts', 'acc_m2');
        const memA3_1 = store.getState().accounts.find(a => a.id === 'acc_m1');
        const ok3 = a3Edit.success === false && a3Trf.success === true &&
          idbA3_1?.name === 'Premier Checking' && idbA3_1?.balance === 550 &&
          idbA3_2?.balance === 800 && memA3_1?.balance === 550;

        // A4: deleteTransaction(tx_a1 +150 COMMIT) + editAccount(institution FAIL)
        const origTx4 = IDBDatabase.prototype.transaction;
        let hit4 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx4.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('accounts') && !stores.includes('transactions')) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [a4Del, a4Edit] = await Promise.all([
          store.deleteTransactionAsync('tx_a1'),
          store.editAccountAsync('acc_m1', { institution: 'Aborted Bank' })
        ]);
        IDBDatabase.prototype.transaction = origTx4;

        const idbA4 = await idbEngine.get('accounts', 'acc_m1');
        const memA4 = store.getState().accounts.find(a => a.id === 'acc_m1');
        const ok4 = a4Del.success === true && a4Edit.success === false &&
          idbA4?.balance === 700 && idbA4?.institution === 'Bank A' &&
          memA4?.balance === 700 && memA4?.institution === 'Bank A';

        // A5: Two overlapping editAccountAsync metadata updates (1st fail, 2nd succeed)
        const origTx5 = IDBDatabase.prototype.transaction;
        let hit5 = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx5.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('accounts')) {
            hit5++;
            if (hit5 === 1) queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [a5First, a5Second] = await Promise.all([
          store.editAccountAsync('acc_m1', { name: 'RevertedNameX' }),
          store.editAccountAsync('acc_m1', { institution: 'Verified Bank Z' })
        ]);
        IDBDatabase.prototype.transaction = origTx5;

        const idbA5 = await idbEngine.get('accounts', 'acc_m1');
        const memA5 = store.getState().accounts.find(a => a.id === 'acc_m1');
        const ok5 = a5First.success === false && a5Second.success === true &&
          idbA5?.name === 'Premier Checking' && idbA5?.institution === 'Verified Bank Z' &&
          memA5?.name === 'Premier Checking' && memA5?.institution === 'Verified Bank Z' && memA5?.balance === 700;

        return { ok1, ok2, ok3, ok4, ok5, pendingLeft: store._pendingOps.length };
      });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
      const reloadAcc = await page.evaluate(async () => {
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const a1 = await idbEngine.get('accounts', 'acc_m1');
        const a2 = await idbEngine.get('accounts', 'acc_m2');
        return a1?.name === 'Premier Checking' && a1?.institution === 'Verified Bank Z' && a1?.balance === 700 && a2?.balance === 800;
      });

      return { ...accStep, ok6: reloadAcc };
    });

    assert(accResults.ok1, 'A1: Failed editAccountAsync reverts metadata while preserving concurrent tx -150 balance in memory & IDB');
    assert(accResults.ok2, 'A2: Committed editAccountAsync + aborted tx keeps metadata and never leaks uncommitted tx delta to IDB');
    assert(accResults.ok3, 'A3: Failed explicit-balance editAccountAsync reverses balance delta while preserving concurrent transfer in memory & IDB');
    assert(accResults.ok4, 'A4: Concurrent deleteTransactionAsync (+150 commit) + failed editAccountAsync preserves restored balance');
    assert(accResults.ok5, 'A5: Two overlapping editAccountAsync metadata patches handle partial abort cleanly');
    assert(accResults.ok6 && accResults.pendingLeft === 0, 'A6: Post-reload IndexedDB matches exact account balances and metadata');

    // =========================================================================
    // SUITE 3: setState(..., true) LOCKS, ROLLBACK & CONCURRENT METADATA
    // =========================================================================
    console.log('\n=== Suite 3: setState Concurrency, Explicit Locks & Metadata Rollback ===');
    const setStateResults = await withIsolatedPage(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

      const ssStep = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        // S1: Full-state setState rejected explicitly when entity mutation is pending
        const pendingBgt = store.addBudgetAsync({ id: 'bgt_lock_1', category: 'LockTest', limit: 200 });
        const blockedFullSet = await store.setState({
          accounts: [{ id: 'acc_should_not_replace', name: 'Blocked', balance: 1 }],
          transactions: []
        }, true);
        const bgtSettled = await pendingBgt;
        const s1 = blockedFullSet.success === false &&
          bgtSettled.success === true &&
          !store.getState().accounts.some(a => a.id === 'acc_should_not_replace') &&
          Boolean(await idbEngine.get('budgets', 'bgt_lock_1'));

        // S2: Overlapping mutations rejected explicitly while exclusive setState is in flight
        const fullPromise = store.setState({
          accounts: [{ id: 'acc_exclusive_ok', name: 'Exclusive Checking', balance: 5000 }],
          transactions: [],
          budgets: [],
          goals: [],
          recurring: []
        }, true);
        const blockedTx = await store.addTransactionAsync({
          id: 'tx_blocked_by_setstate',
          description: 'Blocked',
          amount: 10,
          type: 'expense',
          accountId: 'acc_exclusive_ok'
        });
        const blockedSecondSet = await store.setState({ settings: { currency: 'GBP' } }, true);
        const fullRes = await fullPromise;
        const s2 = fullRes.success === true &&
          blockedTx.success === false &&
          blockedSecondSet.success === false &&
          store._exclusiveStateLock === false &&
          !store.getState().transactions.some(t => t.id === 'tx_blocked_by_setstate') &&
          Boolean(await idbEngine.get('accounts', 'acc_exclusive_ok'));

        // S3: Failed full-state setState rolls back unconditionally and releases lock
        const origTx3 = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTx3.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const abortedSet = await store.setState({
          accounts: [{ id: 'acc_aborted_ws', name: 'Aborted WS', balance: 999 }],
          transactions: []
        }, true);
        IDBDatabase.prototype.transaction = origTx3;
        const s3 = abortedSet.success === false &&
          store._exclusiveStateLock === false &&
          store.persistenceStatus === 'ERROR' &&
          !store.getState().accounts.some(a => a.id === 'acc_aborted_ws') &&
          Boolean(await idbEngine.get('accounts', 'acc_exclusive_ok'));

        // S4: Concurrent non-entity setState(settings COMMIT) + failing addBudget(ABORT) -> never leaks budget to IDB
        const origTx4 = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx4.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('budgets')) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [metaOk, bgtFail] = await Promise.all([
          store.setState({ settings: { currency: 'EUR' } }, true),
          store.addBudgetAsync({ id: 'bgt_no_leak', category: 'ShouldNotLeak', limit: 300 })
        ]);
        IDBDatabase.prototype.transaction = origTx4;
        const appCacheMeta = await idbEngine.get('app_cache', 'workspace_meta');
        const idbLeakCheck = await idbEngine.get('budgets', 'bgt_no_leak');
        const s4 = metaOk.success === true && bgtFail.success === false &&
          store.getState().settings.currency === 'EUR' &&
          appCacheMeta?.settings?.currency === 'EUR' &&
          idbLeakCheck === null &&
          !store.getState().budgets.some(b => b.id === 'bgt_no_leak');

        // S5: Concurrent non-entity setState(settings ABORT) + addBudget(COMMIT) -> settings reverted despite seq!=seq, budget preserved!
        const origTx5 = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx5.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('app_cache')) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [metaFail, bgtOk] = await Promise.all([
          store.setState({ settings: { currency: 'JPY' } }, true),
          store.addBudgetAsync({ id: 'bgt_keep_ok', category: 'SurviveMetaAbort', limit: 450 })
        ]);
        IDBDatabase.prototype.transaction = origTx5;
        const idbBgtOk = await idbEngine.get('budgets', 'bgt_keep_ok');
        const s5 = metaFail.success === false && bgtOk.success === true &&
          store.getState().settings.currency === 'EUR' &&
          Boolean(idbBgtOk) &&
          store.getState().budgets.some(b => b.id === 'bgt_keep_ok');

        return { s1, s2, s3, s4, s5, pendingLeft: store._pendingOps.length };
      });

      return ssStep;
    });

    assert(setStateResults.s1, 'S1: Full-state setState rejected cleanly when entity write is pending without corrupting state');
    assert(setStateResults.s2, 'S2: Overlapping writes rejected cleanly while exclusive setState is in flight');
    assert(setStateResults.s3, 'S3: Failed full-state setState rolls back unconditionally and releases exclusive lock');
    assert(setStateResults.s4, 'S4: Non-entity setState(settings) commit alongside aborted addBudget never leaks uncommitted budget into IDB');
    assert(setStateResults.s5 && setStateResults.pendingLeft === 0, 'S5: Failed non-entity setState rolls back currency despite concurrent addBudgetAsync commit');

    // =========================================================================
    // SUITE 4: GENERAL CONCURRENCY & LIFECYCLE GUARDS ACROSS ENTITIES
    // =========================================================================
    console.log('\n=== Suite 4: Lifecycle Conflicts & Cross-Entity Concurrency Integrity ===');
    const genResults = await withIsolatedPage(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

      const gStep = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        // Double concurrent failure in Promise.all (verify second failure does NOT resurrect first failed tx via stale prevState!)
        const origTxDbl = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTxDbl.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const [dblTx, dblBgt] = await Promise.all([
          store.addTransactionAsync({ id: 'tx_dbl_fail', description: 'DblFail1', amount: 123, type: 'expense', accountId: 'acc_main_checking', account: 'Apex Premier Checking' }),
          store.addBudgetAsync({ id: 'bgt_dbl_fail', category: 'DblFail2', limit: 222 })
        ]);
        IDBDatabase.prototype.transaction = origTxDbl;
        const gDblFail = dblTx.success === false && dblBgt.success === false &&
          !store.getState().transactions.some(t => t.id === 'tx_dbl_fail') &&
          !store.getState().budgets.some(b => b.id === 'bgt_dbl_fail') &&
          !(await idbEngine.get('transactions', 'tx_dbl_fail')) &&
          !(await idbEngine.get('budgets', 'bgt_dbl_fail'));

        // Lifecycle conflict guard: delete while edit pending; overlapping same-tx edits
        const seedRec = store.getState().recurring[0];
        const pRecEdit = store.editRecurringAsync(seedRec.id, { amount: 30 });
        const recDelBlocked = await store.deleteRecurringAsync(seedRec.id);
        const pRecEditDone = await pRecEdit;

        const seedTx = store.getState().transactions[0];
        const pTxEdit = store.editTransactionAsync(seedTx.id, { description: 'Tx Lock 1' });
        const txEditBlocked = await store.editTransactionAsync(seedTx.id, { description: 'Tx Lock 2' });
        const pTxEditDone = await pTxEdit;

        const gConflicts = recDelBlocked.success === false &&
          pRecEditDone.success === true &&
          Boolean(await idbEngine.get('recurring', seedRec.id)) &&
          txEditBlocked.success === false &&
          pTxEditDone.success === true &&
          (await idbEngine.get('transactions', seedTx.id))?.description === 'Tx Lock 1';

        // Overlapping editGoal (metadata FAIL) + contributeGoal (COMMIT)
        const baseAcc = store.getState().accounts.find(a => a.id === 'acc_main_checking');
        const baseGol = store.getState().goals[0];
        const origAccBal = baseAcc.balance;
        const origGolTitle = baseGol.title;
        const origGolAmt = baseGol.currentAmount;

        const origTxG = IDBDatabase.prototype.transaction;
        let hitG = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTxG.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('goals')) {
            hitG++;
            if (hitG === 1) queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [gEditFail, gContribOk] = await Promise.all([
          store.editGoalAsync(baseGol.id, { title: 'ShouldRevertGoalTitle' }),
          store.contributeGoalAsync(baseGol.id, 50, baseAcc.id)
        ]);
        IDBDatabase.prototype.transaction = origTxG;

        const memGol = store.getState().goals.find(g => g.id === baseGol.id);
        const idbGol = await idbEngine.get('goals', baseGol.id);
        const idbAcc = await idbEngine.get('accounts', baseAcc.id);
        const gGoalOk = gEditFail.success === false && gContribOk.success === true &&
          memGol?.title === origGolTitle && idbGol?.title === origGolTitle &&
          memGol?.currentAmount === Math.round((origGolAmt + 50) * 100) / 100 &&
          idbGol?.currentAmount === Math.round((origGolAmt + 50) * 100) / 100 &&
          idbAcc?.balance === Math.round((origAccBal - 50) * 100) / 100;

        return { gDblFail, gConflicts, gGoalOk, durable: await store.waitForPersistence(), pendingLeft: store._pendingOps.length };
      });

      return gStep;
    });

    assert(genResults.gDblFail, 'G1: Double concurrent IDB abort restores both failed entities with zero stale prevState resurrection');
    assert(genResults.gConflicts, 'G2: Conflicting same-ID delete-during-edit and overlapping same-transaction edits rejected explicitly');
    assert(genResults.gGoalOk && genResults.durable && genResults.pendingLeft === 0, 'G3: Failed editGoalAsync preserves concurrent contributeGoalAsync amount and account deduction in memory & IDB');
    assert(counters.pageErrors === 0, `Zero uncaught browser page errors or unhandled rejections (observed=${counters.pageErrors})`);

    console.log(`\n======================================================`);
    console.log(`[Phase A.1 Concurrency Suite Summary] ${passed} Passed, ${failed} Failed.`);
    console.log(`======================================================\n`);

    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('[Phase A.1 Concurrency Suite] Exception:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
