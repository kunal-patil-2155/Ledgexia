/**
 * Ledgexia Master Automated Integration & State Engine Test Suite
 */

// Mock localStorage for Node environment if missing
if (typeof global.localStorage === 'undefined') {
  const memoryStore = {};
  global.localStorage = {
    getItem: (key) => memoryStore[key] || null,
    setItem: (key, value) => { memoryStore[key] = String(value); },
    removeItem: (key) => { delete memoryStore[key]; },
    clear: () => { Object.keys(memoryStore).forEach(k => delete memoryStore[k]); }
  };
}

import { store } from '../js/core/state.js';
import { FinancialHealthEngine } from '../js/features/health.js';
import { Exporter } from '../js/data/exporter.js';

console.log('[Test Suite] Running Ledgexia Productization Integration Tests...');

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    failed++;
  }
}

// 1. Initial State Test
const initialState = store.getState();
assert(Array.isArray(initialState.accounts), 'State initializes accounts array');
assert(initialState.user.name === 'Alex Mercer', 'User profile state loaded');

// 2. Add Transaction Test
const txCountBefore = store.getState().transactions.length;
const newTx = store.addTransaction({
  description: 'Integration Test Deposit',
  type: 'income',
  amount: 1500,
  category: 'Income'
});
const txCountAfter = store.getState().transactions.length;
assert(txCountAfter === txCountBefore + 1, 'addTransaction increments transaction ledger length');
assert(newTx.id.startsWith('tx_'), 'Generated transaction possesses valid ID prefix');

// 3. Financial Health Score Calculation
const health = FinancialHealthEngine.calculate(store.getState());
assert(typeof health.score === 'number' && health.score >= 0 && health.score <= 100, 'Financial Health Score is deterministic between 0 and 100');
assert(typeof health.rating === 'string', 'Financial Health rating is a category string');

// 4. Budget Creation & Update Test
const bgt = store.addBudget({ category: 'Software & Hardware', limit: 600 });
assert(bgt.id.startsWith('bgt_'), 'addBudget generates valid budget ID');
assert(store.getState().budgets.some(b => b.id === bgt.id), 'New budget exists in store state');

// 5. Savings Goal Contribution Test
const goal = store.addGoal({ title: 'Test Vault', targetAmount: 2000, currentAmount: 500 });
store.contributeGoal(goal.id, 500);
const updatedGoal = store.getState().goals.find(g => g.id === goal.id);
assert(updatedGoal.currentAmount === 1000, 'contributeGoal increments vault balance correctly');

// 6. CSV Exporter Test & Injection Prevention
const evilTx = [{ id: 'tx_evil', date: '2026-08-12', description: '=cmd|\' /C calc\'!A0', category: '@Malicious', amount: 100, type: 'expense' }];
const csv = Exporter.toCSV(evilTx);
assert(typeof csv === 'string' && csv.includes('ID,Date,Description,Category,Amount,Type'), 'Exporter.toCSV formats valid header rows');
assert(csv.includes("'=cmd|") && csv.includes("'@Malicious"), 'Exporter.toCSV neutralizes CSV formula injection with prepended quote');

// 7. Balance Reconciliation Test on Delete Transaction
const primaryAccBefore = store.getState().accounts.find(a => a.name === 'Primary Checking' || a.id === 'acc_1');
const initBal = primaryAccBefore.balance;
const tempExpense = store.addTransaction({
  description: 'Balance Sync Test Expense',
  type: 'expense',
  amount: 250,
  account: primaryAccBefore.name
});
const balAfterExpense = store.getState().accounts.find(a => a.id === primaryAccBefore.id).balance;
assert(balAfterExpense === initBal - 250, 'addTransaction reduces account balance for expense');
store.deleteTransaction(tempExpense.id);
const balAfterDelete = store.getState().accounts.find(a => a.id === primaryAccBefore.id).balance;
assert(balAfterDelete === initBal, 'deleteTransaction restores account balance upon transaction deletion');

// 8. Accounts CRUD Test
const newAcc = store.addAccount({ name: 'Venture Capital Fund', type: 'investment', balance: 50000 });
assert(newAcc.id.startsWith('acc_'), 'addAccount creates valid account ID');
assert(store.getState().accounts.some(a => a.id === newAcc.id), 'New account is persisted in store');
store.editAccount(newAcc.id, { balance: 65000 });
assert(store.getState().accounts.find(a => a.id === newAcc.id).balance === 65000, 'editAccount updates balance correctly');
store.deleteAccount(newAcc.id);
assert(!store.getState().accounts.some(a => a.id === newAcc.id), 'deleteAccount removes account correctly');

// 9. Recurring CRUD Test
const newRec = store.addRecurring({ name: 'Figma Professional', amount: 15, frequency: 'monthly', category: 'Software' });
assert(newRec.id.startsWith('rec_'), 'addRecurring creates valid recurring ID');
assert(store.getState().recurring.some(r => r.id === newRec.id), 'New recurring item stored in state');
store.toggleRecurringStatus(newRec.id);
assert(store.getState().recurring.find(r => r.id === newRec.id).status === 'paused', 'toggleRecurringStatus pauses subscription');
store.deleteRecurring(newRec.id);
assert(!store.getState().recurring.some(r => r.id === newRec.id), 'deleteRecurring cleans up schedule');

// 10. Cleanup Test Records
store.deleteTransaction(newTx.id);
store.deleteBudget(bgt.id);
store.deleteGoal(goal.id);
assert(store.getState().transactions.length === txCountBefore, 'deleteTransaction cleans up test record');

console.log(`\n[Test Suite Summary] ${passed} Passed, ${failed} Failed.`);
if (failed > 0) process.exit(1);
