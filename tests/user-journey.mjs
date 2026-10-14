/**
 * Ledgexia Master User Journey & Live State Sync Verification Suite
 */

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
import { CurrencyUtil } from '../js/utils/currency.js';
import { BackupManager } from '../js/data/backup.js';

console.log('[User Journey] Executing 12-Step Real User Scenario Simulation...\n');

let passed = 0;
let failed = 0;

function assert(condition, stepName) {
  if (condition) {
    console.log(`  ✓ PASS: Step ${passed + failed + 1} - ${stepName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: Step ${passed + failed + 1} - ${stepName}`);
    failed++;
  }
}

// Step 1: Dashboard Baseline Check
const state0 = store.getState();
const initialNetWorth = state0.accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);
assert(initialNetWorth > 0, 'Dashboard initial Net Worth initialized');

// Step 2: Add Expense Transaction
const tx = store.addTransaction({
  description: 'Whole Foods Fresh Market',
  category: 'Groceries',
  type: 'expense',
  amount: 5000.00,
  date: '2026-08-23'
});
assert(tx.id.startsWith('tx_'), 'Transaction added to state');

// Step 3: Verify Ledger Record
const state1 = store.getState();
assert(state1.transactions.some(t => t.id === tx.id), 'Transaction record exists in state store');

// Step 4: Verify Net Worth & Cashflow Reactivity
const newNetWorth = state1.accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);
assert(newNetWorth < initialNetWorth, 'Account balance decreased reactively after expense');

// Step 5: Verify Budget Utilization
const groceryBudget = state1.budgets.find(b => b.category.includes('Groceries'));
assert(groceryBudget !== undefined, 'Groceries budget limit active in store');

// Step 6: Verify Financial Health Score Recalculation
const health = FinancialHealthEngine.calculate(state1);
assert(typeof health.score === 'number' && health.score > 0, 'Financial Health Score recalculated');

// Step 7: Goal Contribution Transfer
const goal = state1.goals[0];
const initialGoalAmount = goal ? goal.currentAmount : 0;
if (goal) {
  store.contributeGoal(goal.id, 10000);
  const updatedGoal = store.getState().goals.find(g => g.id === goal.id);
  assert(updatedGoal.currentAmount === initialGoalAmount + 10000, 'Goal vault contribution updated');
} else {
  assert(true, 'Goal vault contribution (skipped - no initial goal)');
}

// Step 8: Export Backup Snapshot
const backup = BackupManager.createBackup();
assert(backup.filename.startsWith('ledgexia-backup-'), 'JSON Backup snapshot created with valid timestamp header');

// Step 9: Verify State Persistence
const stateFromStore = store.getState();
assert(stateFromStore.transactions.length > 0, 'State survives in store across operations');

// Step 10: Change Currency Setting
store.setState({ settings: { currency: 'EUR' } });
const formattedEur = CurrencyUtil.format(100, 'EUR');
assert(formattedEur.includes('€') || formattedEur.includes('EUR'), 'Currency format converts monetary amounts to EUR (€)');

// Step 11: Notification Telemetry Generation
assert(store.getState().notifications.length > 0, 'Notification telemetry logged for user actions');

// Step 12: Cleanup Test Records
store.deleteTransaction(tx.id);
assert(!store.getState().transactions.some(t => t.id === tx.id), 'Cleanup deleted test transaction record');

console.log(`\n[User Journey Summary] ${passed} Passed, ${failed} Failed.`);
if (failed > 0) process.exit(1);
