/**
 * Ledgexia Intelligence 2.0 - Real IndexedDB Browser Persistence Test Suite
 * Executes 15 comprehensive UI, failure-recovery, migration, and authoritative-export
 * scenarios in real Google Chrome via Puppeteer against real IndexedDB (LedgexiaDB v2).
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8097;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

console.log(`[Real IDB Persistence Suite] Launching HTTP server on port ${TEST_PORT} & headless Chrome...`);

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

async function navigateAndReady(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
}

async function reloadAndReady(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
}

(async () => {
  await waitForServer();
  console.log(`[Real IDB Persistence Suite] Server verified live at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;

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
    page.on('console', msg => {
      const txt = msg.text();
      if (txt.includes('STATE MUTATION') || txt.includes('DOM UPDATE')) return;
      console.log(`    [Browser Console] ${txt}`);
    });
    page.on('pageerror', err => {
      console.error(`    [Browser Page Error] ${err.message}`);
    });

    // =========================================================================
    // SCENARIO 10 (First, on clean browser profile): Fresh install + 3 repeated reloads
    // =========================================================================
    console.log('\n--- Scenario 1 (Req 10): Fresh Installation -> Repeated Reloads (No Re-Migration) ---');
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

    const freshMeta = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const migStatus = await idbEngine.get('meta', 'migration_status');
      const authStore = await idbEngine.get('meta', 'authoritative_store');
      const txs = await idbEngine.getAll('transactions');
      const accs = await idbEngine.getAll('accounts');
      return { migStatus, authStore, txCount: txs.length, accCount: accs.length };
    });

    assert(freshMeta.migStatus?.value === 'COMPLETED', 'S1.1: Fresh install marks meta.migration_status = COMPLETED');
    assert(freshMeta.authStore?.value === 'indexeddb', 'S1.2: Fresh install marks meta.authoritative_store = indexeddb');
    assert(freshMeta.txCount === 5 && freshMeta.accCount === 4, 'S1.3: Fresh install seeded all initial records into IndexedDB');

    let migrationTriggeredOnReload = false;
    for (let r = 1; r <= 3; r++) {
      await reloadAndReady(page);
      const needed = await page.evaluate(async () => {
        const { migrationEngine } = await import('./js/data/migration.js');
        return await migrationEngine.isMigrationNeeded();
      });
      if (needed) migrationTriggeredOnReload = true;
    }
    assert(migrationTriggeredOnReload === false, 'S1.4: Repeated reloads (3x) never re-trigger migration');

    // =========================================================================
    // SCENARIO 2 (Reqs 1, 9): Actual UI Transaction Creation + Commit-Gated Toast + Reload
    // =========================================================================
    console.log('\n--- Scenario 2 (Reqs 1, 9): Actual UI Transaction Creation -> Commit-Gated Toast -> Reload ---');
    await navigateAndReady(page, `${BASE_URL}/transactions.html`);

    const preAddChecking = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { Toast } = await import('./js/components/toast.js');
      const { store } = await import('./js/core/state.js');
      const acc = await idbEngine.get('accounts', 'acc_main_checking');

      // Spy on Toast.show to verify success toast only runs AFTER persistenceStatus === 'SAVED' and IDB has record
      window.__TOAST_AUDIT__ = [];
      const origShow = Toast.show.bind(Toast);
      Toast.show = function(opts) {
        window.__TOAST_AUDIT__.push({
          type: opts.type,
          title: opts.title,
          persistenceStatusAtToast: store.persistenceStatus,
          txCountInMemory: store.getState().transactions.length
        });
        return origShow(opts);
      };

      return acc ? acc.balance : null;
    });

    await page.click('button[data-action="add-transaction"]');
    await delay(250);
    await page.type('#tx-description', 'UI Audited Groceries');
    await page.select('#tx-type', 'expense');
    await page.type('#tx-amount', '125.50');
    await page.select('#tx-category', 'Groceries');
    await page.click('#tx-submit-btn');

    // Wait for modal to close asynchronously after real IDB commit
    await page.waitForFunction(() => {
      const dialog = document.getElementById('custom-dynamic-modal');
      return !dialog || !dialog.hasAttribute('open');
    }, { timeout: 5000 });

    const toastAudit = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const allTxs = await idbEngine.getAll('transactions');
      return {
        toasts: window.__TOAST_AUDIT__,
        inIdbNow: allTxs.some(t => t.description === 'UI Audited Groceries' && t.amount === 125.50)
      };
    });

    const successToast = toastAudit.toasts.find(t => t.type === 'success' && t.title === 'Transaction Saved');
    assert(Boolean(successToast), 'S2.1: Success toast emitted after UI transaction submit');
    assert(successToast?.persistenceStatusAtToast === 'SAVED', 'S2.2: Success toast fired ONLY after store.persistenceStatus === SAVED');
    assert(toastAudit.inIdbNow === true, 'S2.3: Created transaction present in IndexedDB');

    await reloadAndReady(page);
    const afterCreateReload = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const txs = await idbEngine.getAll('transactions');
      const acc = await idbEngine.get('accounts', 'acc_main_checking');
      return {
        domHasRow: document.getElementById('transactions-table-body')?.textContent.includes('UI Audited Groceries'),
        tx: txs.find(t => t.description === 'UI Audited Groceries'),
        checkingBalance: acc?.balance
      };
    });

    assert(afterCreateReload.domHasRow === true, 'S2.4: UI-created transaction rendered in DOM after reload');
    assert(afterCreateReload.tx?.amount === 125.50, 'S2.5: UI-created transaction persisted in IndexedDB transactions store');
    assert(afterCreateReload.checkingBalance === Math.round((preAddChecking - 125.50) * 100) / 100,
      `S2.6: Account balance persisted atomically in IndexedDB accounts store (${afterCreateReload.checkingBalance})`);

    // =========================================================================
    // SCENARIO 3 (Req 2): Actual UI Transaction Editing & Reload
    // =========================================================================
    console.log('\n--- Scenario 3 (Req 2): Actual UI Transaction Editing -> Reload ---');
    const createdTxId = afterCreateReload.tx.id;
    await page.click(`button[data-action="edit-transaction-record"][data-id="${createdTxId}"]`);
    await page.waitForSelector('#edit-transaction-form', { timeout: 5000 });

    await page.evaluate(() => {
      document.getElementById('edit-tx-description').value = '';
      document.getElementById('edit-tx-amount').value = '';
    });
    await page.type('#edit-tx-description', 'UI Edited Groceries');
    await page.type('#edit-tx-amount', '200.00');
    await page.click('#edit-tx-submit-btn');

    await page.waitForFunction(() => {
      const dialog = document.getElementById('custom-dynamic-modal');
      return !dialog || !dialog.hasAttribute('open');
    }, { timeout: 5000 });

    await reloadAndReady(page);
    const afterEditReload = await page.evaluate(async (txId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const tx = await idbEngine.get('transactions', txId);
      const acc = await idbEngine.get('accounts', 'acc_main_checking');
      return {
        domHasEdited: document.getElementById('transactions-table-body')?.textContent.includes('UI Edited Groceries'),
        tx,
        checkingBalance: acc?.balance
      };
    }, createdTxId);

    assert(afterEditReload.domHasEdited === true, 'S3.1: UI-edited transaction rendered in DOM after reload');
    assert(afterEditReload.tx?.description === 'UI Edited Groceries' && afterEditReload.tx?.amount === 200,
      'S3.2: UI-edited transaction fields persisted in IndexedDB');
    assert(afterEditReload.checkingBalance === Math.round((preAddChecking - 200.00) * 100) / 100,
      'S3.3: Account balance reconciled after UI transaction edit');

    // =========================================================================
    // SCENARIO 4 (Req 3): Actual UI Transaction Deletion & Reload (No Resurrection)
    // =========================================================================
    console.log('\n--- Scenario 4 (Req 3): Actual UI Transaction Deletion -> Reload ---');
    await page.click(`button[data-action="delete-transaction-record"][data-id="${createdTxId}"]`);
    await page.waitForSelector('#confirm-delete-btn', { timeout: 5000 });
    await page.click('#confirm-delete-btn');

    await page.waitForFunction(() => {
      const dialog = document.getElementById('custom-dynamic-modal');
      return !dialog || !dialog.hasAttribute('open');
    }, { timeout: 5000 });

    await reloadAndReady(page);
    const afterDeleteReload = await page.evaluate(async (txId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const txs = await idbEngine.getAll('transactions');
      const acc = await idbEngine.get('accounts', 'acc_main_checking');
      return {
        domRemoved: !document.getElementById('transactions-table-body')?.textContent.includes('UI Edited Groceries'),
        idbRemoved: !txs.some(t => t.id === txId),
        checkingBalance: acc?.balance
      };
    }, createdTxId);

    assert(afterDeleteReload.domRemoved === true, 'S4.1: UI-deleted transaction absent from DOM after reload');
    assert(afterDeleteReload.idbRemoved === true, 'S4.2: UI-deleted transaction physically deleted from IndexedDB (no resurrection)');
    assert(afterDeleteReload.checkingBalance === preAddChecking, 'S4.3: Account balance restored in IndexedDB after UI delete');

    // =========================================================================
    // SCENARIO 5 (Req 8): Modal Behavior & Rollback on Real IDB Transaction Abort
    // =========================================================================
    console.log('\n--- Scenario 5 (Req 8): UI Modal Stays Open & State Rolls Back on Real IDB Abort ---');
    await page.evaluate(async () => {
      const { Toast } = await import('./js/components/toast.js');
      window.__FAIL_TEST_TOASTS__ = [];
      const origShow = Toast.show.bind(Toast);
      Toast.show = (opts) => {
        window.__FAIL_TEST_TOASTS__.push(opts);
        return origShow(opts);
      };
      // Force real IndexedDB transaction abort at IDBDatabase layer
      window.__ORIG_IDB_TX__ = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = window.__ORIG_IDB_TX__.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
    });

    await page.click('button[data-action="add-transaction"]');
    await delay(200);
    await page.type('#tx-description', 'Aborted UI Tx');
    await page.select('#tx-type', 'expense');
    await page.type('#tx-amount', '999.00');
    await page.click('#tx-submit-btn');
    await delay(400);

    const modalAbortResult = await page.evaluate(async () => {
      IDBDatabase.prototype.transaction = window.__ORIG_IDB_TX__;
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const dialog = document.getElementById('custom-dynamic-modal');
      const errEl = document.getElementById('tx-form-error');
      const submitBtn = document.getElementById('tx-submit-btn');
      const txs = await idbEngine.getAll('transactions');
      return {
        modalStillOpen: Boolean(dialog && dialog.hasAttribute('open')),
        inlineErrVisible: Boolean(errEl && errEl.style.display !== 'none' && errEl.textContent.length > 0),
        submitReenabled: Boolean(submitBtn && !submitBtn.disabled),
        rolledBackInMemory: !store.getState().transactions.some(t => t.description === 'Aborted UI Tx'),
        absentInIdb: !txs.some(t => t.description === 'Aborted UI Tx'),
        hadSuccessToast: window.__FAIL_TEST_TOASTS__.some(t => t.type === 'success'),
        hadErrorToast: window.__FAIL_TEST_TOASTS__.some(t => t.type === 'error'),
        status: store.persistenceStatus,
        healthStatus: idbEngine.getHealth().status
      };
    });

    assert(modalAbortResult.modalStillOpen === true, 'S5.1: Modal did NOT close prematurely when IndexedDB aborted');
    assert(modalAbortResult.inlineErrVisible === true && modalAbortResult.submitReenabled === true,
      'S5.2: Inline error displayed and submit button re-enabled for retry');
    assert(modalAbortResult.rolledBackInMemory === true && modalAbortResult.absentInIdb === true,
      'S5.3: Aborted transaction rolled back from memory and absent in IndexedDB');
    assert(modalAbortResult.hadSuccessToast === false && modalAbortResult.hadErrorToast === true,
      'S5.4: Error toast shown with zero false-positive success toast');
    assert(modalAbortResult.status === 'ERROR' && modalAbortResult.healthStatus === 'DEGRADED',
      'S5.5: Store status is ERROR and IDB health accurately reflects DEGRADED');

    // =========================================================================
    // SCENARIO 6 (Req 4): Budget UI Creation, Edit Failure Rollback & Reload
    // =========================================================================
    console.log('\n--- Scenario 6 (Req 4): Budget UI Create -> Reload -> Real Abort on Edit Budget ---');
    await navigateAndReady(page, `${BASE_URL}/budgets.html`);
    await page.click('button[data-action="create-budget"]');
    await delay(200);
    await page.select('#bgt-category', 'Transportation');
    await page.type('#bgt-limit', '450');
    await page.click('#bgt-create-submit-btn');

    await page.waitForFunction(() => {
      const dialog = document.getElementById('custom-dynamic-modal');
      return !dialog || !dialog.hasAttribute('open');
    }, { timeout: 5000 });

    await reloadAndReady(page);
    const createdBudget = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('budgets');
      return all.find(b => b.category === 'Transportation' && b.limit === 450);
    });
    assert(Boolean(createdBudget), 'S6.1: Budget created via UI persisted in IndexedDB across reload');

    // Trigger real IDB abort on editBudget & verify rollback
    const budgetFailureRes = await page.evaluate(async (bgtId) => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = origTx.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
      const editRes = await store.editBudgetAsync(bgtId, { limit: 9999, allocated: 9999 });
      IDBDatabase.prototype.transaction = origTx;

      const memBudget = store.getState().budgets.find(b => b.id === bgtId);
      const idbBudget = await idbEngine.get('budgets', bgtId);
      return {
        editSuccess: editRes.success,
        memRolledBack: memBudget?.limit === 450,
        idbUnchanged: idbBudget?.limit === 450,
        status: store.persistenceStatus
      };
    }, createdBudget.id);

    assert(budgetFailureRes.editSuccess === false && budgetFailureRes.status === 'ERROR',
      'S6.2: Failed editBudget returns { success: false } and sets ERROR status');
    assert(budgetFailureRes.memRolledBack === true && budgetFailureRes.idbUnchanged === true,
      'S6.3: Failed editBudget rolled back in-memory state and kept IDB limit at 450');

    // =========================================================================
    // SCENARIO 7 (Req 5): Goal UI Creation, Failure Rollback & Reload
    // =========================================================================
    console.log('\n--- Scenario 7 (Req 5): Goal UI Create -> Reload -> Real Abort Failure ---');
    await navigateAndReady(page, `${BASE_URL}/goals.html`);
    await page.click('button[data-action="add-goal"]');
    await delay(200);
    await page.type('#gol-title', 'UI Audited Goal');
    await page.type('#gol-target', '8000');
    await page.click('#gol-create-submit-btn');

    await page.waitForFunction(() => {
      const dialog = document.getElementById('custom-dynamic-modal');
      return !dialog || !dialog.hasAttribute('open');
    }, { timeout: 5000 });

    await reloadAndReady(page);
    const goalAfterReload = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const goals = await idbEngine.getAll('goals');
      return goals.find(g => g.title === 'UI Audited Goal' && g.targetAmount === 8000);
    });
    assert(Boolean(goalAfterReload), 'S7.1: UI-created goal persisted in IndexedDB across reload');

    const goalFailRes = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = origTx.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
      const res = await store.addGoalAsync({ title: 'Aborted Goal', targetAmount: 1000 });
      IDBDatabase.prototype.transaction = origTx;

      const idbGoals = await idbEngine.getAll('goals');
      return {
        success: res.success,
        memClean: !store.getState().goals.some(g => g.title === 'Aborted Goal'),
        idbClean: !idbGoals.some(g => g.title === 'Aborted Goal'),
        status: store.persistenceStatus
      };
    });
    assert(goalFailRes.success === false && goalFailRes.memClean && goalFailRes.idbClean,
      'S7.2: Goal creation persistence failure rolled back memory and stayed absent in IndexedDB');

    // =========================================================================
    // SCENARIO 8 (Req 6): Recurring Status Change via UI & Failure Rollback
    // =========================================================================
    console.log('\n--- Scenario 8 (Req 6): Recurring UI Toggle -> Reload -> Real Abort on Toggle ---');
    await navigateAndReady(page, `${BASE_URL}/recurring.html`);
    const targetRecId = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('recurring');
      return all[0]?.id;
    });

    await page.click(`button[data-action="toggle-recurring"][data-id="${targetRecId}"]`);
    await delay(400);
    await reloadAndReady(page);

    const toggledRecAfterReload = await page.evaluate(async (recId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      return await idbEngine.get('recurring', recId);
    }, targetRecId);
    assert(toggledRecAfterReload?.status === 'paused', 'S8.1: UI recurring status toggle ("paused") persisted in IndexedDB');

    const recFailRes = await page.evaluate(async (recId) => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = origTx.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
      const res = await store.toggleRecurringStatusAsync(recId);
      IDBDatabase.prototype.transaction = origTx;

      const memRec = store.getState().recurring.find(r => r.id === recId);
      const idbRec = await idbEngine.get('recurring', recId);
      return {
        success: res.success,
        memRolledBack: memRec?.status === 'paused',
        idbUnchanged: idbRec?.status === 'paused',
        status: store.persistenceStatus
      };
    }, targetRecId);

    assert(recFailRes.success === false && recFailRes.status === 'ERROR',
      'S8.2: Failed toggleRecurringStatus returns { success: false } and sets ERROR status');
    assert(recFailRes.memRolledBack && recFailRes.idbUnchanged,
      'S8.3: Failed toggleRecurringStatus rolled back status to "paused" in memory & IDB');

    // =========================================================================
    // SCENARIO 9 (Req 12): Actual localStorage Quota Failure Injection
    // =========================================================================
    console.log('\n--- Scenario 9 (Req 12): Real localStorage QuotaExceededError -> IDB Succeeds ---');
    await navigateAndReady(page, `${BASE_URL}/transactions.html`);
    const quotaResult = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const origSetItem = Storage.prototype.setItem;

      Storage.prototype.setItem = function() {
        const err = new Error('QuotaExceededError: DOM Exception 22');
        err.name = 'QuotaExceededError';
        throw err;
      };

      const res = await store.addTransactionAsync({
        description: 'Quota Resilient Tx',
        amount: 77.25,
        type: 'expense',
        category: 'General',
        accountId: 'acc_main_checking',
        account: 'Apex Premier Checking'
      });

      Storage.prototype.setItem = origSetItem;
      const txs = await idbEngine.getAll('transactions');
      return {
        success: res.success,
        inIdb: txs.some(t => t.description === 'Quota Resilient Tx' && t.amount === 77.25),
        status: store.persistenceStatus,
        health: idbEngine.getHealth().status
      };
    });

    assert(quotaResult.success === true && quotaResult.inIdb === true,
      'S9.1: Transaction persisted to IndexedDB while Storage.prototype.setItem threw QuotaExceededError');
    assert(quotaResult.status === 'SAVED' && quotaResult.health === 'HEALTHY',
      'S9.2: Store & IDB health remain SAVED / HEALTHY despite localStorage quota exhaustion');

    // =========================================================================
    // SCENARIO 10 (Req 11): Stale localStorage NEVER Overwrites Newer IndexedDB on Reload
    // =========================================================================
    console.log('\n--- Scenario 10 (Req 11): Stale localStorage with Newer IndexedDB Records ---');
    await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      // Simulate stale localStorage with only 1 old transaction AND even remove migration_status
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({
        accounts: [{ id: 'stale_acc', name: 'Stale Account', balance: 1 }],
        transactions: [{ id: 'stale_tx', description: 'Stale LS Entry', amount: 1, accountId: 'stale_acc' }],
        budgets: [],
        goals: [],
        recurring: []
      }));
      await idbEngine.delete('meta', 'migration_status');
    });

    await reloadAndReady(page);
    const staleCheck = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const txs = await idbEngine.getAll('transactions');
      return {
        hasNewerQuotaTx: txs.some(t => t.description === 'Quota Resilient Tx'),
        hasStaleTx: txs.some(t => t.id === 'stale_tx'),
        count: txs.length
      };
    });

    assert(staleCheck.hasNewerQuotaTx === true && staleCheck.hasStaleTx === false,
      `S10.1: Authoritative IndexedDB preserved (${staleCheck.count} txs) and ignored stale localStorage on reload`);

    // =========================================================================
    // SCENARIO 11 (Req 7): Import Success & Failure Validation + Atomic Rollback
    // =========================================================================
    console.log('\n--- Scenario 11 (Req 7): CSV/JSON Import Success, FK Rejection, & Atomic Failure Rollback ---');
    const importAudit = await page.evaluate(async () => {
      const { Importer } = await import('./js/data/importer.js');
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const countBefore = (await idbEngine.getAll('transactions')).length;

      // 1. Reject invalid foreign key in CSV without silent reassignment
      const badCsv = 'Date,Description,Category,Type,Amount,Account\n2026-09-01,Bad FK Row,General,expense,40,UNKNOWN_ACCOUNT_99';
      const badCsvParsed = Importer.parseCSVText(badCsv, store.getState().accounts);

      // 2. Reject invalid foreign key in JSON backup
      const badJsonRes = await Importer.restoreBackupObject({
        accounts: [{ id: 'acc_valid', name: 'Valid', balance: 100 }],
        transactions: [{ id: 'tx_bad_fk', description: 'Bad', amount: 10, accountId: 'MISSING_ACC' }]
      });

      // 3. Valid CSV atomic batch import
      const goodCsv = 'Date,Description,Category,Type,Amount,Account\n2026-09-02,Imported Cloud Bill,Infrastructure,expense,99.00,acc_main_checking\n2026-09-03,Imported Rebate,Income,income,25.00,acc_main_checking';
      const goodParsed = Importer.parseCSVText(goodCsv, store.getState().accounts);
      const goodImportRes = goodParsed.valid ? await store.importTransactionsBatchAsync(goodParsed.records) : { success: false };

      // 4. Real IDB abort during CSV batch import must leave workspace uncorrupted
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = origTx.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
      const failCsv = 'Date,Description,Category,Type,Amount,Account\n2026-09-04,Should Rollback CSV,General,expense,12.00,acc_main_checking';
      const failParsed = Importer.parseCSVText(failCsv, store.getState().accounts);
      const failImportRes = await store.importTransactionsBatchAsync(failParsed.records);
      IDBDatabase.prototype.transaction = origTx;

      const txsAfter = await idbEngine.getAll('transactions');
      return {
        badCsvRejected: !badCsvParsed.valid,
        badJsonRejected: badJsonRes.success === false,
        goodImportSuccess: goodImportRes.success === true && goodImportRes.count === 2,
        failImportRejected: failImportRes.success === false,
        idbHasGoodRows: txsAfter.some(t => t.description === 'Imported Cloud Bill') && txsAfter.some(t => t.description === 'Imported Rebate'),
        idbExcludesFailedRow: !txsAfter.some(t => t.description === 'Should Rollback CSV'),
        finalCount: txsAfter.length,
        countBefore
      };
    });

    assert(importAudit.badCsvRejected && importAudit.badJsonRejected,
      'S11.1: Importer rejected unknown account references in CSV and JSON without silent reassignment');
    assert(importAudit.goodImportSuccess && importAudit.idbHasGoodRows,
      'S11.2: Valid CSV batch committed atomically to IndexedDB');
    assert(importAudit.failImportRejected && importAudit.idbExcludesFailedRow && importAudit.finalCount === importAudit.countBefore + 2,
      'S11.3: Aborted CSV import rolled back cleanly with zero partial workspace corruption');

    // =========================================================================
    // SCENARIO 12 (Req 14): Export Using IndexedDB-Authoritative Data
    // =========================================================================
    console.log('\n--- Scenario 12 (Req 14): Authoritative Backup Export Reads from IndexedDB ---');
    await reloadAndReady(page);
    const exportAudit = await page.evaluate(async () => {
      const { BackupManager } = await import('./js/data/backup.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Intentionally poison localStorage cache to prove BackupManager ignores stale localStorage
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({ accounts: [], transactions: [{ id: 'fake_ls', description: 'Fake LS' }] }));

      const backup = await BackupManager.createBackupAsync();
      const idbTxs = await idbEngine.getAll('transactions');
      const idbAccs = await idbEngine.getAll('accounts');
      const idbBudgets = await idbEngine.getAll('budgets');

      return {
        source: backup.snapshot.authoritativeSource,
        schemaVersion: backup.snapshot.schemaVersion,
        matchesTxCount: backup.snapshot.transactions.length === idbTxs.length,
        matchesAccCount: backup.snapshot.accounts.length === idbAccs.length,
        matchesBudgetCount: backup.snapshot.budgets.length === idbBudgets.length,
        includesImportedRow: backup.snapshot.transactions.some(t => t.description === 'Imported Cloud Bill'),
        excludesFakeLs: !backup.snapshot.transactions.some(t => t.id === 'fake_ls')
      };
    });

    assert(exportAudit.source === 'indexeddb' && exportAudit.schemaVersion === 2,
      'S12.1: Authoritative backup reports schemaVersion 2 and source indexeddb');
    assert(exportAudit.matchesTxCount && exportAudit.matchesAccCount && exportAudit.matchesBudgetCount,
      'S12.2: Exported snapshot counts match IndexedDB stores exactly');
    assert(exportAudit.includesImportedRow && exportAudit.excludesFakeLs,
      'S12.3: Exported backup reflects real IndexedDB records and ignores stale localStorage');

    // =========================================================================
    // SCENARIO 13 (Req 13): Actual Migration Transaction Failure, Rollback, & Retry
    // =========================================================================
    console.log('\n--- Scenario 13 (Req 13): Real Migration IDB Transaction Abort, Corrupted JSON, & Retry ---');
    const migrationFailureAudit = await page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Test 1: Corrupted source JSON aborts cleanly
      localStorage.setItem('ledgexia_ledgexia_state_v1', '{broken_json:');
      const corruptRes = await migrationEngine.performMigration();

      // Test 2: Valid legacy payload with REAL IDB transaction abort on Stage 5 (transactions+meta promotion)
      const legacyPayload = {
        accounts: [{ id: 'mig_acc_1', name: 'Mig Checking', balance: 1500 }],
        transactions: [
          { id: 'mig_tx_1', description: 'Mig Rent', amount: 1200, accountId: 'mig_acc_1' },
          { id: 'mig_tx_orphan', description: 'Orphan Tx', amount: 50, accountId: 'MISSING_MIG_ACC' }
        ],
        budgets: [{ id: 'mig_bgt_1', category: 'Food', limit: 200 }],
        goals: [{ id: 'mig_gol_1', title: 'Mig Goal', targetAmount: 500, currentAmount: 100 }],
        recurring: [{ id: 'mig_rec_1', name: 'Mig Rec', amount: 15, accountId: 'mig_acc_1' }]
      };
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify(legacyPayload));
      await idbEngine.delete('meta', 'migration_status');
      await idbEngine.delete('meta', 'authoritative_store');

      // Abort the 2nd multi-store transaction inside performMigration (Stage 5 promotion) using REAL tx.abort()
      const origTx = IDBDatabase.prototype.transaction;
      let txCount = 0;
      IDBDatabase.prototype.transaction = function(storeNames, mode, ...rest) {
        const tx = origTx.apply(this, [storeNames, mode, ...rest]);
        if (mode === 'readwrite' && Array.isArray(storeNames) && storeNames.includes('transactions') && storeNames.includes('meta')) {
          txCount++;
          if (txCount === 2) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
        }
        return tx;
      };

      const abortedMigRes = await migrationEngine.performMigration();
      IDBDatabase.prototype.transaction = origTx;

      const txsAfterAbort = await idbEngine.getAll('transactions');
      const statusAfterAbort = await idbEngine.get('meta', 'migration_status');
      const sourceIntactAfterAbort = localStorage.getItem('ledgexia_ledgexia_state_v1') === JSON.stringify(legacyPayload);
      const backupIntactAfterAbort = localStorage.getItem('ledgexia_migration_backup_v2_pre') === JSON.stringify(legacyPayload);

      // Test 3: Retry migration cleanly -> must succeed, quarantine orphan, and verify ALL 5 stores directly in IDB
      const retryRes = await migrationEngine.performMigration();
      const [accs, txs, bgts, gols, recs, qMeta, migDoneMeta] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring'),
        idbEngine.get('meta', 'quarantined_orphans'),
        idbEngine.get('meta', 'migration_status')
      ]);

      return {
        corruptFailed: corruptRes.success === false,
        abortedFailed: abortedMigRes.success === false && abortedMigRes.rolledBack === true,
        stagedClearedOnAbort: txsAfterAbort.length === 0,
        statusMarkedFailed: statusAfterAbort?.value === 'FAILED',
        sourceIntactAfterAbort,
        backupIntactAfterAbort,
        retrySuccess: retryRes.success === true,
        idbCounts: {
          accounts: accs.length,
          transactions: txs.length,
          budgets: bgts.length,
          goals: gols.length,
          recurring: recs.length
        },
        orphanQuarantined: qMeta?.count === 1 && !txs.some(t => t.id === 'mig_tx_orphan'),
        completedMetaSet: migDoneMeta?.value === 'COMPLETED'
      };
    });

    assert(migrationFailureAudit.corruptFailed === true, 'S13.1: Corrupted JSON migration input rejected cleanly');
    assert(migrationFailureAudit.abortedFailed && migrationFailureAudit.stagedClearedOnAbort && migrationFailureAudit.statusMarkedFailed,
      'S13.2: Real IDB migration transaction abort rolled back staging stores and recorded FAILED status');
    assert(migrationFailureAudit.sourceIntactAfterAbort && migrationFailureAudit.backupIntactAfterAbort,
      'S13.3: Source data and verified backup snapshot remained 100% intact after aborted migration');
    assert(migrationFailureAudit.retrySuccess &&
      migrationFailureAudit.idbCounts.accounts === 1 &&
      migrationFailureAudit.idbCounts.transactions === 1 &&
      migrationFailureAudit.idbCounts.budgets === 1 &&
      migrationFailureAudit.idbCounts.goals === 1 &&
      migrationFailureAudit.idbCounts.recurring === 1,
      'S13.4: Migration retry succeeded and actual IndexedDB counts verified across all 5 stores');
    assert(migrationFailureAudit.orphanQuarantined && migrationFailureAudit.completedMetaSet,
      'S13.5: Orphan transaction quarantined into meta and COMPLETED status committed');

    // =========================================================================
    // SCENARIO 14 (Req 15): Recovery After Interrupted Operation + Relational Account Guard
    // =========================================================================
    console.log('\n--- Scenario 14 (Req 15): Recovery After Interrupted Operation & Account Guard ---');
    const recoveryAudit = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Re-sync store state from IDB accounts/transactions
      store.setState({
        accounts: await idbEngine.getAll('accounts'),
        transactions: await idbEngine.getAll('transactions'),
        budgets: await idbEngine.getAll('budgets'),
        goals: await idbEngine.getAll('goals'),
        recurring: await idbEngine.getAll('recurring')
      }, false);

      // 1. Account deletion with dependent transaction OR recurring must fail cleanly
      const delGuardRes = await store.deleteAccountAsync('mig_acc_1');

      // 2. Abort one write, then verify subsequent valid write succeeds & recovers HEALTHY status
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = origTx.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
      const failWrite = await store.addTransactionAsync({ description: 'Interrupted Tx', amount: 50, type: 'expense', accountId: 'mig_acc_1' });
      IDBDatabase.prototype.transaction = origTx;

      const recoverWrite = await store.addTransactionAsync({ description: 'Recovered Tx', amount: 30, type: 'expense', accountId: 'mig_acc_1', account: 'Mig Checking' });
      const idbTxs = await idbEngine.getAll('transactions');

      return {
        delGuardRejected: delGuardRes.success === false,
        failWriteRejected: failWrite.success === false,
        recoverWriteSucceeded: recoverWrite.success === true,
        statusRecovered: store.persistenceStatus === 'SAVED',
        healthRecovered: idbEngine.getHealth().status === 'HEALTHY',
        idbHasRecoveredOnly: idbTxs.some(t => t.description === 'Recovered Tx') && !idbTxs.some(t => t.description === 'Interrupted Tx')
      };
    });

    assert(recoveryAudit.delGuardRejected === true, 'S14.1: Account with dependent transactions/recurring safely blocked from deletion');
    assert(recoveryAudit.failWriteRejected && recoveryAudit.recoverWriteSucceeded,
      'S14.2: Subsequent write succeeded cleanly after interrupted operation');
    assert(recoveryAudit.statusRecovered && recoveryAudit.healthRecovered && recoveryAudit.idbHasRecoveredOnly,
      'S14.3: Store status (SAVED), IDB health (HEALTHY), and IndexedDB state recovered cleanly');

    // =========================================================================
    // SCENARIO 15 (Req 15): Database Close, Reopen, and Reload Survival
    // =========================================================================
    console.log('\n--- Scenario 15: Physical Database Close, Reopen & Final Reload Preservation ---');
    const closeReopen = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const beforeTxs = await idbEngine.getAll('transactions');
      const beforeAccs = await idbEngine.getAll('accounts');
      idbEngine.close();
      const afterTxs = await idbEngine.getAll('transactions');
      const afterAccs = await idbEngine.getAll('accounts');
      return {
        txMatch: beforeTxs.length === afterTxs.length && afterTxs.some(t => t.description === 'Recovered Tx'),
        accMatch: beforeAccs.length === afterAccs.length && afterAccs.length > 0
      };
    });

    await reloadAndReady(page);
    const postReloadRecovered = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const txs = await idbEngine.getAll('transactions');
      return txs.some(t => t.description === 'Recovered Tx');
    });

    assert(closeReopen.txMatch && closeReopen.accMatch, 'S15.1: All records preserved across physical idbEngine.close() and reopen');
    assert(postReloadRecovered === true, 'S15.2: Recovered transaction survived final full page reload');

    console.log(`\n======================================================`);
    console.log(`[Real IDB Persistence Suite Summary] ${passed} Passed, ${failed} Failed.`);
    console.log(`======================================================\n`);

    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('[Real IDB Persistence Suite] Exception:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
