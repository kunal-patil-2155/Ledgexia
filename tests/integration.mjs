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

// 6. CSV Exporter Test
const csv = Exporter.toCSV(store.getState().transactions);
assert(typeof csv === 'string' && csv.includes('ID,Date,Description,Category,Amount,Type'), 'Exporter.toCSV formats valid header rows');

// 7. Cleanup Test Records
store.deleteTransaction(newTx.id);
store.deleteBudget(bgt.id);
store.deleteGoal(goal.id);
assert(store.getState().transactions.length === txCountBefore, 'deleteTransaction cleans up test record');

console.log(`\n[Test Suite Summary] ${passed} Passed, ${failed} Failed.`);
if (failed > 0) process.exit(1);
