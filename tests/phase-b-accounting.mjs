/**
 * Ledgexia Intelligence 2.0 — Phase B Double-Entry Accounting & Financial Integrity Test Suite
 * Executes end-to-end tests in real headless Google Chrome against real LedgexiaDB v3 (IndexedDB)
 * covering all 22 required Phase B scenarios, real tx.abort() atomic rollback, concurrent ops,
 * multi-currency isolation, v2->v3 historical backfill, Stage 2 reconciliation, and Stage 3 promotion.
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8095;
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

async function withIsolatedContext(browser, counters, fn) {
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
  console.log(`[Phase B Accounting Suite] Server running at ${BASE_URL}`);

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
    // PART 1: COA, DIRECT JOURNAL POSTING, VALIDATIONS, REVERSALS & TRANSACTION INTEGRATION
    // =========================================================================
    console.log('\n=== Part 1: COA, Journal Engine, Validations & Transaction Postings (Real IDB v3) ===');
    const part1 = await withIsolatedContext(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/accounts.html`);

      const r = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        const dbVersion = (await idbEngine.open()).version;
        const initCoaIdb = await idbEngine.getAll('chart_of_accounts');
        const classesPresent = new Set(initCoaIdb.map(c => c.type));

        // Reset clean clean workspace via exclusive setState for isolated accounting trace
        await store.setState({
          accounts: [],
          transactions: [],
          budgets: [],
          goals: [],
          recurring: []
        }, true);

        // 1 & 11. Create Asset & Liability accounts with opening balances
        const accChk = await store.addAccountAsync({ id: 'acc_b_chk', name: 'Ops Checking', type: 'checking', balance: 1000.00, currency: 'USD' });
        const accSav = await store.addAccountAsync({ id: 'acc_b_sav', name: 'Reserve Savings', type: 'savings', balance: 500.00, currency: 'USD' });
        const accCC = await store.addAccountAsync({ id: 'acc_b_cc', name: 'Corp Card', type: 'credit', balance: 250.00, currency: 'USD' });

        const coaAfterAccs = await idbEngine.getAll('chart_of_accounts');
        const coaChk = coaAfterAccs.find(c => c.linkedAccountId === 'acc_b_chk');
        const coaCC = coaAfterAccs.find(c => c.linkedAccountId === 'acc_b_cc');
        const openJeIdb = (await idbEngine.getAll('journal_entries')).filter(e => e.entryType === 'OPENING_BALANCE');

        // 2. Direct balanced journal entry
        const directOk = await store.postJournalEntryAsync({
          id: 'je_direct_ok',
          date: '2026-11-01',
          description: 'Direct Balanced Adjustment Check',
          currency: 'USD',
          postings: [
            { coaAccountId: 'coa_sys_expense_general_USD', accountClass: 'expense', currency: 'USD', debitMinor: 1999, creditMinor: 0 },
            { coaAccountId: 'coa_acc_acc_b_chk', accountClass: 'asset', currency: 'USD', debitMinor: 0, creditMinor: 1999 }
          ]
        });
        const idbDirect = await idbEngine.get('journal_entries', 'je_direct_ok');
        const idbDirectPostings = (await idbEngine.getAll('journal_postings')).filter(p => p.journalEntryId === 'je_direct_ok');

        // Reverse that direct test entry cleanly before transaction tests
        const revDirectOk = await store.reverseJournalEntryAsync('je_direct_ok', 'Cleanup direct entry');
        // 15. Duplicate reversal MUST fail
        const dupRevRejected = await store.reverseJournalEntryAsync('je_direct_ok', 'Duplicate attempt');

        // 3. Unbalanced journal entry rejected (even 1 minor unit diff!)
        const jeCountBeforeBad = (await idbEngine.getAll('journal_entries')).length;
        const unbalancedRes = await store.postJournalEntryAsync({
          id: 'je_unbalanced',
          date: '2026-11-01',
          description: 'Unbalanced Entry',
          currency: 'USD',
          postings: [
            { coaAccountId: 'coa_sys_expense_general_USD', accountClass: 'expense', currency: 'USD', debitMinor: 5000, creditMinor: 0 },
            { coaAccountId: 'coa_acc_acc_b_chk', accountClass: 'asset', currency: 'USD', debitMinor: 0, creditMinor: 4999 }
          ]
        });
        const singleLegRes = await store.postJournalEntryAsync({
          id: 'je_single_leg',
          date: '2026-11-01',
          description: 'Single Posting Invalid',
          currency: 'USD',
          postings: [
            { coaAccountId: 'coa_sys_expense_general_USD', accountClass: 'expense', currency: 'USD', debitMinor: 500, creditMinor: 0 }
          ]
        });
        const jeCountAfterBad = (await idbEngine.getAll('journal_entries')).length;

        // 5. Income (+300.50 to Checking -> 1300.50)
        const txInc = await store.addTransactionAsync({ id: 'tx_b_inc', description: 'Client Retainer', type: 'income', category: 'Income', amount: 300.50, accountId: 'acc_b_chk' });
        // 6. Expense (-120.25 from Checking -> 1180.25) & Overdraft Check (-1300.00 -> -119.75 -> deleted later)
        const txExp = await store.addTransactionAsync({ id: 'tx_b_exp', description: 'Cloud Compute', type: 'expense', category: 'Infrastructure', amount: 120.25, accountId: 'acc_b_chk' });
        // 8. Asset Refund (+20.25 -> 1200.50)
        const txRef = await store.addTransactionAsync({ id: 'tx_b_ref', description: 'Compute Rebate', type: 'refund', category: 'Infrastructure', amount: 20.25, accountId: 'acc_b_chk' });
        // 7. Transfer Asset -> Asset (200.00 Checking -> Savings: Chk 1000.50, Sav 700.00)
        const txTrf = await store.addTransactionAsync({ id: 'tx_b_trf', description: 'Sweep to Savings', type: 'transfer', category: 'Transfer', amount: 200.00, accountId: 'acc_b_chk', destinationAccountId: 'acc_b_sav' });
        // 9. Liability Expense (150.00 on CC: debt 250 -> 400)
        const txCCExp = await store.addTransactionAsync({ id: 'tx_b_ccexp', description: 'SaaS Annual', type: 'expense', category: 'Subscriptions', amount: 150.00, accountId: 'acc_b_cc' });
        // 10. Liability Payment Transfer (Checking -> CC: Chk 1000.50 -> 900.50, CC 400 -> 300) + CC Refund (-50 -> 250)
        const txCCPay = await store.addTransactionAsync({ id: 'tx_b_ccpay', description: 'Pay Card Bill', type: 'transfer', category: 'Transfer', amount: 100.00, accountId: 'acc_b_chk', destinationAccountId: 'acc_b_cc' });
        const txCCRef = await store.addTransactionAsync({ id: 'tx_b_ccref', description: 'Merchant Credit', type: 'refund', category: 'Subscriptions', amount: 50.00, accountId: 'acc_b_cc' });

        // 12. Edit transaction twice (tx_b_exp amount 120.25 -> 100.25 -> 110.25 => Chk Net -110.25, Sav 700, CC 250, Chk = 900.50 + 10 = 910.50)
        const editRes = await store.editTransactionAsync('tx_b_exp', { amount: 100.25, description: 'Cloud Compute Revised' });
        const editRes2 = await store.editTransactionAsync('tx_b_exp', { amount: 110.25, description: 'Cloud Compute Final' });
        const idbJesAfterEdit = await idbEngine.getAll('journal_entries');
        const expChain = idbJesAfterEdit.filter(e => e.referenceTransactionId === 'tx_b_exp');
        const hasOrigAndRevAndRep = expChain.length === 5 &&
          expChain.filter(e => e.entryType === 'REVERSAL').length === 2 &&
          expChain.filter(e => Boolean(e.replacesEntryId)).length === 2;

        // 13. Delete transaction (tx_b_inc +300.50 reversed => Chk 910.50 -> 610.00)
        const delRes = await store.deleteTransactionAsync('tx_b_inc');
        const idbJesAfterDel = await idbEngine.getAll('journal_entries');
        const incRevCount = idbJesAfterDel.filter(e => e.referenceTransactionId === 'tx_b_inc' && e.entryType === 'REVERSAL').length;

        // Overdraft & Recovery + Goal Contribution + Liability Direct Payment & Loan test
        const overdraftExp = await store.addTransactionAsync({ id: 'tx_b_od', description: 'Overdraft Allowed Check', type: 'expense', category: 'General', amount: 700.00, accountId: 'acc_b_chk' });
        const memAfterOd = store.getState().accounts.find(a => a.id === 'acc_b_chk')?.balance;
        await store.deleteTransactionAsync('tx_b_od'); // restores Chk 610.00

        // Direct income payment on Credit Card (CC 250 -> 200)
        const ccDirectPay = await store.addTransactionAsync({ id: 'tx_b_ccincpay', description: 'Direct Card Pay', type: 'income', category: 'Income', amount: 50.00, accountId: 'acc_b_cc' });

        // Goal contribution (-60 from Chk 610 -> 550)
        const golSeed = await store.addGoalAsync({ id: 'gol_b_1', title: 'Phase B Reserve', targetAmount: 500, currentAmount: 0 });
        const golContrib = await store.contributeGoalAsync('gol_b_1', 60.00, 'acc_b_chk');

        // Account Balance Adjustment (editAccount Chk 550 -> 650, plus metadata-only rename does not add entry)
        const jePreMetaEdit = (await idbEngine.getAll('journal_entries')).length;
        const metaEditOk = await store.editAccountAsync('acc_b_chk', { name: 'Ops Checking Renamed' });
        const jePostMetaEdit = (await idbEngine.getAll('journal_entries')).length;
        const adjRes = await store.editAccountAsync('acc_b_chk', { balance: 650.00 });

        // Delete an empty-tx new account (tests account closure entry + COA inactive preservation)
        const tmpAcc = await store.addAccountAsync({ id: 'acc_b_tmp', name: 'Temp Closure Acc', type: 'checking', balance: 75.00 });
        const tmpDel = await store.deleteAccountAsync('acc_b_tmp');
        const tmpCoaAfterDel = await idbEngine.get('chart_of_accounts', 'coa_acc_acc_b_tmp');

        // Reconcile full sequence
        const rec = store.runReconciliation();
        const memAccs = store.getState().accounts;
        const idbAccs = await idbEngine.getAll('accounts');
        const idbAudit = await idbEngine.getAll('audit_events');

        return {
          dbVersion,
          hasAll5Classes: ['asset', 'liability', 'equity', 'revenue', 'expense'].every(cls => classesPresent.has(cls)),
          coaMappingsOk: coaChk?.type === 'asset' && coaChk?.normalBalance === 'debit' && coaCC?.type === 'liability' && coaCC?.normalBalance === 'credit',
          openEntriesOk: openJeIdb.length === 3,
          directPostedOk: directOk.success === true && idbDirect?.totalDebitMinor === 1999 && idbDirect?.totalCreditMinor === 1999 && idbDirectPostings.length === 2,
          revOk: revDirectOk.success === true && revDirectOk.reversalEntry?.reversalOf === 'je_direct_ok' && revDirectOk.reversalEntry?.reversalReason === 'Cleanup direct entry',
          dupRevBlocked: dupRevRejected.success === false,
          unbalancedRejected: unbalancedRes.success === false && singleLegRes.success === false && jeCountBeforeBad === jeCountAfterBad,
          allTxCommitted: txInc.success && txExp.success && txRef.success && txTrf.success && txCCExp.success && txCCPay.success && txCCRef.success && editRes.success && editRes2.success && delRes.success && overdraftExp.success && memAfterOd === -90 && ccDirectPay.success && golSeed.success && golContrib.success && metaEditOk.success && jePreMetaEdit === jePostMetaEdit && adjRes.success,
          hasOrigAndRevAndRep,
          incRevCount,
          tmpClosureOk: tmpAcc.success && tmpDel.success && tmpCoaAfterDel?.active === false,
          finalBalancesOk: memAccs.find(a => a.id === 'acc_b_chk')?.balance === 650 &&
            memAccs.find(a => a.id === 'acc_b_sav')?.balance === 700 &&
            memAccs.find(a => a.id === 'acc_b_cc')?.balance === 200 &&
            idbAccs.find(a => a.id === 'acc_b_chk')?.balance === 650,
          reconciliationPassed: rec.overallStatus === 'PASSED' && rec.safeToActivateStage3 === true && rec.summary.accountDiscrepancies === 0 && rec.invariants.unbalancedEntriesCount === 0 && rec.invariants.underPostedEntriesCount === 0,
          auditRecorded: idbAudit.length >= 12
        };
      });

      return r;
    });

    assert(part1.dbVersion >= 3, `1. IndexedDB upgraded cleanly to LedgexiaDB v3+ (got v${part1.dbVersion})`);
    assert(part1.hasAll5Classes && part1.coaMappingsOk && part1.openEntriesOk, '2. Chart of Accounts supports all 5 classes with normal balances, IDs, currencies & opening balance entries');
    assert(part1.directPostedOk, '3. Direct balanced journal entry posted with integer minor units and persisted in journal_entries & journal_postings');
    assert(part1.unbalancedRejected, '4. Unbalanced entry (by 1 minor unit) & <2-posting entry strictly rejected with zero IDB write');
    assert(part1.revOk && part1.dupRevBlocked, '5. Reversal entry posted with original-to-reversal reference + reason & duplicate reversal rejected');
    assert(part1.allTxCommitted && part1.finalBalancesOk, '6. Income, expense, refund, transfer, liability expense/payment/refund, edit, delete & adjustment preserve exact balances');
    assert(part1.hasOrigAndRevAndRep && part1.incRevCount === 1, '7. Transaction edits/deletes produce immutable REVERSAL + replacement chain in IndexedDB');
    assert(part1.tmpClosureOk, '8. Account disconnection deactivates COA record without deleting immutable journal history');
    assert(part1.reconciliationPassed && part1.auditRecorded, '9. Stage 2 reconciliation PASSED (diff=0) and append-only audit_events committed in IDB');

    // =========================================================================
    // PART 2: ATOMICITY, IDB ABORT ROLLBACK, CONCURRENCY & BATCH IMPORT
    // =========================================================================
    console.log('\n=== Part 2: Atomic IDB Abort Rollback & Concurrent Posting Integrity ===');
    const part2 = await withIsolatedContext(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

      return await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        const baseAcc = await store.addAccountAsync({ id: 'acc_b_atom', name: 'Atomic Checking', type: 'checking', balance: 1000.00 });
        const jeCountBase = (await idbEngine.getAll('journal_entries')).length;

        // Inject REAL tx.abort() on addTransactionAsync -> tx + account delta + journal entry MUST ALL roll back
        const origTx = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTx.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const abortedTxRes = await store.addTransactionAsync({
          id: 'tx_abort_atom',
          description: 'Must Abort Atomically',
          type: 'expense',
          category: 'General',
          amount: 125.50,
          accountId: 'acc_b_atom'
        });
        IDBDatabase.prototype.transaction = origTx;

        const idbTxAborted = await idbEngine.get('transactions', 'tx_abort_atom');
        const idbJesAfterAbort = await idbEngine.getAll('journal_entries');
        const idbAccAfterAbort = await idbEngine.get('accounts', 'acc_b_atom');
        const memAccAfterAbort = store.getState().accounts.find(a => a.id === 'acc_b_atom');
        const abortRollbackOk = abortedTxRes.success === false &&
          !idbTxAborted &&
          idbJesAfterAbort.length === jeCountBase &&
          store.getState().journalEntries.length === jeCountBase &&
          idbAccAfterAbort?.balance === 1000 &&
          memAccAfterAbort?.balance === 1000;

        // Also test tx.abort() on editTransactionAsync & deleteTransactionAsync & tampered JSON backup validation
        const edTarget = await store.addTransactionAsync({ id: 'tx_ed_ab', description: 'Editable Target', type: 'expense', category: 'General', amount: 40.00, accountId: 'acc_b_atom' });
        const jeCountBeforeEditAbort = (await idbEngine.getAll('journal_entries')).length;
        const origTxE = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTxE.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const abortedEdit = await store.editTransactionAsync('tx_ed_ab', { amount: 500.00, description: 'Aborted Edit' });
        const abortedDel = await store.deleteTransactionAsync('tx_ed_ab');
        IDBDatabase.prototype.transaction = origTxE;
        const jeCountAfterEditDelAbort = (await idbEngine.getAll('journal_entries')).length;
        const { Importer } = await import('./js/data/importer.js');
        const tamperedJsonCheck = Importer.validateBackupPayload({
          accounts: [{ id: 'a1', name: 'A1', balance: 10 }],
          transactions: [],
          journalEntries: [{
            id: 'je_tampered',
            postings: [
              { coaAccountId: 'coa_acc_a1', debitMinor: 1000, creditMinor: 0, currency: 'USD' },
              { coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 900, currency: 'USD' }
            ]
          }]
        });
        await store.deleteTransactionAsync('tx_ed_ab');
        // Note: deleting tx_ed_ab restores atomic checking balance back to 1000!
        const extraAbortChecks = edTarget.success && abortedEdit.success === false && abortedDel.success === false &&
          jeCountAfterEditDelAbort === jeCountBeforeEditAbort && tamperedJsonCheck.valid === false;

        // Batch import commit + abort rollback
        const batchOk = await store.importTransactionsBatchAsync([
          { id: 'tx_batch_1', description: 'Batch 1', type: 'expense', category: 'Utilities', amount: 40.00, accountId: 'acc_b_atom', account: 'Atomic Checking' },
          { id: 'tx_batch_2', description: 'Batch 2', type: 'income', category: 'Income', amount: 140.00, accountId: 'acc_b_atom', account: 'Atomic Checking' }
        ]);
        const origTxB = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          const tx = origTxB.apply(this, args);
          queueMicrotask(() => { try { tx.abort(); } catch {} });
          return tx;
        };
        const batchAbort = await store.importTransactionsBatchAsync([
          { id: 'tx_batch_fail', description: 'Batch Abort', type: 'expense', category: 'Utilities', amount: 999.00, accountId: 'acc_b_atom', account: 'Atomic Checking' }
        ]);
        IDBDatabase.prototype.transaction = origTxB;

        // Concurrent posting: tx1 (-50 COMMIT) + tx2 (-200 ABORT) + tx3 (-30 COMMIT) on same account -> 1100 - 50 - 30 = 1020
        const origTxC = IDBDatabase.prototype.transaction;
        let hitC = 0;
        IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
          const tx = origTxC.apply(this, [stores, mode, ...rest]);
          if (mode === 'readwrite' && Array.isArray(stores) && stores.includes('transactions')) {
            hitC++;
            if (hitC === 2) queueMicrotask(() => { try { tx.abort(); } catch {} });
          }
          return tx;
        };
        const [c1, c2, c3] = await Promise.all([
          store.addTransactionAsync({ id: 'tx_c1', description: 'Conc Keep 1', type: 'expense', category: 'General', amount: 50.00, accountId: 'acc_b_atom' }),
          store.addTransactionAsync({ id: 'tx_c2', description: 'Conc Abort 2', type: 'expense', category: 'General', amount: 200.00, accountId: 'acc_b_atom' }),
          store.addTransactionAsync({ id: 'tx_c3', description: 'Conc Keep 3', type: 'expense', category: 'General', amount: 30.00, accountId: 'acc_b_atom' })
        ]);
        IDBDatabase.prototype.transaction = origTxC;

        const idbAccFinal = await idbEngine.get('accounts', 'acc_b_atom');
        const memAccFinal = store.getState().accounts.find(a => a.id === 'acc_b_atom');
        const idbJesAll = await idbEngine.getAll('journal_entries');
        const recAfterConc = store.runReconciliation();

        return {
          abortRollbackOk: abortRollbackOk && extraAbortChecks,
          batchOk: batchOk.success === true && batchAbort.success === false && !(await idbEngine.get('transactions', 'tx_batch_fail')),
          concurrentOk: c1.success === true && c2.success === false && c3.success === true &&
            idbAccFinal?.balance === 1020 && memAccFinal?.balance === 1020 &&
            !idbJesAll.some(e => e.referenceTransactionId === 'tx_c2') &&
            idbJesAll.some(e => e.referenceTransactionId === 'tx_c1') &&
            idbJesAll.some(e => e.referenceTransactionId === 'tx_c3'),
          reconciledAfterConcurrency: recAfterConc.overallStatus === 'PASSED' && recAfterConc.safeToActivateStage3 === true
        };
      });
    });

    assert(part2.abortRollbackOk, '10. Real IDB tx.abort() rolls back transaction, balance delta, and journal entry atomically in memory & IDB');
    assert(part2.batchOk, '11. Atomic batch CSV import posts journal entries atomically and rolls back completely on abort');
    assert(part2.concurrentOk && part2.reconciledAfterConcurrency, '12. Concurrent postings + partial abort converge memory, IDB, journal entries, and Stage 2 reconciliation cleanly');

    // =========================================================================
    // PART 3: MULTI-CURRENCY ISOLATION, DISCREPANCY DETECTION, STAGE 3 & UI
    // =========================================================================
    console.log('\n=== Part 3: Multi-Currency Isolation, Discrepancy Detection, Stage 3 Gating & UI ===');
    const part3 = await withIsolatedContext(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/accounts.html`);

      const mcAndStage = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        await store.setState({ accounts: [], transactions: [], budgets: [], goals: [], recurring: [] }, true);
        await store.addAccountAsync({ id: 'acc_usd', name: 'USD Checking', type: 'checking', balance: 1000.00, currency: 'USD' });
        await store.addAccountAsync({ id: 'acc_inr', name: 'INR Savings', type: 'savings', balance: 50000.00, currency: 'INR' });
        await store.addAccountAsync({ id: 'acc_jpy', name: 'JPY Wallet', type: 'cash', balance: 12500, currency: 'JPY' });

        await store.addTransactionAsync({ id: 'tx_usd_exp', description: 'USD Lunch', type: 'expense', category: 'Dining', amount: 15.75, accountId: 'acc_usd' });
        await store.addTransactionAsync({ id: 'tx_inr_inc', description: 'INR Bonus', type: 'income', category: 'Income', amount: 2500.25, accountId: 'acc_inr' });
        await store.addTransactionAsync({ id: 'tx_jpy_exp', description: 'Tokyo Metro', type: 'expense', category: 'Transportation', amount: 450, accountId: 'acc_jpy' });

        // Cross-currency transfer WITHOUT FX rate must reject!
        const badFxTrf = await store.addTransactionAsync({
          id: 'tx_bad_fx', description: 'Ambiguous FX', type: 'transfer', amount: 100, accountId: 'acc_usd', destinationAccountId: 'acc_inr'
        });

        // Cross-currency transfer WITH destinationAmount succeeds and keeps each currency independently balanced!
        const okFxTrf = await store.addTransactionAsync({
          id: 'tx_ok_fx', description: 'USD->INR Remittance', type: 'transfer', amount: 100, destinationAmount: 8300, accountId: 'acc_usd', destinationAccountId: 'acc_inr'
        });

        const tb = store.getTrialBalance();
        const recClean = store.runReconciliation();

        // Stage 3 activation succeeds ONLY AFTER passing reconciliation
        const stage3On = await store.activateDerivedBalancesAsync();
        const derivedNetWorth = store.getAccountDisplayBalance(store.getState().accounts.find(a => a.id === 'acc_usd'));

        // Corrupt an IDB balance directly to simulate manual tampering / divergence, then reload & verify reconciliation CATCHES it!
        await idbEngine.put('accounts', {
          id: 'acc_usd', name: 'USD Checking', type: 'checking', balance: 9999.00, currency: 'USD'
        });

        return {
          badFxRejected: badFxTrf.success === false,
          okFxCommitted: okFxTrf.success === true,
          tbAllBalanced: tb.allBalanced && tb.currencies.length === 3 &&
            tb.currencies.every(c => c.balanced && c.equationBalanced),
          reconciledMultiCurrency: recClean.overallStatus === 'PASSED' &&
            recClean.accounts.find(a => a.accountId === 'acc_usd')?.journalDerivedBalance === 884.25 &&
            recClean.accounts.find(a => a.accountId === 'acc_inr')?.journalDerivedBalance === 60800.25 &&
            recClean.accounts.find(a => a.accountId === 'acc_jpy')?.journalDerivedBalance === 12050,
          stage3Activated: stage3On.success === true && store.getState().accountingConfig.derivedBalancesEnabled === true && derivedNetWorth === 884.25
        };
      });

      // Reload accounts.html to verify corrupted balance triggers warning & Stage 3 block cleanly on persisted DB!
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

      const discrepancyAudit = await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');

        // Revert Stage 3 first, then run reconciliation against corrupted USD balance (stored 9999 vs derived 884.25)
        await store.deactivateDerivedBalancesAsync();
        const recFail = store.runReconciliation();
        const blockedStage3 = await store.activateDerivedBalancesAsync();
        const usdRecRow = recFail.accounts.find(a => a.accountId === 'acc_usd');
        const idbUsdAcc = await idbEngine.get('accounts', 'acc_usd');

        // Verify UI warning banner is visible & reconciliation badge shows discrepancy
        const warnVisible = document.getElementById('accounting-integrity-warning')?.style.display !== 'none';
        const statusBadgeText = document.getElementById('reconciliation-status-badge')?.textContent;

        // Test UI tabs switch (COA & Journal tabs)
        document.querySelector('[data-action="switch-accounting-tab"][data-tab="coa"]')?.click();
        const coaDomHtml = document.getElementById('accounting-ledger-panel')?.textContent || '';
        document.querySelector('[data-action="switch-accounting-tab"][data-tab="journal"]')?.click();
        const jeDomHtml = document.getElementById('accounting-ledger-panel')?.textContent || '';

        return {
          discrepancyDetected: recFail.overallStatus === 'DISCREPANCY_DETECTED' && recFail.safeToActivateStage3 === false,
          exactDiscrepancyReported: usdRecRow?.existingBalance === 9999 && usdRecRow?.journalDerivedBalance === 884.25 && usdRecRow?.difference === 9114.75 && Boolean(usdRecRow?.recommendedResolution),
          neverModifiedBalance: idbUsdAcc?.balance === 9999,
          stage3BlockedWhenDirty: blockedStage3.success === false && store.getState().accountingConfig.derivedBalancesEnabled === false,
          uiRenderedCleanly: warnVisible && statusBadgeText === 'DISCREPANCY_DETECTED' && coaDomHtml.includes('USD Checking') && jeDomHtml.includes('REMITTANCE') === false && jeDomHtml.includes('USD->INR Remittance')
        };
      });

      return { ...mcAndStage, ...discrepancyAudit };
    });

    assert(part3.badFxRejected && part3.okFxCommitted, '13. Cross-currency transfers without FX conversion rejected; explicit FX conversion posts balanced dual-currency legs');
    assert(part3.tbAllBalanced && part3.reconciledMultiCurrency, '14. Multi-currency trial balance & reconciliation isolate USD, INR, and 0-decimal JPY accurately');
    assert(part3.stage3Activated, '15. Stage 3 journal-derived balances activate cleanly only after passing reconciliation');
    assert(part3.discrepancyDetected && part3.exactDiscrepancyReported && part3.neverModifiedBalance, '16. Reconciliation detects post-v3 DB discrepancy accurately with explanation/resolution and never alters user balance');
    assert(part3.stage3BlockedWhenDirty && part3.uiRenderedCleanly, '17. Stage 3 activation strictly blocked on discrepancy; Accounts UI surfaces warning banner, COA & Journal tabs');

    // =========================================================================
    // PART 4: LEGACY v2 -> v3 MIGRATION UPGRADE & HISTORICAL BACKFILL
    // =========================================================================
    console.log('\n=== Part 4: Legacy IDB v2 -> v3 Backfill Upgrade ===');
    const part4 = await withIsolatedContext(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/dashboard.html`);

      // Simulate a legacy v2 state (accounts & transactions exist, NO journal_entries, NO accounting_backfill_v3 marker)
      await page.evaluate(async () => {
        const { idbEngine } = await import('./js/data/indexeddb.js');
        await Promise.all([
          idbEngine.clear('accounts'),
          idbEngine.clear('transactions'),
          idbEngine.clear('journal_entries'),
          idbEngine.clear('journal_postings'),
          idbEngine.clear('chart_of_accounts'),
          idbEngine.delete('meta', 'accounting_backfill_v3')
        ]);
        await idbEngine.put('accounts', { id: 'acc_v2_legacy', name: 'Legacy V2 Checking', type: 'checking', balance: 2500.00 });
        await idbEngine.put('transactions', { id: 'tx_v2_1', date: '2026-06-01', description: 'V2 Legacy Expense', category: 'General', type: 'expense', amount: 150.00, accountId: 'acc_v2_legacy' });
      });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

      return await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const rec = store.getState().reconciliationReport;
        const acc = await idbEngine.get('accounts', 'acc_v2_legacy');
        const jes = await idbEngine.getAll('journal_entries');
        const v3Meta = await idbEngine.get('meta', 'accounting_backfill_v3');
        return {
          balancePreserved: acc?.balance === 2500.00,
          markerSet: v3Meta?.value === 'COMPLETED',
          hasTxAndOpeningJe: jes.some(e => e.referenceTransactionId === 'tx_v2_1') && jes.some(e => e.entryType === 'OPENING_BALANCE'),
          reconciledOnBoot: rec?.overallStatus === 'PASSED' && rec?.accounts?.find(a => a.accountId === 'acc_v2_legacy')?.journalDerivedBalance === 2500.00
        };
      });
    });

    assert(part4.balancePreserved && part4.markerSet && part4.hasTxAndOpeningJe && part4.reconciledOnBoot,
      '18. Legacy v2 -> v3 upgrade backfills COA + historical entries + implied opening balance without modifying stored balances & passes reconciliation');

    // =========================================================================
    // PART 5 (M1 REGRESSION): PHASE B BACKUP EXPORT -> CLEAN RESTORE PRESERVATION
    // =========================================================================
    console.log('\n=== Part 5 (M1): Authoritative Backup Export & Clean Restore Preservation ===');
    const exportedSnapshot = await withIsolatedContext(browser, counters, async (page) => {
      await navigateAndReady(page, `${BASE_URL}/accounts.html`);
      return await page.evaluate(async () => {
        const { store } = await import('./js/core/state.js');
        const { BackupManager } = await import('./js/data/backup.js');

        await store.setState({ accounts: [], transactions: [], budgets: [], goals: [], recurring: [] }, true);
        await store.addAccountAsync({ id: 'acc_m1_chk', name: 'M1 Checking', type: 'checking', balance: 1000.00, currency: 'USD' });
        await store.addAccountAsync({ id: 'acc_m1_closed', name: 'M1 Temp Closed', type: 'savings', balance: 250.00, currency: 'USD' });
        await store.deleteAccountAsync('acc_m1_closed'); // Leaves inactive COA + ACCOUNT_CLOSURE entry

        await store.addTransactionAsync({ id: 'tx_m1_ed', description: 'M1 Edited Tx', type: 'expense', category: 'Utilities', amount: 80.00, accountId: 'acc_m1_chk' });
        await store.editTransactionAsync('tx_m1_ed', { amount: 95.00, description: 'M1 Edited Tx v2' }); // Creates REVERSAL + replacement (replacesEntryId)

        await store.addTransactionAsync({ id: 'tx_m1_del', description: 'M1 Deleted Tx', type: 'income', category: 'Income', amount: 120.00, accountId: 'acc_m1_chk' });
        await store.deleteTransactionAsync('tx_m1_del'); // Creates REVERSAL

        await store.editAccountAsync('acc_m1_chk', { balance: 950.00 }); // Creates ADJUSTMENT

        const backup = await BackupManager.createBackupAsync();
        return backup.snapshot;
      });
    });

    const m1RestoreRes = await withIsolatedContext(browser, counters, async (cleanPage) => {
      await navigateAndReady(cleanPage, `${BASE_URL}/accounts.html`);

      const restoreAudit = await cleanPage.evaluate(async (snap) => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const { Importer } = await import('./js/data/importer.js');

        const res = await Importer.restoreBackupObject(snap);
        const idbCoa = await idbEngine.getAll('chart_of_accounts');
        const idbJes = await idbEngine.getAll('journal_entries');
        const idbPostings = await idbEngine.getAll('journal_postings');
        const rec = store.runReconciliation();

        // Validation rejections: duplicate JE id, invalid COA, unbalanced JE
        const dupJeInvalid = Importer.validateBackupPayload({
          ...snap,
          journalEntries: [snap.journalEntries[0], snap.journalEntries[0]]
        });
        const badCoaInvalid = Importer.validateBackupPayload({
          ...snap,
          chartOfAccounts: 'not-an-array'
        });
        const unbalancedJeInvalid = Importer.validateBackupPayload({
          accounts: [{ id: 'a1', name: 'A1', balance: 10 }],
          transactions: [],
          journalEntries: [{
            id: 'je_bad_m1',
            postings: [
              { coaAccountId: 'coa_acc_a1', debitMinor: 500, creditMinor: 0, currency: 'USD' },
              { coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 400, currency: 'USD' }
            ]
          }]
        });

        const origIds = snap.journalEntries.map(e => e.id).sort();
        const restoredIds = idbJes.map(e => e.id).sort();
        const exactIdsMatch = JSON.stringify(origIds) === JSON.stringify(restoredIds);

        const origRep = snap.journalEntries.find(e => Boolean(e.replacesEntryId));
        const restoredRep = idbJes.find(e => e.id === origRep?.id);
        const closedCoa = idbCoa.find(c => c.id === 'coa_acc_acc_m1_closed');

        return {
          restoreSuccess: res && res.success === true,
          exactIdsMatch,
          noDuplicateOrSynthetic: idbJes.length === snap.journalEntries.length && !idbJes.some(e => e.id?.startsWith('je_tx_tx_m1')),
          hasReversalAndAdjustment: idbJes.some(e => e.entryType === 'REVERSAL') && idbJes.some(e => e.entryType === 'ADJUSTMENT'),
          replacesAndReversalLinksOk: Boolean(origRep) &&
            restoredRep?.replacesEntryId === origRep.replacesEntryId &&
            idbJes.some(e => e.reversalOf === origRep.replacesEntryId),
          inactiveCoaPreserved: closedCoa?.active === false,
          postingsCountMatches: idbPostings.length === snap.journalEntries.reduce((s, e) => s + (e.postings?.length || 0), 0),
          reconciledCleanly: rec.overallStatus === 'PASSED' && rec.summary.accountDiscrepancies === 0 &&
            rec.accounts.find(a => a.accountId === 'acc_m1_chk')?.journalDerivedBalance === 950,
          validationRejectsInvalid: !dupJeInvalid.valid && !badCoaInvalid.valid && !unbalancedJeInvalid.valid
        };
      }, exportedSnapshot);

      // Reload restored workspace to verify persisted IDB survives reload cleanly without backfill overwrite
      await cleanPage.reload({ waitUntil: 'domcontentloaded' });
      await cleanPage.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
      const postReload = await cleanPage.evaluate(async (expectedCount) => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const idbJes = await idbEngine.getAll('journal_entries');
        const closedCoa = await idbEngine.get('chart_of_accounts', 'coa_acc_acc_m1_closed');
        return {
          countMatches: idbJes.length === expectedCount,
          closedCoaStillInactive: closedCoa?.active === false,
          stage3StillOff: store.getState().accountingConfig?.derivedBalancesEnabled !== true &&
            store.getState().accountingConfig?.DERIVED_BALANCES_ENABLED !== true
        };
      }, exportedSnapshot.journalEntries.length);

      return { ...restoreAudit, ...postReload };
    });

    assert(m1RestoreRes.restoreSuccess && m1RestoreRes.exactIdsMatch && m1RestoreRes.noDuplicateOrSynthetic,
      '20. M1: Backup restore preserves exact original journal entry IDs with zero duplicates or synthetic replacements');
    assert(m1RestoreRes.hasReversalAndAdjustment && m1RestoreRes.replacesAndReversalLinksOk && m1RestoreRes.inactiveCoaPreserved && m1RestoreRes.postingsCountMatches,
      '21. M1: Reversals, replacesEntryId links, ADJUSTMENT entries, inactive COA records, and journal_postings survive export/restore');
    assert(m1RestoreRes.reconciledCleanly && m1RestoreRes.validationRejectsInvalid && m1RestoreRes.countMatches && m1RestoreRes.closedCoaStillInactive && m1RestoreRes.stage3StillOff,
      '22. M1: Restored ledger reconciles PASSED across reload, rejects invalid payloads, and keeps Stage 3 disabled');

    // =========================================================================
    // PART 6: BACKUP VALIDATION HARDENING, LEGACY FALLBACK & ATOMIC RESTORE
    // =========================================================================
    console.log('\n=== Part 6: Backup Validation Hardening, Legacy Fallback & Atomic Restore ===');
    const part6Res = await withIsolatedContext(browser, counters, async (p6Page) => {
      await navigateAndReady(p6Page, `${BASE_URL}/accounts.html`);
      return await p6Page.evaluate(async (snap) => {
        const { store } = await import('./js/core/state.js');
        const { idbEngine } = await import('./js/data/indexeddb.js');
        const { Importer } = await import('./js/data/importer.js');

        // Seed existing user workspace that must remain untouched on rejected/aborted restores
        await store.setState({ accounts: [], transactions: [], budgets: [], goals: [], recurring: [] }, true);
        await store.addAccountAsync({ id: 'acc_keep', name: 'Keep Checking', type: 'checking', balance: 4200, currency: 'USD' });
        await store.addTransactionAsync({ id: 'tx_keep', description: 'Keep Tx', type: 'income', category: 'Income', amount: 300, accountId: 'acc_keep' });
        const baseAcc = await idbEngine.getAll('accounts');
        const baseJes = await idbEngine.getAll('journal_entries');

        const baseCoa = [{ id: 'coa_acc_a1' }, { id: 'coa_sys_equity_opening_USD' }];
        const validPair = (id, p1, p2, extra = {}) => ({
          accounts: [{ id: 'a1', name: 'A1', balance: 10 }],
          transactions: [],
          chartOfAccounts: baseCoa,
          journalEntries: [
            {
              id: 'je_orig',
              postings: [
                { id: 'jp_o1', coaAccountId: 'coa_acc_a1', debitMinor: 100, creditMinor: 0, currency: 'USD' },
                { id: 'jp_o2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' }
              ]
            },
            { id, postings: [p1, p2], ...extra }
          ]
        });

        // 1. Missing COA reference
        const missingCoa = await Importer.restoreBackupObject(validPair('je_bad_coa',
          { id: 'jp_1', coaAccountId: 'coa_MISSING', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' }
        ));
        // 2. Orphaned reversalOf & missing reversalOf on REVERSAL
        const orphanReversal = await Importer.restoreBackupObject(validPair('je_bad_rev',
          { id: 'jp_1', coaAccountId: 'coa_acc_a1', debitMinor: 0, creditMinor: 100, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { entryType: 'REVERSAL', reversalOf: 'je_ORPHAN' }
        ));
        const missingReversalTarget = await Importer.restoreBackupObject(validPair('je_no_rev',
          { id: 'jp_1', coaAccountId: 'coa_acc_a1', debitMinor: 0, creditMinor: 100, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { entryType: 'REVERSAL' }
        ));
        // 3. Orphaned & invalid replacesEntryId
        const orphanReplace = await Importer.restoreBackupObject(validPair('je_bad_rep',
          { id: 'jp_1', coaAccountId: 'coa_acc_a1', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' },
          { replacesEntryId: 'je_NONEXISTENT' }
        ));
        const selfReplace = await Importer.restoreBackupObject(validPair('je_self_rep',
          { id: 'jp_1', coaAccountId: 'coa_acc_a1', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' },
          { replacesEntryId: 'je_self_rep' }
        ));
        // 4. Missing posting ID & duplicate posting IDs (same entry and across entries)
        const missingPostingId = await Importer.restoreBackupObject(validPair('je_no_pid',
          { coaAccountId: 'coa_acc_a1', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' }
        ));
        const dupPostingIdCross = await Importer.restoreBackupObject(validPair('je_dup_pid',
          { id: 'jp_o1', coaAccountId: 'coa_acc_a1', debitMinor: 100, creditMinor: 0, currency: 'USD' },
          { id: 'jp_2', coaAccountId: 'coa_sys_equity_opening_USD', debitMinor: 0, creditMinor: 100, currency: 'USD' }
        ));

        const postRejectAcc = await idbEngine.getAll('accounts');
        const postRejectJes = await idbEngine.getAll('journal_entries');
        const existingUntouchedAfterReject =
          postRejectAcc.length === baseAcc.length &&
          postRejectAcc[0]?.id === 'acc_keep' &&
          postRejectAcc[0]?.balance === 4500 &&
          postRejectJes.length === baseJes.length;

        // 5. Real IDB tx.abort() during restoreBackupObject leaves existing data untouched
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
        const abortedRestore = await Importer.restoreBackupObject(snap);
        IDBDatabase.prototype.transaction = origTx;
        const afterAbortAcc = await idbEngine.getAll('accounts');
        const afterAbortJes = await idbEngine.getAll('journal_entries');
        const abortUntouched = abortedRestore.success === false &&
          store.getState().accounts[0]?.id === 'acc_keep' &&
          afterAbortAcc[0]?.id === 'acc_keep' &&
          afterAbortJes.length === baseJes.length;

        // 6. Valid restore + repeated restore idempotency
        const ok1 = await Importer.restoreBackupObject(snap);
        const ok2 = await Importer.restoreBackupObject(snap);
        const jesAfterRepeat = await idbEngine.getAll('journal_entries');
        const postingsAfterRepeat = await idbEngine.getAll('journal_postings');
        const repeatIdempotent = ok1.success && ok2.success &&
          jesAfterRepeat.length === snap.journalEntries.length &&
          postingsAfterRepeat.length === snap.journalEntries.reduce((s, e) => s + (e.postings?.length || 0), 0);

        // 7. Legacy Phase A backup (no chartOfAccounts/journalEntries) restores & backfills cleanly
        const legacyRes = await Importer.restoreBackupObject({
          accounts: [{ id: 'acc_legacy_p6', name: 'Legacy P6', type: 'checking', balance: 700 }],
          transactions: [{ id: 'tx_legacy_p6', description: 'Legacy P6 Tx', type: 'expense', amount: 50, accountId: 'acc_legacy_p6' }],
          budgets: [], goals: [], recurring: []
        });
        const legacyJes = await idbEngine.getAll('journal_entries');
        const legacyOk = legacyRes.success === true &&
          legacyJes.some(e => e.referenceTransactionId === 'tx_legacy_p6') &&
          store.getState().accountingConfig?.DERIVED_BALANCES_ENABLED !== true &&
          store.getState().accountingConfig?.derivedBalancesEnabled !== true;

        return {
          allInvalidRejected: !missingCoa.success && !orphanReversal.success && !missingReversalTarget.success &&
            !orphanReplace.success && !selfReplace.success && !missingPostingId.success && !dupPostingIdCross.success,
          existingUntouchedAfterReject,
          abortUntouched,
          repeatIdempotent,
          legacyOk
        };
      }, exportedSnapshot);
    });

    assert(part6Res.allInvalidRejected && part6Res.existingUntouchedAfterReject,
      '23. Validation rejects missing COA refs, orphaned/missing reversalOf/replacesEntryId, and missing/duplicate posting IDs without mutating existing data');
    assert(part6Res.abortUntouched && part6Res.repeatIdempotent && part6Res.legacyOk,
      '24. Atomic IDB abort preserves existing data, repeated restore is idempotent, legacy backup restores cleanly, and Stage 3 stays disabled');

    assert(counters.pageErrors === 0, `25. Zero uncaught browser page errors during Phase B accounting suite (observed=${counters.pageErrors})`);

    console.log(`\n======================================================`);
    console.log(`[Phase B Accounting Suite Summary] ${passed} Passed, ${failed} Failed.`);
    console.log(`======================================================\n`);

    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('[Phase B Accounting Suite] Exception:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
