/**
 * Ledgexia Intelligence 2.0 - Real IndexedDB Browser Persistence Test Suite
 * Executes 15 comprehensive persistence and migration scenarios in real Google Chrome via Puppeteer.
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

(async () => {
  await waitForServer();
  console.log(`[Real IDB Persistence Suite] Server verified live at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;
  const results = [];

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ PASS: ${message}`);
      passed++;
      results.push({ test: message, status: 'PASS' });
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
      results.push({ test: message, status: 'FAIL' });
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
      // Filter out high-frequency runtime logs
      const txt = msg.text();
      if (txt.includes('STATE MUTATION') || txt.includes('DOM UPDATE')) return;
      console.log(`    [Browser Console] ${txt}`);
    });
    page.on('pageerror', err => {
      console.error(`    [Browser Page Error] ${err.message}`);
    });

    // Initial navigation
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

    // =========================================================================
    // SCENARIO 1: Create transaction in UI -> reload page -> verify in IDB and DOM
    // =========================================================================
    console.log('\n--- Scenario 1: Create Transaction -> Reload -> Verify IDB & DOM ---');
    await navigateAndReady(page, `${BASE_URL}/transactions.html`);
    await page.click('button[data-action="add-transaction"]');
    await delay(300);
    await page.type('#tx-description', 'Real Groceries Expense');
    await page.select('#tx-type', 'expense');
    await page.type('#tx-amount', '125.50');
    await page.select('#tx-category', 'Groceries');
    await page.click('#add-transaction-form button[type="submit"]');
    await delay(600);

    // Verify row appeared in DOM
    const s1RowBeforeReload = await page.evaluate(() => {
      return document.getElementById('transactions-table-body')?.textContent.includes('Real Groceries Expense');
    });
    assert(s1RowBeforeReload === true, 'S1.1: Transaction rendered in DOM immediately');

    // Reload page
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s1DomAfterReload = await page.evaluate(() => {
      return document.getElementById('transactions-table-body')?.textContent.includes('Real Groceries Expense');
    });
    assert(s1DomAfterReload === true, 'S1.2: Transaction persisted in DOM after full page reload');

    const s1IdbAfterReload = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('transactions');
      return all.some(t => t.description === 'Real Groceries Expense' && t.amount === 125.50);
    });
    assert(s1IdbAfterReload === true, 'S1.3: Transaction authoritatively persisted in IndexedDB');

    // =========================================================================
    // SCENARIO 2: Delete transaction in UI -> reload page -> verify NO resurrection
    // =========================================================================
    console.log('\n--- Scenario 2: Delete Transaction -> Reload -> Verify No Resurrection ---');
    const deleteTargetId = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('transactions');
      const match = all.find(t => t.description === 'Real Groceries Expense');
      return match ? match.id : null;
    });

    await page.evaluate(async (txId) => {
      const { store } = await import('./js/core/state.js');
      await store.deleteTransactionAsync(txId);
    }, deleteTargetId);
    await delay(400);

    // Reload page
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s2DomDeleted = await page.evaluate(() => {
      return !document.getElementById('transactions-table-body')?.textContent.includes('Real Groceries Expense');
    });
    assert(s2DomDeleted === true, 'S2.1: Deleted transaction absent from DOM after reload');

    const s2IdbDeleted = await page.evaluate(async (txId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('transactions');
      return !all.some(t => t.id === txId);
    }, deleteTargetId);
    assert(s2IdbDeleted === true, 'S2.2: Deleted transaction permanently absent from IndexedDB (no resurrection)');

    // =========================================================================
    // SCENARIO 3: Edit transaction in UI -> reload page -> verify updated values persist
    // =========================================================================
    console.log('\n--- Scenario 3: Edit Transaction -> Reload -> Verify Updated Values Persist ---');
    const editTargetId = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('transactions');
      return all[0].id;
    });

    await page.evaluate(async (txId) => {
      const { store } = await import('./js/core/state.js');
      await store.editTransactionAsync(txId, {
        description: 'Renamed Utility Bill Payment',
        amount: 88.75
      });
    }, editTargetId);
    await delay(400);

    // Reload page
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s3IdbEdited = await page.evaluate(async (txId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const all = await idbEngine.getAll('transactions');
      const match = all.find(t => t.id === txId);
      return match && match.description === 'Renamed Utility Bill Payment' && match.amount === 88.75;
    }, editTargetId);
    assert(Boolean(s3IdbEdited) === true, 'S3.1: Edited transaction description and amount persisted in IndexedDB');

    // =========================================================================
    // SCENARIO 4: Transfer between accounts -> reload page -> verify both balances correct
    // =========================================================================
    console.log('\n--- Scenario 4: Account Transfer -> Reload -> Verify Both Balances ---');
    await navigateAndReady(page, `${BASE_URL}/accounts.html`);

    const s4InitialBalances = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const accounts = store.getState().accounts;
      return {
        checking: accounts[0],
        savings: accounts[1]
      };
    });

    const s4TransferAmount = 250.00;
    await page.evaluate(async (amt, srcId, destId) => {
      const { store } = await import('./js/core/state.js');
      await store.addTransactionAsync({
        description: 'Monthly Savings Transfer',
        amount: amt,
        type: 'transfer',
        accountId: srcId,
        destinationAccountId: destId,
        category: 'Transfer'
      });
    }, s4TransferAmount, s4InitialBalances.checking.id, s4InitialBalances.savings.id);
    await delay(500);

    // Reload page
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s4BalancesAfterReload = await page.evaluate(async (srcId, destId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const accounts = await idbEngine.getAll('accounts');
      return {
        checking: accounts.find(a => a.id === srcId)?.balance,
        savings: accounts.find(a => a.id === destId)?.balance
      };
    }, s4InitialBalances.checking.id, s4InitialBalances.savings.id);

    const expectedChecking = Math.round((s4InitialBalances.checking.balance - s4TransferAmount) * 100) / 100;
    const expectedSavings = Math.round((s4InitialBalances.savings.balance + s4TransferAmount) * 100) / 100;

    assert(s4BalancesAfterReload.checking === expectedChecking,
      `S4.1: Source checking balance decremented correctly: expected ${expectedChecking}, got ${s4BalancesAfterReload.checking}`);
    assert(s4BalancesAfterReload.savings === expectedSavings,
      `S4.2: Destination savings balance incremented correctly: expected ${expectedSavings}, got ${s4BalancesAfterReload.savings}`);

    // =========================================================================
    // SCENARIO 5: Delete account with dependent transactions -> safe rejection -> reload
    // =========================================================================
    console.log('\n--- Scenario 5: Delete Account with Dependent Tx -> Safe Rejection ---');
    const s5Result = await page.evaluate(async (accId) => {
      const { store } = await import('./js/core/state.js');
      return await store.deleteAccount(accId);
    }, s4InitialBalances.checking.id);

    assert(s5Result === false || (s5Result && s5Result.success === false),
      `S5.1: Account deletion safely rejected due to dependent transactions`);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s5AccountStillExists = await page.evaluate(async (accId) => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const accounts = await idbEngine.getAll('accounts');
      return accounts.some(a => a.id === accId);
    }, s4InitialBalances.checking.id);
    assert(s5AccountStillExists === true, 'S5.2: Account preserved in IndexedDB after rejected deletion');

    // =========================================================================
    // SCENARIO 6: Add budget -> reload page -> verify budget in IDB and DOM
    // =========================================================================
    console.log('\n--- Scenario 6: Add Budget -> Reload -> Verify IDB & DOM ---');
    await navigateAndReady(page, `${BASE_URL}/budgets.html`);

    await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      await store.addBudgetAsync({
        category: 'Entertainment',
        limit: 350.00,
        period: 'monthly'
      });
    });
    await delay(400);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s6IdbBudget = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const budgets = await idbEngine.getAll('budgets');
      return budgets.some(b => b.category === 'Entertainment' && b.limit === 350.00);
    });
    assert(s6IdbBudget === true, 'S6.1: New budget persisted in IndexedDB');

    const s6DomBudget = await page.evaluate(() => {
      return document.body.textContent.includes('Entertainment');
    });
    assert(s6DomBudget === true, 'S6.2: New budget rendered in DOM after reload');

    // =========================================================================
    // SCENARIO 7: Add goal -> reload page -> verify goal in IDB and DOM
    // =========================================================================
    console.log('\n--- Scenario 7: Add Goal -> Reload -> Verify IDB & DOM ---');
    await navigateAndReady(page, `${BASE_URL}/goals.html`);

    await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      await store.addGoalAsync({
        name: 'New High-End Workstation',
        targetAmount: 4500.00,
        currentAmount: 1200.00,
        deadline: '2027-06-30'
      });
    });
    await delay(400);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s7IdbGoal = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const goals = await idbEngine.getAll('goals');
      return goals.some(g => g.name === 'New High-End Workstation' && g.targetAmount === 4500.00);
    });
    assert(s7IdbGoal === true, 'S7.1: New goal persisted in IndexedDB');

    const s7DomGoal = await page.evaluate(() => {
      return document.body.textContent.includes('New High-End Workstation');
    });
    assert(s7DomGoal === true, 'S7.2: New goal rendered in DOM after reload');

    // =========================================================================
    // SCENARIO 8: Add recurring obligation -> reload page -> verify in IDB and DOM
    // =========================================================================
    console.log('\n--- Scenario 8: Add Recurring Obligation -> Reload -> Verify IDB & DOM ---');
    await navigateAndReady(page, `${BASE_URL}/recurring.html`);

    await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      await store.addRecurringAsync({
        name: 'Figma Organization Cloud',
        amount: 45.00,
        frequency: 'monthly',
        category: 'Software'
      });
    });
    await delay(400);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const s8IdbRec = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const recurring = await idbEngine.getAll('recurring');
      return recurring.some(r => r.name === 'Figma Organization Cloud' && r.amount === 45.00);
    });
    assert(s8IdbRec === true, 'S8.1: New recurring obligation persisted in IndexedDB');

    const s8DomRec = await page.evaluate(() => {
      return document.body.textContent.includes('Figma Organization Cloud');
    });
    assert(s8DomRec === true, 'S8.2: New recurring obligation rendered in DOM after reload');

    // =========================================================================
    // SCENARIO 9: Force IDB transaction abort -> verify rollback & error notif (no false success)
    // =========================================================================
    console.log('\n--- Scenario 9: Force Transaction Abort -> Rollback & Error Notification ---');
    const s9Result = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { storage } = await import('./js/data/storage.js');

      // Temporarily mock persistEntityMutation to abort
      const original = storage.persistEntityMutation;
      storage.persistEntityMutation = async () => {
        return { success: false, error: 'Simulated forced transaction abort' };
      };

      const initialCount = store.getState().transactions.length;
      const res = await store.addTransactionAsync({
        description: 'Doomed Transaction',
        amount: 999.99,
        type: 'expense'
      });

      storage.persistEntityMutation = original; // restore
      const finalCount = store.getState().transactions.length;
      const notifs = store.getState().notifications;
      const errorNotif = notifs.find(n => n.title.includes('Persistence Failed') || n.type === 'error');

      return {
        writeSuccess: res.success,
        countRolledBack: (initialCount === finalCount),
        hasErrorNotif: Boolean(errorNotif),
        status: store.persistenceStatus
      };
    });

    assert(s9Result.writeSuccess === false, 'S9.1: Aborted transaction returns write failure (no false success)');
    assert(s9Result.countRolledBack === true, 'S9.2: In-memory optimistic UI rolled back successfully');
    assert(s9Result.hasErrorNotif === true, 'S9.3: Error notification logged for user visibility');
    assert(s9Result.status === 'ERROR', 'S9.4: Store durability status reflects ERROR');

    // =========================================================================
    // SCENARIO 10: Simulate localStorage quota exhaustion -> verify IDB succeeds
    // =========================================================================
    console.log('\n--- Scenario 10: localStorage Quota Exhaustion -> IDB Succeeds Normally ---');
    const s10Result = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const originalSetItem = localStorage.setItem;

      // Mock localStorage quota exhaustion
      localStorage.setItem = () => {
        const err = new Error('QuotaExceededError: DOM Exception 22');
        err.name = 'QuotaExceededError';
        throw err;
      };

      const res = await store.addTransactionAsync({
        description: 'Resilient Quota Expense',
        amount: 55.00,
        type: 'expense',
        category: 'General'
      });

      localStorage.setItem = originalSetItem; // restore
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const txs = await idbEngine.getAll('transactions');
      const existsInIdb = txs.some(t => t.description === 'Resilient Quota Expense');

      return {
        saveSuccess: res.success,
        persistedToIdb: existsInIdb,
        status: store.persistenceStatus
      };
    });

    assert(s10Result.saveSuccess === true, 'S10.1: Operation succeeded despite localStorage quota failure');
    assert(s10Result.persistedToIdb === true, 'S10.2: Authoritative IndexedDB received record normally');
    assert(s10Result.status === 'SAVED', 'S10.3: Durability status is SAVED');

    // =========================================================================
    // SCENARIO 11: Interrupted migration -> verify source data remains intact & recoverable
    // =========================================================================
    console.log('\n--- Scenario 11: Interrupted Migration -> Source Intact & Recoverable ---');
    const s11Result = await page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Setup synthetic legacy state
      const legacyState = {
        accounts: [{ id: 'leg_acc_1', name: 'Legacy Checking', balance: 1500 }],
        transactions: [{ id: 'leg_tx_1', description: 'Legacy Rent', amount: 1200, accountId: 'leg_acc_1' }],
        budgets: [],
        goals: [],
        recurring: []
      };
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify(legacyState));

      // Mock failure during staged ingestion
      const origPut = idbEngine.put;
      idbEngine.put = async (storeName, record) => {
        if (storeName === 'meta' && record.key === 'migration_status') {
          throw new Error('Simulated network/power cut during migration activation');
        }
        return origPut.call(idbEngine, storeName, record);
      };

      const migResult = await migrationEngine.performMigration();
      idbEngine.put = origPut; // restore

      // Check source data in localStorage
      const sourceRaw = localStorage.getItem('ledgexia_ledgexia_state_v1');
      const sourceIntact = sourceRaw !== null && JSON.parse(sourceRaw).accounts.length === 1;
      const backupExists = localStorage.getItem('ledgexia_migration_backup_v2_pre') !== null;

      return {
        migrationFailed: (migResult.success === false),
        sourceIntact,
        backupExists,
        rolledBack: migResult.rolledBack
      };
    });

    assert(s11Result.migrationFailed === true, 'S11.1: Interrupted migration cleanly reported failure');
    assert(s11Result.sourceIntact === true, 'S11.2: Source financial data completely intact in localStorage');
    assert(s11Result.backupExists === true, 'S11.3: Pre-migration safety snapshot exists');
    assert(s11Result.rolledBack === true, 'S11.4: Migration rolled back staged state');

    // =========================================================================
    // SCENARIO 12: Repeat migration -> verify no duplicate records created
    // =========================================================================
    console.log('\n--- Scenario 12: Repeat Migration -> Zero Duplication ---');
    const s12Result = await page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Clear meta migration_status so performMigration runs
      await idbEngine.delete('meta', 'migration_status');

      const legacyState = {
        accounts: [{ id: 'dup_acc_1', name: 'Dup Checking', balance: 500 }],
        transactions: [
          { id: 'dup_tx_1', description: 'Dup Expense', amount: 50, accountId: 'dup_acc_1' }
        ],
        budgets: [],
        goals: [],
        recurring: []
      };
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify(legacyState));

      // Run migration 1
      await migrationEngine.performMigration();
      const count1 = (await idbEngine.getAll('transactions')).length;

      // Run migration 2
      await idbEngine.delete('meta', 'migration_status');
      await migrationEngine.performMigration();
      const count2 = (await idbEngine.getAll('transactions')).length;

      return { count1, count2 };
    });

    assert(s12Result.count1 === s12Result.count2,
      `S12.1: Repeated migration created zero duplicate records (Run 1: ${s12Result.count1}, Run 2: ${s12Result.count2})`);

    // =========================================================================
    // SCENARIO 13: Migration with invalid accountId -> orphan quarantined
    // =========================================================================
    console.log('\n--- Scenario 13: Invalid Relationship -> Quarantine Orphan ---');
    const s13Result = await page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      await idbEngine.delete('meta', 'migration_status');
      const corruptState = {
        accounts: [{ id: 'valid_acc_1', name: 'Valid Checking', balance: 1000 }],
        transactions: [
          { id: 'valid_tx_1', description: 'Valid Tx', amount: 100, accountId: 'valid_acc_1' },
          { id: 'orphan_tx_2', description: 'Orphaned Tx Missing Account', amount: 50, accountId: 'NONEXISTENT_ACC' }
        ],
        budgets: [],
        goals: [],
        recurring: []
      };
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify(corruptState));

      const migRes = await migrationEngine.performMigration();
      const activeTxs = await idbEngine.getAll('transactions');
      const quarantinedMeta = await idbEngine.get('meta', 'quarantined_orphans');

      return {
        quarantinedCount: migRes.quarantinedCount,
        hasOrphanInActive: activeTxs.some(t => t.id === 'orphan_tx_2'),
        quarantineMetaExists: Boolean(quarantinedMeta && quarantinedMeta.records?.length === 1)
      };
    });

    assert(s13Result.quarantinedCount === 1, 'S13.1: Exactly 1 orphan detected and quarantined');
    assert(s13Result.hasOrphanInActive === false, 'S13.2: Orphan excluded from active transactions ledger');
    assert(s13Result.quarantineMetaExists === true, 'S13.3: Orphan preserved in metadata quarantine for review');

    // =========================================================================
    // SCENARIO 14: Verify entity counts match source after migration
    // =========================================================================
    console.log('\n--- Scenario 14: Entity Count Verification ---');
    const s14Result = await page.evaluate(async () => {
      const { migrationEngine } = await import('./js/data/migration.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');

      await idbEngine.delete('meta', 'migration_status');
      const fullState = {
        accounts: [
          { id: 'acc_a', name: 'A', balance: 100 },
          { id: 'acc_b', name: 'B', balance: 200 }
        ],
        transactions: [
          { id: 'tx_a', description: 'Tx A', amount: 10, accountId: 'acc_a' },
          { id: 'tx_b', description: 'Tx B', amount: 20, accountId: 'acc_b' }
        ],
        budgets: [
          { id: 'bgt_a', category: 'Food', limit: 100 }
        ],
        goals: [
          { id: 'goal_a', name: 'Goal A', targetAmount: 500, currentAmount: 100 }
        ],
        recurring: [
          { id: 'rec_a', name: 'Rec A', amount: 15 }
        ]
      };
      localStorage.setItem('ledgexia_ledgexia_state_v1', JSON.stringify(fullState));

      const res = await migrationEngine.performMigration();
      return {
        reported: res.count,
        expected: {
          accounts: 2,
          transactions: 2,
          budgets: 1,
          goals: 1,
          recurring: 1
        }
      };
    });

    assert(s14Result.reported.accounts === s14Result.expected.accounts, 'S14.1: Accounts count verified: 2');
    assert(s14Result.reported.transactions === s14Result.expected.transactions, 'S14.2: Transactions count verified: 2');
    assert(s14Result.reported.budgets === s14Result.expected.budgets, 'S14.3: Budgets count verified: 1');
    assert(s14Result.reported.goals === s14Result.expected.goals, 'S14.4: Goals count verified: 1');
    assert(s14Result.reported.recurring === s14Result.expected.recurring, 'S14.5: Recurring count verified: 1');

    // =========================================================================
    // SCENARIO 15: Verify database close and reopen preserves all data
    // =========================================================================
    console.log('\n--- Scenario 15: Database Close and Reopen Data Preservation ---');
    const s15Result = await page.evaluate(async () => {
      const { idbEngine } = await import('./js/data/indexeddb.js');

      // Count before close
      const beforeTxs = await idbEngine.getAll('transactions');
      const beforeAccounts = await idbEngine.getAll('accounts');

      // Physically close connection
      idbEngine.close();

      // Reopen connection and verify counts
      const afterTxs = await idbEngine.getAll('transactions');
      const afterAccounts = await idbEngine.getAll('accounts');

      return {
        txPreserved: (beforeTxs.length === afterTxs.length && beforeTxs.length > 0),
        accPreserved: (beforeAccounts.length === afterAccounts.length && beforeAccounts.length > 0)
      };
    });

    assert(s15Result.txPreserved === true, 'S15.1: All transactions preserved across physical database close and reopen');
    assert(s15Result.accPreserved === true, 'S15.2: All accounts preserved across physical database close and reopen');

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
