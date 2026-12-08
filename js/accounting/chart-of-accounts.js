/**
 * Ledgexia Double-Entry Chart of Accounts (COA) Manager
 * Supports the canonical 5 account classes (asset, liability, equity, revenue, expense),
 * normal balances, per-currency isolation, active/inactive status, and 1:1 mapping
 * with existing Ledgexia user accounts.
 */

import { normalizeCurrency } from './minor-units.js';

export const ACCOUNT_CLASSES = Object.freeze({
  ASSET: 'asset',
  LIABILITY: 'liability',
  EQUITY: 'equity',
  REVENUE: 'revenue',
  EXPENSE: 'expense'
});

export const NORMAL_BALANCE = Object.freeze({
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit'
});

const SUBTYPE_CODE_MAP = {
  checking: '1010',
  savings: '1020',
  cash: '1030',
  investment: '1040',
  goal_reserve: '1090',
  credit: '2010',
  loan: '2020',
  mortgage: '2030'
};

export function isLiabilityType(acc) {
  if (!acc) return false;
  return acc.type === 'credit' || acc.type === 'loan' || acc.type === 'mortgage' || acc.isAsset === false || acc.type === 'liability';
}

export function slugifyCategory(name = 'general') {
  const slug = String(name || 'general')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'general';
}

export function getNormalBalanceForClass(accountClass) {
  const norm = NORMAL_BALANCE[accountClass];
  if (!norm) throw new Error(`Invalid COA account class: "${accountClass}"`);
  return norm;
}

/**
 * Deterministic COA Account ID for a Ledgexia user account.
 */
export function coaIdForLedgerAccount(accountId) {
  return `coa_acc_${accountId}`;
}

/**
 * Deterministic COA Account ID for system nominal/equity accounts isolated by currency.
 */
export function coaSystemId(accountClass, key, currency = 'USD') {
  const cur = normalizeCurrency(currency);
  return `coa_sys_${accountClass}_${slugifyCategory(key)}_${cur}`;
}

/**
 * Build a Chart of Accounts entity linked to a Ledgexia user account.
 */
export function buildCoaAccountForLedgerAccount(acc, fallbackCurrency = 'USD') {
  if (!acc || !acc.id) {
    throw new Error('Cannot map invalid account without id to Chart of Accounts');
  }
  const currency = normalizeCurrency(acc.currency || fallbackCurrency || 'USD');
  const isLiab = isLiabilityType(acc);
  const accountClass = isLiab ? ACCOUNT_CLASSES.LIABILITY : ACCOUNT_CLASSES.ASSET;
  const subtype = acc.type || (isLiab ? 'credit' : 'checking');

  return {
    id: coaIdForLedgerAccount(acc.id),
    code: SUBTYPE_CODE_MAP[subtype] || (isLiab ? '2090' : '1099'),
    name: acc.name || acc.id,
    type: accountClass,
    subtype,
    currency,
    active: acc.active !== false,
    normalBalance: getNormalBalanceForClass(accountClass),
    linkedAccountId: acc.id,
    isSystem: false,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Resolve (or build) a nominal/equity COA account record isolated by currency.
 */
export function buildNominalCoaAccount(accountClass, subtype, name, currency = 'USD', codeOverride = null) {
  const cur = normalizeCurrency(currency);
  if (!NORMAL_BALANCE[accountClass]) {
    throw new Error(`Unsupported nominal COA class: "${accountClass}"`);
  }

  let defaultCode = '5090';
  if (accountClass === ACCOUNT_CLASSES.ASSET) defaultCode = '1090';
  else if (accountClass === ACCOUNT_CLASSES.LIABILITY) defaultCode = '2090';
  else if (accountClass === ACCOUNT_CLASSES.EQUITY) defaultCode = '3010';
  else if (accountClass === ACCOUNT_CLASSES.REVENUE) defaultCode = '4010';
  else if (accountClass === ACCOUNT_CLASSES.EXPENSE) defaultCode = '5010';

  const key = subtype === 'opening_balance' ? 'opening'
    : subtype === 'balance_adjustment' ? 'adjustment'
    : subtype === 'liability_clearing' ? 'payment_clearing'
    : subtype === 'fx_clearing' ? 'fx_clearing'
    : subtype === 'goal_reserve' ? 'goal_reserve'
    : slugifyCategory(subtype);

  return {
    id: coaSystemId(accountClass, key, cur),
    code: codeOverride || defaultCode,
    name: `${name} (${cur})`,
    type: accountClass,
    subtype,
    currency: cur,
    active: true,
    normalBalance: getNormalBalanceForClass(accountClass),
    linkedAccountId: null,
    isSystem: true
  };
}

/**
 * Create baseline nominal COA accounts for a currency.
 */
export function buildDefaultNominalAccounts(currency = 'USD') {
  const cur = normalizeCurrency(currency);
  return [
    buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'opening_balance', 'Opening Balance Equity', cur, '3010'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'balance_adjustment', 'Account Balance Adjustments', cur, '3020'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'liability_clearing', 'Liability Settlement Clearing', cur, '3030'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'fx_clearing', 'Multi-Currency FX Clearing', cur, '3040'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.ASSET, 'goal_reserve', 'Savings Goal Reserves', cur, '1090'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.REVENUE, 'income', 'Primary Income & Salary', cur, '4010'),
    buildNominalCoaAccount(ACCOUNT_CLASSES.EXPENSE, 'general', 'General Expenses', cur, '5090')
  ];
}

/**
 * Ensure all existing Ledgexia accounts + core nominal accounts exist in a synchronized COA array,
 * marking removed accounts inactive rather than destroying historical referential integrity.
 */
export function syncChartOfAccounts(accounts = [], existingCoa = [], fallbackCurrency = 'USD') {
  const map = new Map();
  for (const coa of (existingCoa || [])) {
    if (coa && coa.id) map.set(coa.id, { ...coa });
  }

  const currenciesSeen = new Set([normalizeCurrency(fallbackCurrency)]);
  const activeLedgerIds = new Set();

  for (const acc of (accounts || [])) {
    if (!acc || !acc.id) continue;
    activeLedgerIds.add(acc.id);
    const mapped = buildCoaAccountForLedgerAccount(acc, fallbackCurrency);
    currenciesSeen.add(mapped.currency);
    map.set(mapped.id, mapped);
  }

  // Mark unlinked former real-account COA entries inactive instead of deleting them
  for (const [id, entry] of map.entries()) {
    if (entry.linkedAccountId && !activeLedgerIds.has(entry.linkedAccountId) && entry.active !== false) {
      map.set(id, { ...entry, active: false, updatedAt: new Date().toISOString() });
    }
  }

  for (const cur of currenciesSeen) {
    for (const nom of buildDefaultNominalAccounts(cur)) {
      if (!map.has(nom.id)) {
        map.set(nom.id, nom);
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Ensure a list of COA accounts contains any needed account record (used on-demand during postings).
 */
export function upsertCoaAccounts(existingCoa = [], additions = []) {
  const map = new Map();
  for (const item of (existingCoa || [])) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of (additions || [])) {
    if (item && item.id) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
