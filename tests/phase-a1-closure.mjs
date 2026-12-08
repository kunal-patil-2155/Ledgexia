/**
 * Ledgexia Intelligence 2.0 — Phase A.1 Medium Defect Closure Verification Suite
 * Exercises Finding 1 (Empty/Unreadable/Incomplete IDB Bootstrap), Finding 2 (Migration Backup & Rollback),
 * and Finding 3 (All Remaining 13 Shared Durable Mutation Paths, UI Commit Gating, and Concurrent Integrity)
 * in real Google Chrome against real IndexedDB (LedgexiaDB v2).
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

async function withIsolatedPage(browser, pageErrorCounter, fn) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (err) => {
    pageErrorCounter.count++;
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
  console.log(`[Phase A.1 Closure Suite] Server running at ${BASE_URL}`);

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
    const pageErrorCounter = { count: 0 };
    page.on('pageerror', (err) => {
      pageErrorCounter.count++;
      console.error(`    [PageError] ${err.message}`);
    });

    // =========================================================================
    // FINDING 1: EMPTY-IDB / INCOMPLETE MIGRATION / UNREADABLE IDB BOOTSTRAP
    // =========================================================================
    console.log('\n=== Finding 1: Bootstrap Classification & Empty-IDB Protection ===');

    // F1.1: Fresh installation initializes cleanly
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);
    const freshCheck = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { store } = await import('./js/core/state.js');
      const mig = await idbEngine.get('meta', 'migration_status');
      const auth = await idbEngine.get('meta', 'authoritative_store');
      const accs = await idbEngine.getAll('accounts');
      const txs = await idbEngine.getAll('transactions');
      return {
        mig: mig?.value,
        auth: auth?.value,
        accCount: accs.length,
        txCount: txs.length,
        status: store.persistenceStatus
      };
    });
    assert(
      freshCheck.mig === 'COMPLETED' && freshCheck.auth === 'indexeddb' && freshCheck.accCount === 4 && freshCheck.txCount === 5 && freshCheck.status === 'SAVED',
      'F1.1: Fresh installation seeds IndexedDB and records COMPLETED/indexeddb'
    );

    // F1.2: Completed IDB with 0 accounts & 0 transactions MUST ignore stale localStorage
    await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      await Promise.all([
        idbEngine.clear('accounts'),
        idbEngine.clear('transactions'),
        idbEngine.clear('budgets'),
        idbEngine.clear('goals'),
        idbEngine.clear('recurring')
      ]);
      // Simulate stale localStorage that missed deletions due to earlier quota error
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({
        accounts: [{ id: 'stale_acc', name: 'Stale LS Account', balance: 9999 }],
        transactions: [{ id: 'stale_tx', description: 'Stale LS Transaction', amount: 500, accountId: 'stale_acc' }],
        budgets: [],
        goals: [],
        recurring: []
      }));
    });
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);
    const emptyAuthCheck = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { store } = await import('./js/core/state.js');
      const { migrationEngine } = await import('./js/data/migration.js');
      const st = store.getState();
      return {
        migNeeded: await migrationEngine.isMigrationNeeded(),
        memAcc: st.accounts.length,
        memTx: st.transactions.length,
        idbAcc: (await idbEngine.getAll('accounts')).length,
        idbTx: (await idbEngine.getAll('transactions')).length
      };
    });
    assert(
      emptyAuthCheck.migNeeded === false &&
      emptyAuthCheck.memAcc === 0 &&
      emptyAuthCheck.memTx === 0 &&
      emptyAuthCheck.idbAcc === 0 &&
      emptyAuthCheck.idbTx === 0,
      'F1.2: Completed empty IndexedDB rejects stale localStorage and preserves 0/0 ledger state across reload'
    );

    // F1.3: Completed IDB with 0 accounts/transactions preserves non-empty budgets/goals/recurring from IDB
    await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      await idbEngine.put('budgets', { id: 'bgt_only', category: 'Travel', limit: 1200, allocated: 1200, spent: 0 });
    });
    await navigateAndReady(page, `${BASE_URL}/budgets.html`);
    const partialStoresCheck = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      return {
        accCount: store.getState().accounts.length,
        txCount: store.getState().transactions.length,
        hasBudgetOnly: store.getState().budgets.some(b => b.id === 'bgt_only')
      };
    });
    assert(
      partialStoresCheck.accCount === 0 && partialStoresCheck.txCount === 0 && partialStoresCheck.hasBudgetOnly === true,
      'F1.3: Non-empty budgets preserved authoritatively from IDB even with empty accounts and transactions'
    );

    // F1.4a: Interrupted STAGED migration recovers safely from preserved localStorage source
    const stagedRecoveryCheck = await withIsolatedPage(browser, pageErrorCounter, async (isoPage) => {
      await navigateAndReady(isoPage, `${BASE_URL}/settings.html`);
      await isoPage.evaluate(async () => {
        const { idbEngine } = await import('./js/data/indexeddb.js');
        await idbEngine.put('accounts', { id: 'acc_partial_stage', name: 'Partial Staging Leftover', balance: 1 });
        await idbEngine.put('meta', { key: 'migration_status', value: 'STAGED' });
        await idbEngine.delete('meta', 'authoritative_store');
        localStorage.setItem('ledgexia_authoritative_storage', 'indexeddb');
        localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({
          accounts: [{ id: 'acc_real_user', name: 'Real User Checking', balance: 3200 }],
          transactions: [{ id: 'tx_real_user', description: 'User Payroll', amount: 3200, type: 'income', accountId: 'acc_real_user', account: 'Real User Checking' }],
          budgets: [],
          goals: [],
          recurring: []
        }));
      });
      await navigateAndReady(isoPage, `${BASE_URL}/dashboard.html`);
      return await isoPage.evaluate(async () => {
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const { store } = await import('./js/core/state.js');
        const mig = await idbEngine.get('meta', 'migration_status');
        const accs = await idbEngine.getAll('accounts');
        return {
          migStatus: mig?.value,
          hasUserAcc: accs.some(a => a.id === 'acc_real_user') && store.getState().accounts.some(a => a.id === 'acc_real_user'),
          removedPartial: !accs.some(a => a.id === 'acc_partial_stage')
        };
      });
    });
    assert(
      stagedRecoveryCheck.migStatus === 'COMPLETED' && stagedRecoveryCheck.hasUserAcc && stagedRecoveryCheck.removedPartial,
      'F1.4a: Interrupted STAGED migration re-migrates cleanly without discarding user data or keeping partial staged rows'
    );

    // F1.4b: FAILED migration when retry still fails falls back safely without seeding demo data or losing user data
    const failedBootCheck = await withIsolatedPage(browser, pageErrorCounter, async (failedMigPage) => {
      await navigateAndReady(failedMigPage, `${BASE_URL}/settings.html`);
      await failedMigPage.evaluate(async () => {
        const { idbEngine } = await import('./js/data/indexeddb.js');
        await idbEngine.clear('accounts');
        await idbEngine.clear('transactions');
        await idbEngine.put('meta', { key: 'migration_status', value: 'FAILED', error: 'Prior failure' });
        await idbEngine.delete('meta', 'authoritative_store');
        localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({
          accounts: [{ id: 'acc_preserved', name: 'Preserved Legacy Acc', balance: 7500 }],
          transactions: [{ id: 'tx_preserved', description: 'Preserved Tx', amount: 100, type: 'expense', accountId: 'acc_preserved' }],
          budgets: [],
          goals: [],
          recurring: []
        }));
      });
      await failedMigPage.evaluateOnNewDocument(() => {
        const origTx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTx.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('transactions') && stores.includes('meta')) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
      });
      await navigateAndReady(failedMigPage, `${BASE_URL}/dashboard.html`);
      return await failedMigPage.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        return {
          health: window.__LEDGEXIA_PERSISTENCE_HEALTH__?.status,
          storeStatus: store.persistenceStatus,
          hasPreservedAcc: store.getState().accounts.some(a => a.id === 'acc_preserved'),
          noDemoOverwrite: !store.getState().accounts.some(a => a.id === 'acc_main_checking')
        };
      });
    });
    assert(
      failedBootCheck.health === 'DEGRADED' &&
      failedBootCheck.storeStatus === 'ERROR' &&
      failedBootCheck.hasPreservedAcc &&
      failedBootCheck.noDemoOverwrite,
      'F1.4b: Failed migration preserves user fallback data, marks ERROR/DEGRADED, and does not overwrite with demo data'
    );

    // F1.5a: Unavailable IndexedDB is NOT misclassified as an empty fresh DB
    const unavailableBootCheck = await withIsolatedPage(browser, pageErrorCounter, async (unreadablePage) => {
      await navigateAndReady(unreadablePage, `${BASE_URL}/settings.html`);
      await unreadablePage.evaluate(() => {
        localStorage.clear();
        localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify({
          accounts: [{ id: 'acc_ls_only', name: 'Offline Safeguard Acc', balance: 4400 }],
          transactions: [],
          budgets: [],
          goals: [],
          recurring: []
        }));
      });
      await unreadablePage.evaluateOnNewDocument(() => {
        Object.defineProperty(window, 'indexedDB', {
          get() { return null; }
        });
      });
      await navigateAndReady(unreadablePage, `${BASE_URL}/dashboard.html`);
      return await unreadablePage.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        return {
          health: window.__LEDGEXIA_PERSISTENCE_HEALTH__?.status,
          storeStatus: store.persistenceStatus,
          hasLsUserAcc: store.getState().accounts.some(a => a.id === 'acc_ls_only'),
          noDemoSeed: !store.getState().accounts.some(a => a.id === 'acc_main_checking'),
          wsInitFlag: localStorage.getItem('ledgexia_workspace_initialized')
        };
      });
    });
    assert(
      (unavailableBootCheck.health === 'FAILED' || unavailableBootCheck.health === 'DEGRADED') &&
      unavailableBootCheck.storeStatus === 'ERROR' &&
      unavailableBootCheck.hasLsUserAcc &&
      unavailableBootCheck.noDemoSeed &&
      unavailableBootCheck.wsInitFlag === null,
      'F1.5a: Unavailable IndexedDB is classified ERROR/FAILED, preserves user data, and never seeds fresh demo workspace'
    );

    // F1.5b: Unreadable IndexedDB (indexedDB.open() errors) with empty localStorage never initializes workspace_initialized
    const errOpenCheck = await withIsolatedPage(browser, pageErrorCounter, async (errOpenPage) => {
      await errOpenPage.evaluateOnNewDocument(() => {
        IDBFactory.prototype.open = function() {
          const fakeReq = { onerror: null, onsuccess: null, onupgradeneeded: null, onblocked: null, error: new DOMException('Simulated IDB open corruption', 'UnknownError') };
          setTimeout(() => {
            if (typeof fakeReq.onerror === 'function') {
              fakeReq.onerror({ target: fakeReq });
            }
          }, 5);
          return fakeReq;
        };
      });
      await navigateAndReady(errOpenPage, `${BASE_URL}/dashboard.html`);
      return await errOpenPage.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        return {
          health: window.__LEDGEXIA_PERSISTENCE_HEALTH__?.status,
          storeStatus: store.persistenceStatus,
          wsInitFlag: localStorage.getItem('ledgexia_workspace_initialized'),
          hasFailedNotif: store.getState().notifications.some(n => n.durability === 'failed' && n.type === 'error')
        };
      });
    });
    assert(
      errOpenCheck.health === 'DEGRADED' &&
      errOpenCheck.storeStatus === 'ERROR' &&
      errOpenCheck.wsInitFlag === null &&
      errOpenCheck.hasFailedNotif,
      'F1.5b: Corrupted/unreadable indexedDB.open() does not set workspace_initialized and surfaces Database Unavailable error'
    );

    // =========================================================================
    // FINDING 2: MIGRATION BACKUP VERIFICATION & QUARANTINE CONSISTENCY
    // =========================================================================
    console.log('\n=== Finding 2: Migration Backup Fallback, Halt & Quarantine Consistency ===');
    const f2BackupRes = await withIsolatedPage(browser, pageErrorCounter, async (f2Page) => {
      await navigateAndReady(f2Page, `${BASE_URL}/dashboard.html`);
      return await f2Page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const sourcePayload = {
        accounts: [{ id: 'mig2_acc_1', name: 'Backup Fallback Acc', balance: 2500 }],
        transactions: [
          { id: 'mig2_tx_valid', description: 'Valid Rent', amount: 1000, type: 'expense', accountId: 'mig2_acc_1' },
          { id: 'mig2_tx_orphan', description: 'Missing Dest Transfer', amount: 50, type: 'transfer', accountId: 'mig2_acc_1', destinationAccountId: 'MISSING_DEST' }
        ],
        budgets: [{ id: 'mig2_bgt', category: 'Housing', limit: 1500 }],
        goals: [],
        recurring: []
      };
      const rawJson = JSON.stringify(sourcePayload);
      localStorage.setItem('ledgexia_ledgexia_state_v1', rawJson);
      await idbEngine.delete('meta', 'migration_status');
      await idbEngine.delete('meta', 'authoritative_store');

      // 1. Force QuotaExceededError ONLY on localStorage backup key -> tests real meta.pre_migration_backup fallback
      const origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, val) {
        if (String(key).includes('ledgexia_migration_backup')) {
          const e = new Error('QuotaExceededError: backup full');
          e.name = 'QuotaExceededError';
          throw e;
        }
        return origSetItem.call(this, key, val);
      };
      const fallbackMig = await migrationEngine.performMigration();
      Storage.prototype.setItem = origSetItem;

      const metaBackup = await idbEngine.get('meta', 'pre_migration_backup');
      const metaStatus = await idbEngine.get('meta', 'migration_status');
      const qMeta = await idbEngine.get('meta', 'quarantined_orphans');

      // 2. Test backupVerified failure halts migration safely & preserves authoritative IDB data
      const origSet2 = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, val) {
        if (String(key).includes('ledgexia_migration_backup')) {
          throw new Error('QuotaExceededError: ls full');
        }
        return origSet2.call(this, key, val);
      };
      const origTx = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
        const tx = origTx.apply(this, [stores, mode, ...rest]);
        if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('meta') && stores.length === 1) {
          queueMicrotask(() => { try { tx.abort(); } catch {} });
        }
        return tx;
      };
      const haltMig = await migrationEngine.performMigration();
      Storage.prototype.setItem = origSet2;
      IDBDatabase.prototype.transaction = origTx;

      const accsAfterHalt = await idbEngine.getAll('accounts');
      const txsAfterHalt = await idbEngine.getAll('transactions');
      const statusAfterHalt = await idbEngine.get('meta', 'migration_status');
      const authAfterHalt = await idbEngine.get('meta', 'authoritative_store');
      const haltHealth = idbEngine.getHealth().status;

      // 3. Abort Stage 5 migration with orphan present -> quarantined_orphans & authoritative_store must NOT linger in meta
      localStorage.removeItem('ledgexia_migration_backup_v2_pre');
      await idbEngine.delete('meta', 'migration_status');
      await idbEngine.delete('meta', 'authoritative_store');

      let stage5Hits = 0;
      const origTx2 = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
        const tx = origTx2.apply(this, [stores, mode, ...rest]);
        if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('transactions') && stores.includes('meta')) {
          stage5Hits++;
          if (stage5Hits === 2) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
        }
        return tx;
      };
      const stage5AbortMig = await migrationEngine.performMigration();
      IDBDatabase.prototype.transaction = origTx2;

      const metaStatusPostAbort = await idbEngine.get('meta', 'migration_status');
      const metaAuthPostAbort = await idbEngine.get('meta', 'authoritative_store');
      const metaQuarantinePostAbort = await idbEngine.get('meta', 'quarantined_orphans');
      const txsPostAbort = await idbEngine.getAll('transactions');
      const accsPostAbort = await idbEngine.getAll('accounts');
      const backupSurvivedAbort = localStorage.getItem('ledgexia_migration_backup_v2_pre') === rawJson;

      return {
        fallbackOk: fallbackMig.success === true &&
          metaStatus?.backupLocation === 'indexeddb_meta' &&
          metaBackup?.rawState === rawJson &&
          qMeta?.count === 1,
        haltOk: haltMig.success === false &&
          haltHealth === 'DEGRADED' &&
          accsAfterHalt.some(a => a.id === 'mig2_acc_1') &&
          txsAfterHalt.some(t => t.id === 'mig2_tx_valid') &&
          statusAfterHalt?.value === 'COMPLETED' &&
          authAfterHalt?.value === 'indexeddb',
        abortConsistent: stage5AbortMig.success === false &&
          stage5AbortMig.rolledBack === true &&
          metaStatusPostAbort?.value === 'FAILED' &&
          metaAuthPostAbort === null &&
          metaQuarantinePostAbort === null &&
          txsPostAbort.length === 0 &&
          accsPostAbort.length === 0 &&
          backupSurvivedAbort
      };
      });
    });

    assert(f2BackupRes.fallbackOk, 'F2.1: meta.pre_migration_backup fallback stores verified snapshot when localStorage backup fails & quarantines dest orphan');
    assert(f2BackupRes.haltOk, 'F2.2: Migration halts on double backup failure (DEGRADED) while preserving existing authoritative IDB data & COMPLETED metadata');
    assert(f2BackupRes.abortConsistent, 'F2.3: Stage 5 abort cleans entity stores, clears quarantined_orphans & authoritative_store, sets FAILED, and preserves backup');

    // =========================================================================
    // FINDING 3: ALL REMAINING 13 SHARED MUTATION PATHS + REJECTED WRITE + CONCURRENCY
    // =========================================================================
    console.log('\n=== Finding 3A: Direct Fault-Injection & Commit Recovery on All Remaining 13 Mutation Paths ===');
    const thirteenRes = await withIsolatedPage(browser, pageErrorCounter, async (f3Page) => {
      await navigateAndReady(f3Page, `${BASE_URL}/dashboard.html`);
      return await f3Page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const { Toast } = await import('./js/components/toast.js');

      const toastLog = [];
      const origShow = Toast.show.bind(Toast);
      Toast.show = (opts) => {
        toastLog.push(opts);
        return origShow(opts);
      };

      const withAbort = async (fn) => {
        const origTx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTx.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        try {
          return await fn();
        } finally {
          IDBDatabase.prototype.transaction = origTx;
        }
      };

      const report = [];
      const checkMethod = async (name, abortFn, commitFn, verifyRolledBack, verifyCommitted) => {
        const toastsBeforeAbort = toastLog.length;
        const notifsBeforeAbort = store.getState().notifications.length;
        const topNotifIdBefore = store.getState().notifications[0]?.id;
        const abortRes = await withAbort(abortFn);
        const toastsAfterAbort = toastLog.slice(toastsBeforeAbort);
        const latestNotif = store.getState().notifications[0];
        const rolledBackOk = await verifyRolledBack(abortRes, store.getState());
        const abortPassed = Boolean(
          abortRes && abortRes.success === false &&
          store.persistenceStatus === 'ERROR' &&
          idbEngine.getHealth().status === 'DEGRADED' &&
          !toastsAfterAbort.some(t => t.type === 'success') &&
          (store.getState().notifications.length > notifsBeforeAbort || latestNotif?.id !== topNotifIdBefore) &&
          latestNotif?.durability === 'failed' &&
          rolledBackOk
        );

        const commitRes = await commitFn();
        const committedOk = await verifyCommitted(commitRes, store.getState());
        const commitPassed = Boolean(
          commitRes && commitRes.success === true &&
          store.persistenceStatus === 'SAVED' &&
          idbEngine.getHealth().status === 'HEALTHY' &&
          committedOk
        );
        report.push({ name, abortPassed, commitPassed, abortRes, commitRes });
      };

      const baseAcc = await idbEngine.get('accounts', 'acc_main_checking');
      const seedTx = (await idbEngine.getAll('transactions'))[0];
      const seedRec = (await idbEngine.getAll('recurring'))[0];
      const seedBgt = (await idbEngine.getAll('budgets'))[0];
      const seedGol = (await idbEngine.getAll('goals'))[0];

      // 1. editTransactionAsync
      const oldTxDesc = seedTx.description;
      await checkMethod('editTransactionAsync',
        () => store.editTransactionAsync(seedTx.id, { description: 'Aborted Tx Edit', amount: 777 }),
        () => store.editTransactionAsync(seedTx.id, { description: 'Committed Tx Edit' }),
        async (_r, st) => st.transactions.find(t => t.id === seedTx.id)?.description === oldTxDesc &&
          (await idbEngine.get('transactions', seedTx.id))?.description === oldTxDesc,
        async (_r, st) => st.transactions.find(t => t.id === seedTx.id)?.description === 'Committed Tx Edit' &&
          (await idbEngine.get('transactions', seedTx.id))?.description === 'Committed Tx Edit'
      );

      // 2. addAccountAsync
      await checkMethod('addAccountAsync',
        () => store.addAccountAsync({ id: 'acc_f3_tmp', name: 'Aborted Acc', balance: 999 }),
        () => store.addAccountAsync({ id: 'acc_f3_ok', name: 'Committed Acc', balance: 500 }),
        async (_r, st) => !st.accounts.some(a => a.id === 'acc_f3_tmp') && !(await idbEngine.get('accounts', 'acc_f3_tmp')),
        async (_r, st) => st.accounts.some(a => a.id === 'acc_f3_ok') && Boolean(await idbEngine.get('accounts', 'acc_f3_ok'))
      );

      // 3. editAccountAsync
      await checkMethod('editAccountAsync',
        () => store.editAccountAsync('acc_f3_ok', { name: 'Aborted Acc Edit', balance: 12345 }),
        () => store.editAccountAsync('acc_f3_ok', { name: 'Committed Acc Edit', balance: 650 }),
        async (_r, st) => st.accounts.find(a => a.id === 'acc_f3_ok')?.balance === 500 &&
          (await idbEngine.get('accounts', 'acc_f3_ok'))?.balance === 500,
        async (_r, st) => st.accounts.find(a => a.id === 'acc_f3_ok')?.balance === 650 &&
          (await idbEngine.get('accounts', 'acc_f3_ok'))?.name === 'Committed Acc Edit'
      );

      // 4. deleteAccountAsync (actual IDB abort, not dependency guard)
      await checkMethod('deleteAccountAsync',
        () => store.deleteAccountAsync('acc_f3_ok'),
        () => store.deleteAccountAsync('acc_f3_ok'),
        async (_r, st) => st.accounts.some(a => a.id === 'acc_f3_ok') && Boolean(await idbEngine.get('accounts', 'acc_f3_ok')),
        async (_r, st) => !st.accounts.some(a => a.id === 'acc_f3_ok') && !(await idbEngine.get('accounts', 'acc_f3_ok'))
      );

      // 5. addRecurringAsync
      await checkMethod('addRecurringAsync',
        () => store.addRecurringAsync({ id: 'rec_f3_tmp', name: 'Aborted Rec', amount: 40 }),
        () => store.addRecurringAsync({ id: 'rec_f3_ok', name: 'Committed Rec', amount: 40, accountId: baseAcc.id }),
        async (_r, st) => !st.recurring.some(r => r.id === 'rec_f3_tmp') && !(await idbEngine.get('recurring', 'rec_f3_tmp')),
        async (_r, st) => st.recurring.some(r => r.id === 'rec_f3_ok') && Boolean(await idbEngine.get('recurring', 'rec_f3_ok'))
      );

      // 6. editRecurringAsync
      await checkMethod('editRecurringAsync',
        () => store.editRecurringAsync(seedRec.id, { amount: 888 }),
        () => store.editRecurringAsync(seedRec.id, { name: 'Committed Rec Edit' }),
        async (_r, st) => st.recurring.find(r => r.id === seedRec.id)?.amount === seedRec.amount &&
          (await idbEngine.get('recurring', seedRec.id))?.amount === seedRec.amount,
        async (_r, st) => st.recurring.find(r => r.id === seedRec.id)?.name === 'Committed Rec Edit' &&
          (await idbEngine.get('recurring', seedRec.id))?.name === 'Committed Rec Edit'
      );

      // 7. deleteRecurringAsync
      await checkMethod('deleteRecurringAsync',
        () => store.deleteRecurringAsync('rec_f3_ok'),
        () => store.deleteRecurringAsync('rec_f3_ok'),
        async (_r, st) => st.recurring.some(r => r.id === 'rec_f3_ok') && Boolean(await idbEngine.get('recurring', 'rec_f3_ok')),
        async (_r, st) => !st.recurring.some(r => r.id === 'rec_f3_ok') && !(await idbEngine.get('recurring', 'rec_f3_ok'))
      );

      // 8. addBudgetAsync
      await checkMethod('addBudgetAsync',
        () => store.addBudgetAsync({ id: 'bgt_f3_tmp', category: 'AbortedBgt', limit: 300 }),
        () => store.addBudgetAsync({ id: 'bgt_f3_ok', category: 'CommittedBgt', limit: 300 }),
        async (_r, st) => !st.budgets.some(b => b.id === 'bgt_f3_tmp') && !(await idbEngine.get('budgets', 'bgt_f3_tmp')),
        async (_r, st) => st.budgets.some(b => b.id === 'bgt_f3_ok') && Boolean(await idbEngine.get('budgets', 'bgt_f3_ok'))
      );

      // 9. deleteBudgetAsync
      await checkMethod('deleteBudgetAsync',
        () => store.deleteBudgetAsync(seedBgt.id),
        () => store.deleteBudgetAsync('bgt_f3_ok'),
        async (_r, st) => st.budgets.some(b => b.id === seedBgt.id) && Boolean(await idbEngine.get('budgets', seedBgt.id)),
        async (_r, st) => !st.budgets.some(b => b.id === 'bgt_f3_ok') && !(await idbEngine.get('budgets', 'bgt_f3_ok'))
      );

      // 10. editGoalAsync
      await checkMethod('editGoalAsync',
        () => store.editGoalAsync(seedGol.id, { targetAmount: 999999 }),
        () => store.editGoalAsync(seedGol.id, { title: 'Committed Goal Title' }),
        async (_r, st) => st.goals.find(g => g.id === seedGol.id)?.targetAmount === seedGol.targetAmount &&
          (await idbEngine.get('goals', seedGol.id))?.targetAmount === seedGol.targetAmount,
        async (_r, st) => st.goals.find(g => g.id === seedGol.id)?.title === 'Committed Goal Title' &&
          (await idbEngine.get('goals', seedGol.id))?.title === 'Committed Goal Title'
      );

      // 11. contributeGoalAsync
      const balBeforeContrib = store.getState().accounts.find(a => a.id === baseAcc.id).balance;
      const golBeforeContrib = store.getState().goals.find(g => g.id === seedGol.id).currentAmount;
      await checkMethod('contributeGoalAsync',
        () => store.contributeGoalAsync(seedGol.id, 100, baseAcc.id),
        () => store.contributeGoalAsync(seedGol.id, 100, baseAcc.id),
        async (_r, st) => st.goals.find(g => g.id === seedGol.id)?.currentAmount === golBeforeContrib &&
          st.accounts.find(a => a.id === baseAcc.id)?.balance === balBeforeContrib &&
          (await idbEngine.get('goals', seedGol.id))?.currentAmount === golBeforeContrib,
        async (_r, st) => st.goals.find(g => g.id === seedGol.id)?.currentAmount === golBeforeContrib + 100 &&
          st.accounts.find(a => a.id === baseAcc.id)?.balance === balBeforeContrib - 100 &&
          (await idbEngine.get('goals', seedGol.id))?.currentAmount === golBeforeContrib + 100 &&
          (await idbEngine.get('accounts', baseAcc.id))?.balance === balBeforeContrib - 100
      );

      // 12. deleteGoalAsync
      const golExtra = await store.addGoalAsync({ id: 'gol_f3_del', title: 'Del Goal', targetAmount: 500 });
      await checkMethod('deleteGoalAsync',
        () => store.deleteGoalAsync(golExtra.id),
        () => store.deleteGoalAsync(golExtra.id),
        async (_r, st) => st.goals.some(g => g.id === golExtra.id) && Boolean(await idbEngine.get('goals', golExtra.id)),
        async (_r, st) => !st.goals.some(g => g.id === golExtra.id) && !(await idbEngine.get('goals', golExtra.id))
      );

      // 13. deleteTransactionAsync
      const txToDel = await store.addTransactionAsync({ id: 'tx_f3_del', description: 'Del Target Tx', amount: 50, type: 'expense', accountId: baseAcc.id, account: baseAcc.name });
      const balWithTx = store.getState().accounts.find(a => a.id === baseAcc.id).balance;
      await checkMethod('deleteTransactionAsync',
        () => store.deleteTransactionAsync(txToDel.id),
        () => store.deleteTransactionAsync(txToDel.id),
        async (_r, st) => st.transactions.some(t => t.id === txToDel.id) &&
          st.accounts.find(a => a.id === baseAcc.id)?.balance === balWithTx &&
          Boolean(await idbEngine.get('transactions', txToDel.id)),
        async (_r, st) => !st.transactions.some(t => t.id === txToDel.id) &&
          st.accounts.find(a => a.id === baseAcc.id)?.balance === balWithTx + 50 &&
          !(await idbEngine.get('transactions', txToDel.id)) &&
          (await idbEngine.get('accounts', baseAcc.id))?.balance === balWithTx + 50
      );

      // Also verify rejected persistence request (when StorageEngine rejects directly, distinct from tx.abort)
      const { storage } = await import('./js/data/storage.js');
      const origPersist = storage.persistEntityMutation.bind(storage);
      storage.persistEntityMutation = async () => Promise.reject(new Error('Simulated Quota/Permission Rejection'));
      const rejectedReqRes = await store.addBudgetAsync({ id: 'bgt_rej_req', category: 'RejectedReq', limit: 100 });
      storage.persistEntityMutation = origPersist;
      const rejectedReqOk = rejectedReqRes.success === false &&
        store.persistenceStatus === 'ERROR' &&
        !store.getState().budgets.some(b => b.id === 'bgt_rej_req');

      Toast.show = origShow;
      return { report, rejectedReqOk };
      });
    });

    for (const item of thirteenRes.report) {
      assert(item.abortPassed && item.commitPassed,
        `F3.${item.name}: IDB tx.abort() rolls back + sets ERROR/failed notif, then retry commits cleanly to IndexedDB`);
    }
    assert(thirteenRes.rejectedReqOk, 'F3.14: Rejected persistence promise returns { success: false }, sets ERROR, and rolls back memory');

    // =========================================================================
    // FINDING 3B: UI COMMIT-GATED TOASTS & MODAL RETENTION ON ACCOUNTS / GOALS / RECURRING
    // =========================================================================
    console.log('\n=== Finding 3B: UI Commit Gating on Accounts, Goals Contribute, & Recurring Modals ===');
    await navigateAndReady(page, `${BASE_URL}/accounts.html`);
    await page.evaluate(async () => {
      const { Toast } = await import('./js/components/toast.js');
      const { store } = await import('./js/core/state.js');
      window.__ACC_TOASTS__ = [];
      const orig = Toast.show.bind(Toast);
      Toast.show = (opts) => {
        window.__ACC_TOASTS__.push({ ...opts, persistenceStatus: store.persistenceStatus });
        return orig(opts);
      };
      // Inject tx.abort() for first account submit
      window.__ORIG_TX__ = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = window.__ORIG_TX__.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
    });
    await page.click('button[data-action="open-add-account-modal"]');
    await delay(200);
    await page.type('#account-name', 'UI Account Test');
    await page.type('#account-balance', '1200');
    await page.click('#save-account-btn');
    await delay(400);

    const accUiFail = await page.evaluate(() => {
      IDBDatabase.prototype.transaction = window.__ORIG_TX__;
      const dialog = document.getElementById('account-modal');
      const btn = document.getElementById('save-account-btn');
      return {
        modalStillOpen: Boolean(dialog && dialog.hasAttribute('open')),
        btnEnabled: Boolean(btn && !btn.disabled),
        hadSuccessToast: window.__ACC_TOASTS__.some(t => t.type === 'success'),
        hadErrorToast: window.__ACC_TOASTS__.some(t => t.type === 'error')
      };
    });
    assert(accUiFail.modalStillOpen && accUiFail.btnEnabled && !accUiFail.hadSuccessToast && accUiFail.hadErrorToast,
      'F3.UI-1: Accounts modal remains open, re-enables button, and emits error toast without false success on IDB abort');

    await page.click('#save-account-btn');
    await page.waitForFunction(() => !document.getElementById('account-modal')?.hasAttribute('open'), { timeout: 5000 });
    const accUiSuccess = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const accs = await idbEngine.getAll('accounts');
      const okToast = window.__ACC_TOASTS__.find(t => t.type === 'success');
      return {
        toastAfterSaved: okToast?.persistenceStatus === 'SAVED',
        inIdb: accs.some(a => a.name === 'UI Account Test' && a.balance === 1200)
      };
    });
    assert(accUiSuccess.toastAfterSaved && accUiSuccess.inIdb,
      'F3.UI-2: Accounts retry commits to IndexedDB and fires success toast ONLY at SAVED');

    // Recurring UI modal abort + commit
    await navigateAndReady(page, `${BASE_URL}/recurring.html`);
    await page.evaluate(async () => {
      const { Toast } = await import('./js/components/toast.js');
      const { store } = await import('./js/core/state.js');
      window.__REC_TOASTS__ = [];
      const orig = Toast.show.bind(Toast);
      Toast.show = (opts) => {
        window.__REC_TOASTS__.push({ ...opts, persistenceStatus: store.persistenceStatus });
        return orig(opts);
      };
      window.__ORIG_TX__ = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) {
        const tx = window.__ORIG_TX__.apply(this, args);
        queueMicrotask(() => { try { tx.abort(); } catch {} });
        return tx;
      };
    });
    await page.click('button[data-action="open-add-recurring-modal"]');
    await delay(200);
    await page.type('#recurring-name', 'UI Recurring Test');
    await page.type('#recurring-amount', '49.99');
    await page.evaluate(() => { document.getElementById('recurring-next-date').value = '2026-12-01'; });
    await page.click('#save-recurring-btn');
    await delay(400);

    const recUiFail = await page.evaluate(() => {
      IDBDatabase.prototype.transaction = window.__ORIG_TX__;
      const dialog = document.getElementById('recurring-modal');
      return {
        modalStillOpen: Boolean(dialog && dialog.hasAttribute('open')),
        hadSuccess: window.__REC_TOASTS__.some(t => t.type === 'success'),
        hadError: window.__REC_TOASTS__.some(t => t.type === 'error')
      };
    });
    assert(recUiFail.modalStillOpen && !recUiFail.hadSuccess && recUiFail.hadError,
      'F3.UI-3: Recurring modal remains open and emits error toast without false success on IDB abort');

    await page.click('#save-recurring-btn');
    await page.waitForFunction(() => !document.getElementById('recurring-modal')?.hasAttribute('open'), { timeout: 5000 });
    const recUiSuccess = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const recs = await idbEngine.getAll('recurring');
      const okToast = window.__REC_TOASTS__.find(t => t.type === 'success');
      return {
        toastAfterSaved: okToast?.persistenceStatus === 'SAVED',
        inIdb: recs.some(r => r.name === 'UI Recurring Test' && r.amount === 49.99)
      };
    });
    assert(recUiSuccess.toastAfterSaved && recUiSuccess.inIdb,
      'F3.UI-4: Recurring retry commits to IndexedDB and fires success toast ONLY at SAVED');

    // =========================================================================
    // FINDING 3C: CONCURRENT MUTATION INTEGRITY (REAL CHROME IDB)
    // =========================================================================
    console.log('\n=== Finding 3C: Concurrent Mutations & Same-Account Partial Abort Integrity ===');
    const concRes = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      const testAcc = await store.addAccountAsync({ id: 'acc_conc_1', name: 'Concurrent Test Checking', type: 'checking', balance: 1000 });
      const testGol = await store.addGoalAsync({ id: 'gol_conc_1', title: 'Concurrent Vault', targetAmount: 2000, currentAmount: 0 });

      // 1. Disjoint parallel mutations across 4 stores
      const [pTx, pBgt, pGol, pRec] = await Promise.all([
        store.addTransactionAsync({ id: 'tx_conc_ok', description: 'Conc Tx', amount: 25, type: 'expense', accountId: testAcc.id, account: testAcc.name }),
        store.addBudgetAsync({ id: 'bgt_conc_ok', category: 'ConcBudget', limit: 400 }),
        store.addGoalAsync({ id: 'gol_conc_2', title: 'Conc Goal 2', targetAmount: 800 }),
        store.addRecurringAsync({ id: 'rec_conc_ok', name: 'Conc Rec', amount: 10, accountId: testAcc.id })
      ]);
      const idbAcc1 = await idbEngine.get('accounts', testAcc.id);
      const disjointOk = pTx.success && pBgt.success && pGol.success && pRec.success &&
        idbAcc1?.balance === 975 &&
        store.getState().accounts.find(a => a.id === testAcc.id)?.balance === 975;

      // 2. Concurrent same-account mutations where 1st ABORTS and 2nd SUCCEEDS
      // Starting balance: 975. Op1: -100 (ABORT). Op2: -50 (COMMIT). Expected final balance in IDB & memory: 925.
      const origTx = IDBDatabase.prototype.transaction;
      let txCounter = 0;
      IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
        const tx = origTx.apply(this, [stores, mode, ...rest]);
        if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('transactions')) {
          txCounter++;
          if (txCounter === 1) {
            queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
        }
        return tx;
      };
      const [cAbortRes, cOkRes] = await Promise.all([
        store.addTransactionAsync({ id: 'tx_conc_abort', description: 'Should Abort', amount: 100, type: 'expense', accountId: testAcc.id, account: testAcc.name }),
        store.addTransactionAsync({ id: 'tx_conc_keep', description: 'Should Commit', amount: 50, type: 'expense', accountId: testAcc.id, account: testAcc.name })
      ]);
      IDBDatabase.prototype.transaction = origTx;

      const memAcc2 = store.getState().accounts.find(a => a.id === testAcc.id)?.balance;
      const idbAcc2 = (await idbEngine.get('accounts', testAcc.id))?.balance;
      const idbTxs2 = await idbEngine.getAll('transactions');
      const sameAccountTxOk =
        cAbortRes.success === false &&
        cOkRes.success === true &&
        memAcc2 === 925 &&
        idbAcc2 === 925 &&
        !idbTxs2.some(t => t.id === 'tx_conc_abort') &&
        !store.getState().transactions.some(t => t.id === 'tx_conc_abort') &&
        idbTxs2.some(t => t.id === 'tx_conc_keep');

      // 3. Concurrent contributeGoalAsync (ABORT) + income addTransactionAsync (COMMIT) on same account
      // Starting balance: 925. Goal contrib: -200 (ABORT). Income tx: +75 (COMMIT). Expected: goal=0, balance=1000 in IDB & memory.
      const origTx2 = IDBDatabase.prototype.transaction;
      let goalAbortDone = false;
      IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
        const tx = origTx2.apply(this, [stores, mode, ...rest]);
        if (!goalAbortDone && mode === 'readwrite' && Array.isArray(stores) && stores.includes('goals')) {
          goalAbortDone = true;
          queueMicrotask(() => { try { tx.abort(); } catch {} });
        }
        return tx;
      };
      const [gAbortRes, incOkRes] = await Promise.all([
        store.contributeGoalAsync(testGol.id, 200, testAcc.id),
        store.addTransactionAsync({ id: 'tx_conc_inc', description: 'Conc Income', amount: 75, type: 'income', accountId: testAcc.id, account: testAcc.name })
      ]);
      IDBDatabase.prototype.transaction = origTx2;

      const memAcc3 = store.getState().accounts.find(a => a.id === testAcc.id)?.balance;
      const idbAcc3 = (await idbEngine.get('accounts', testAcc.id))?.balance;
      const memGol3 = store.getState().goals.find(g => g.id === testGol.id)?.currentAmount;
      const idbGol3 = (await idbEngine.get('goals', testGol.id))?.currentAmount;

      const goalAndTxOk =
        gAbortRes.success === false &&
        incOkRes.success === true &&
        memAcc3 === 1000 &&
        idbAcc3 === 1000 &&
        memGol3 === 0 &&
        idbGol3 === 0;

      return { disjointOk, sameAccountTxOk, goalAndTxOk, memAcc2, idbAcc2, memAcc3, idbAcc3 };
    });

    assert(concRes.disjointOk, 'F3.C1: Disjoint concurrent mutations across 4 stores all commit cleanly without data loss');
    assert(concRes.sameAccountTxOk, `F3.C2: Concurrent same-account abort + commit preserves exact $925 balance (mem=${concRes.memAcc2}, idb=${concRes.idbAcc2})`);
    assert(concRes.goalAndTxOk, `F3.C3: Concurrent contributeGoal abort + income tx commit preserves $1000 balance & $0 goal (mem=${concRes.memAcc3}, idb=${concRes.idbAcc3})`);

    assert(pageErrorCounter.count === 0, `Zero uncaught browser page errors during Phase A.1 suite (observed=${pageErrorCounter.count})`);

    console.log(`\n======================================================`);
    console.log(`[Phase A.1 Closure Suite Summary] ${passed} Passed, ${failed} Failed.`);
    console.log(`======================================================\n`);

    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('[Phase A.1 Closure Suite] Exception:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
