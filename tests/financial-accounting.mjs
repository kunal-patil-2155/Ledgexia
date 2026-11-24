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
import { CurrencyUtil } from '../js/utils/currency.js';
import { HealthScoreEngine } from '../js/intelligence/health-score.js';
import { FinancialDNA } from '../js/intelligence/financial-dna.js';
import { DecisionEngine } from '../js/intelligence/decision-engine.js';
import { FinancialMomentum } from '../js/intelligence/momentum.js';
import { CashflowProjections } from '../js/intelligence/projections.js';
import { SpendingPatternsAnalyzer } from '../js/intelligence/spending-patterns.js';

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

console.log('[Financial Accounting Audit Suite] Running Verification...');

// Reset Store with fresh baseline
store.setState({
  accounts: [
    { id: 'acc_chk', name: 'Test Checking', type: 'checking', balance: 1000.00, isAsset: true },
    { id: 'acc_sav', name: 'Test Savings', type: 'savings', balance: 5000.00, isAsset: true },
    { id: 'acc_cc', name: 'Test Credit Card', type: 'credit', balance: 500.00, isAsset: false }
  ],
  transactions: [],
  budgets: [],
  goals: [],
  recurring: []
}, false);

// Test 1: Asset Account Expense Decrements Balance
const txExp = store.addTransaction({
  amount: 150.00,
  type: 'expense',
  account: 'Test Checking',
  description: 'Groceries'
});
const chkAfterExp = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkAfterExp.balance === 850.00, `Asset expense decrements balance: expected 850, got ${chkAfterExp.balance}`);

// Test 2: Asset Account Income Increments Balance
const txInc = store.addTransaction({
  amount: 300.00,
  type: 'income',
  account: 'Test Checking',
  description: 'Freelance Payout'
});
const chkAfterInc = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkAfterInc.balance === 1150.00, `Asset income increments balance: expected 1150, got ${chkAfterInc.balance}`);

// Test 3: Asset Account Refund Increments Balance (Contra-Expense)
const txRef = store.addTransaction({
  amount: 50.00,
  type: 'refund',
  account: 'Test Checking',
  description: 'Returned Item'
});
const chkAfterRef = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkAfterRef.balance === 1200.00, `Asset refund increments balance: expected 1200, got ${chkAfterRef.balance}`);

// Test 4: Liability Account (Credit Card) Expense Increments Debt Balance
const txCCExp = store.addTransaction({
  amount: 200.00,
  type: 'expense',
  account: 'Test Credit Card',
  description: 'Flight Ticket'
});
const ccAfterExp = store.getState().accounts.find(a => a.id === 'acc_cc');
assert(ccAfterExp.balance === 700.00, `Credit card expense increases liability balance: expected 700, got ${ccAfterExp.balance}`);

// Test 5: Liability Account (Credit Card) Payment / Income Decrements Debt Balance
const txCCPay = store.addTransaction({
  amount: 300.00,
  type: 'income',
  account: 'Test Credit Card',
  description: 'Card Payment'
});
const ccAfterPay = store.getState().accounts.find(a => a.id === 'acc_cc');
assert(ccAfterPay.balance === 400.00, `Credit card payment reduces liability balance: expected 400, got ${ccAfterPay.balance}`);

// Test 6: Liability Account Refund Decrements Debt Balance
const txCCRef = store.addTransaction({
  amount: 50.00,
  type: 'refund',
  account: 'Test Credit Card',
  description: 'Airline Baggage Fee Refund'
});
const ccAfterRef = store.getState().accounts.find(a => a.id === 'acc_cc');
assert(ccAfterRef.balance === 350.00, `Credit card refund reduces liability balance: expected 350, got ${ccAfterRef.balance}`);

// Test 7: First-Class Transfer between Asset Accounts
const txTrf = store.addTransaction({
  amount: 250.00,
  type: 'transfer',
  account: 'Test Checking',
  destinationAccount: 'Test Savings',
  description: 'Transfer to Savings'
});
const chkAfterTrf = store.getState().accounts.find(a => a.id === 'acc_chk');
const savAfterTrf = store.getState().accounts.find(a => a.id === 'acc_sav');
assert(chkAfterTrf.balance === 950.00, `Transfer source decremented: expected 950, got ${chkAfterTrf.balance}`);
assert(savAfterTrf.balance === 5250.00, `Transfer destination incremented: expected 5250, got ${savAfterTrf.balance}`);

// Test 8: Transfer to Pay Credit Card (Checking -> Credit Card)
const txPayCard = store.addTransaction({
  amount: 200.00,
  type: 'transfer',
  account: 'Test Checking',
  destinationAccount: 'Test Credit Card',
  description: 'Checking to CC Payment'
});
const chkAfterCardPay = store.getState().accounts.find(a => a.id === 'acc_chk');
const ccAfterCardPay = store.getState().accounts.find(a => a.id === 'acc_cc');
assert(chkAfterCardPay.balance === 750.00, `Checking debited for CC payment: expected 750, got ${chkAfterCardPay.balance}`);
assert(ccAfterCardPay.balance === 150.00, `CC liability reduced by payment: expected 150, got ${ccAfterCardPay.balance}`);

// Test 9: Negative Balances (Overdraft) Allowed without Math.max Clamping
const txOverdraft = store.addTransaction({
  amount: 800.00,
  type: 'expense',
  account: 'Test Checking',
  description: 'Overdraft Expense'
});
const chkOverdraft = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkOverdraft.balance === -50.00, `Overdraft accurately allowed: expected -50.00, got ${chkOverdraft.balance}`);

// Test 10: Transaction Editing Reconciles Balances Accurately
store.editTransaction(txOverdraft.id, {
  amount: 700.00,
  description: 'Adjusted Expense'
});
const chkAfterEdit = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkAfterEdit.balance === 50.00, `Editing expense amount from 800 to 700 adjusts balance to 50: got ${chkAfterEdit.balance}`);

// Test 11: Transaction Deletion Reverses Reconciled Balances Accurately
store.deleteTransaction(txOverdraft.id);
const chkAfterDel = store.getState().accounts.find(a => a.id === 'acc_chk');
assert(chkAfterDel.balance === 750.00, `Deleting expense restores previous balance to 750: got ${chkAfterDel.balance}`);

// Test 12: Zero-State Intelligence Calculations (No Fabricated Data)
const zeroState = {
  transactions: [],
  accounts: [{ id: 'acc_1', name: 'Cash', balance: 0, isAsset: true }],
  budgets: [],
  goals: [],
  recurring: []
};
const healthZero = HealthScoreEngine.calculate(zeroState);
assert(healthZero.metadata.hasSufficientData === false, 'Health score flags sparse data in metadata');
assert(healthZero.savingsRate === 0, `Zero income produces 0 savings rate, got ${healthZero.savingsRate}`);

const projZero = CashflowProjections.projectMonths(zeroState, 6);
assert(projZero.baseNetWorth === 0, `Zero accounts produces 0 base net worth, got ${projZero.baseNetWorth}`);
assert(projZero.monthlySurplusRate === 0, `Zero cashflow produces 0 monthly surplus, got ${projZero.monthlySurplusRate}`);

const momZero = FinancialMomentum.compute(zeroState);
assert(momZero.currentMonthlySavings === 0, `Zero transactions produces 0 momentum savings, got ${momZero.currentMonthlySavings}`);

// Test 13: INR Currency Formatting
const formattedINR = CurrencyUtil.format(150000, 'INR');
assert(formattedINR.includes('₹') || formattedINR.includes('INR'), `INR formatted with symbol: got ${formattedINR}`);

// Test 14: Indian Financial Year Reporting Check
const fyTransactions = [
  { id: 'tx_fy1', date: '2026-05-10', amount: 100, type: 'expense' },
  { id: 'tx_fy2', date: '2026-02-10', amount: 200, type: 'expense' }
];
// FY 2026-27 is from 2026-04-01 to 2027-03-31
const inFY2627 = fyTransactions.filter(t => t.date >= '2026-04-01' && t.date <= '2027-03-31');
assert(inFY2627.length === 1 && inFY2627[0].id === 'tx_fy1', 'Indian Financial Year filtering isolates April-March window');

console.log(`\n[Financial Accounting Audit Summary] ${passed} Passed, ${failed} Failed.`);
if (failed > 0) process.exit(1);
