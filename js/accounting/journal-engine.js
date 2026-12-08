/**
 * Ledgexia Double-Entry Journal & Reversal Engine
 * Pure integer minor-unit general ledger enforcing:
 * - >= 2 postings per entry
 * - Sum(debits) === Sum(credits) per currency in exact safe integer minor units
 * - Immutable posted entries with counter-entry reversals & duplicate-reversal guard
 * - Strict multi-currency isolation
 */

import { normalizeCurrency, toMinorUnits, fromMinorUnits, formatMinorDecimal } from './minor-units.js';
import {
  ACCOUNT_CLASSES,
  buildCoaAccountForLedgerAccount,
  buildNominalCoaAccount,
  coaIdForLedgerAccount,
  coaSystemId,
  getNormalBalanceForClass,
  isLiabilityType,
  slugifyCategory,
  syncChartOfAccounts
} from './chart-of-accounts.js';

function genId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

export function resolveTransactionAccount(accounts = [], tx = {}, isDestination = false) {
  if (!Array.isArray(accounts)) return null;
  const targetId = isDestination ? tx.destinationAccountId : tx.accountId;
  const targetName = isDestination ? tx.destinationAccount : tx.account;

  if (targetId) {
    const byId = accounts.find(a => a && a.id === targetId);
    if (byId) return byId;
  }
  if (targetName) {
    const byName = accounts.find(a => a && (a.name === targetName || a.id === targetName));
    if (byName) return byName;
  }
  return null;
}

/**
 * Determine if a journal entry already has a counter-entry reversal recorded.
 */
export function isJournalEntryReversed(entryId, journalEntries = []) {
  if (!entryId || !Array.isArray(journalEntries)) return false;
  return journalEntries.some(e => e && e.reversalOf === entryId);
}

/**
 * Find the currently active (unreversed) non-reversal journal entry for a source transaction.
 */
export function findActiveEntryForTransaction(transactionId, journalEntries = []) {
  if (!transactionId || !Array.isArray(journalEntries)) return null;
  for (let i = journalEntries.length - 1; i >= 0; i--) {
    const entry = journalEntries[i];
    if (
      entry &&
      entry.referenceTransactionId === transactionId &&
      entry.entryType !== 'REVERSAL' &&
      !isJournalEntryReversed(entry.id, journalEntries)
    ) {
      return entry;
    }
  }
  return null;
}

/**
 * Derive immutable UI status for display ('POSTED' | 'REVERSED') without mutating the entry.
 */
export function getEffectiveJournalStatus(entry, journalEntries = []) {
  if (!entry) return 'POSTED';
  return isJournalEntryReversed(entry.id, journalEntries) ? 'REVERSED' : (entry.status || 'POSTED');
}

/**
 * Validate double-entry accounting invariants and construct an immutable JournalEntry
 * plus normalized JournalPosting records.
 */
export function validateAndCreateJournalEntry(params, existingEntries = [], coaAccounts = []) {
  const {
    id = genId('je'),
    date = new Date().toISOString().split('T')[0],
    createdAt = new Date().toISOString(),
    description = '',
    referenceTransactionId = null,
    reversalOf = null,
    replacesEntryId = null,
    reversalReason = null,
    entryType = 'TRANSACTION',
    currency = 'USD',
    allowMultiCurrency = false,
    allowInactiveAccounts = false,
    idempotencyKey = null,
    auditMetadata = {},
    postings = []
  } = params || {};

  if (!id || typeof id !== 'string') {
    throw new Error('Journal entry requires a valid string id');
  }
  if (!description || typeof description !== 'string' || !description.trim()) {
    throw new Error('Journal entry requires a non-empty description');
  }
  if (!Array.isArray(postings) || postings.length < 2) {
    throw new Error(`Journal entry "${id}" rejected: must contain at least 2 postings (got ${Array.isArray(postings) ? postings.length : 0})`);
  }

  // Duplicate ID / idempotency guard
  if (Array.isArray(existingEntries)) {
    if (existingEntries.some(e => e && e.id === id)) {
      throw new Error(`Duplicate journal entry ID rejected: "${id}"`);
    }
    if (idempotencyKey && existingEntries.some(e => e && e.idempotencyKey === idempotencyKey)) {
      throw new Error(`Duplicate journal posting prevented for idempotencyKey "${idempotencyKey}"`);
    }
    if (reversalOf && existingEntries.some(e => e && e.reversalOf === reversalOf)) {
      throw new Error(`Duplicate reversal prevented: entry "${reversalOf}" is already reversed`);
    }
  }

  const coaMap = new Map();
  for (const coa of (coaAccounts || [])) {
    if (coa && coa.id) coaMap.set(coa.id, coa);
  }

  const entryCurrency = normalizeCurrency(currency);
  const currencyTotals = new Map();
  const normalizedPostings = [];

  let grandDebitMinor = 0;
  let grandCreditMinor = 0;

  postings.forEach((rawLine, idx) => {
    if (!rawLine || typeof rawLine !== 'object') {
      throw new Error(`Invalid posting at index ${idx}`);
    }
    const coaId = rawLine.coaAccountId;
    if (!coaId || typeof coaId !== 'string') {
      throw new Error(`Posting ${idx} missing coaAccountId`);
    }

    const coaAcc = coaMap.get(coaId);
    if (!allowInactiveAccounts && coaAcc && coaAcc.active === false) {
      throw new Error(`Posting ${idx} targets inactive COA account "${coaId}"`);
    }

    const accountClass = rawLine.accountClass || (coaAcc && coaAcc.type);
    if (!accountClass || !getNormalBalanceForClass(accountClass)) {
      throw new Error(`Posting ${idx} missing valid accountClass for "${coaId}"`);
    }

    const lineCurrency = normalizeCurrency(rawLine.currency || (coaAcc && coaAcc.currency) || entryCurrency);
    if (!allowMultiCurrency && lineCurrency !== entryCurrency) {
      throw new Error(`Multi-currency isolation violation: posting ${idx} has currency "${lineCurrency}", expected "${entryCurrency}"`);
    }
    if (coaAcc && normalizeCurrency(coaAcc.currency) !== lineCurrency) {
      throw new Error(`Account currency mismatch: COA "${coaId}" is "${coaAcc.currency}", posting uses "${lineCurrency}"`);
    }

    const debitMinor = rawLine.debitMinor !== undefined ? rawLine.debitMinor : (rawLine.debit ? toMinorUnits(rawLine.debit, lineCurrency) : 0);
    const creditMinor = rawLine.creditMinor !== undefined ? rawLine.creditMinor : (rawLine.credit ? toMinorUnits(rawLine.credit, lineCurrency) : 0);

    if (!Number.isSafeInteger(debitMinor) || debitMinor < 0) {
      throw new Error(`Posting ${idx} debitMinor must be a non-negative safe integer (got ${debitMinor})`);
    }
    if (!Number.isSafeInteger(creditMinor) || creditMinor < 0) {
      throw new Error(`Posting ${idx} creditMinor must be a non-negative safe integer (got ${creditMinor})`);
    }
    if ((debitMinor > 0 && creditMinor > 0) || (debitMinor === 0 && creditMinor === 0)) {
      throw new Error(`Posting ${idx} must have strictly positive debitMinor OR creditMinor`);
    }

    const bucket = currencyTotals.get(lineCurrency) || { debitMinor: 0, creditMinor: 0 };
    bucket.debitMinor += debitMinor;
    bucket.creditMinor += creditMinor;
    if (!Number.isSafeInteger(bucket.debitMinor) || !Number.isSafeInteger(bucket.creditMinor)) {
      throw new Error(`Integer minor unit overflow accumulating currency "${lineCurrency}"`);
    }
    currencyTotals.set(lineCurrency, bucket);

    grandDebitMinor += debitMinor;
    grandCreditMinor += creditMinor;

    normalizedPostings.push({
      id: `${id}_p${idx}`,
      journalEntryId: id,
      lineIndex: idx,
      coaAccountId: coaId,
      linkedAccountId: rawLine.linkedAccountId !== undefined ? rawLine.linkedAccountId : (coaAcc ? coaAcc.linkedAccountId : null),
      accountClass,
      currency: lineCurrency,
      side: debitMinor > 0 ? 'debit' : 'credit',
      amountMinor: debitMinor > 0 ? debitMinor : creditMinor,
      debitMinor,
      creditMinor,
      memo: rawLine.memo || ''
    });
  });

  if (!allowMultiCurrency && currencyTotals.size !== 1) {
    throw new Error('Single-currency journal entry must contain postings in exactly one currency');
  }

  for (const [cur, bucket] of currencyTotals.entries()) {
    if (bucket.debitMinor <= 0 || bucket.debitMinor !== bucket.creditMinor) {
      throw new Error(
        `Unbalanced journal entry "${id}" in ${cur}: debits (${formatMinorDecimal(bucket.debitMinor, cur)}) != credits (${formatMinorDecimal(bucket.creditMinor, cur)})`
      );
    }
  }

  const currencyList = Array.from(currencyTotals.keys());
  const isSingleCur = currencyList.length === 1;

  const entry = {
    id,
    date,
    createdAt,
    description: description.trim(),
    referenceTransactionId,
    reversalOf,
    replacesEntryId,
    reversalReason,
    entryType,
    currency: isSingleCur ? currencyList[0] : 'MULTI',
    currencies: currencyList,
    status: 'POSTED',
    totalDebitMinor: grandDebitMinor,
    totalCreditMinor: grandCreditMinor,
    idempotencyKey,
    auditMetadata: {
      immutable: true,
      minorUnitsEngine: 'integer-v1',
      ...auditMetadata
    },
    postings: normalizedPostings
  };

  return { entry, postings: normalizedPostings };
}

/**
 * Create a full reversal JournalEntry inverting debits/credits of an existing posted entry.
 */
export function createReversalEntry(originalEntry, reason = 'Transaction reversed', options = {}, existingEntries = [], coaAccounts = []) {
  if (!originalEntry || !originalEntry.id) {
    throw new Error('Cannot reverse: original journal entry not found');
  }
  if (isJournalEntryReversed(originalEntry.id, existingEntries)) {
    throw new Error(`Duplicate reversal prevented: entry "${originalEntry.id}" has already been reversed`);
  }

  const sourcePostings = Array.isArray(originalEntry.postings) ? originalEntry.postings : originalEntry.lines;
  if (!Array.isArray(sourcePostings) || sourcePostings.length < 2) {
    throw new Error(`Cannot reverse corrupted entry "${originalEntry.id}": missing postings`);
  }

  const invertedPostings = sourcePostings.map(p => ({
    coaAccountId: p.coaAccountId,
    linkedAccountId: p.linkedAccountId ?? null,
    accountClass: p.accountClass,
    currency: p.currency || originalEntry.currency,
    debitMinor: p.creditMinor,
    creditMinor: p.debitMinor,
    memo: p.memo ? `Reversal: ${p.memo}` : `Reversal of ${originalEntry.id}`
  }));

  const revId = options.id || `rev_${originalEntry.id}`;
  const isMulti = (originalEntry.currencies && originalEntry.currencies.length > 1) || originalEntry.currency === 'MULTI';

  return validateAndCreateJournalEntry(
    {
      id: revId,
      date: options.date || new Date().toISOString().split('T')[0],
      createdAt: options.createdAt || new Date().toISOString(),
      description: `Reversal of [${originalEntry.id}]: ${reason}`,
      referenceTransactionId: originalEntry.referenceTransactionId || null,
      reversalOf: originalEntry.id,
      reversalReason: reason,
      reason: reason,
      entryType: 'REVERSAL',
      currency: isMulti ? (invertedPostings[0]?.currency || 'USD') : (originalEntry.currency || 'USD'),
      allowMultiCurrency: isMulti,
      allowInactiveAccounts: true,
      idempotencyKey: `reversal:${originalEntry.id}`,
      auditMetadata: {
        source: options.source || 'reversal_protocol',
        originalDescription: originalEntry.description,
        originalCreatedAt: originalEntry.createdAt
      },
      postings: invertedPostings
    },
    existingEntries,
    coaAccounts
  );
}

/**
 * Resolve COA category account for income/expense/refund postings, returning COA record to upsert if needed.
 */
function resolveCategoryNominal(category, accountClass, currency) {
  const cur = normalizeCurrency(currency);
  const slug = slugifyCategory(category || 'general');
  const displayCat = category && String(category).trim() ? String(category).trim() : 'General';
  if (accountClass === ACCOUNT_CLASSES.REVENUE) {
    return buildNominalCoaAccount(ACCOUNT_CLASSES.REVENUE, slug, displayCat, cur, '4010');
  }
  return buildNominalCoaAccount(ACCOUNT_CLASSES.EXPENSE, slug, displayCat, cur, '5020');
}

/**
 * Synthesize balanced JournalEntry specification from a Ledgexia Transaction + Accounts state.
 */
export function createEntryForTransaction(tx, accounts = [], options = {}, existingEntries = [], coaAccounts = []) {
  const fallbackCurrency = normalizeCurrency(options.defaultCurrency || 'USD');
  const sourceAcc = resolveTransactionAccount(accounts, tx, false);
  if (!sourceAcc) {
    throw new Error(`Source account not found for transaction "${tx.id || tx.description}"`);
  }

  const srcCurrency = normalizeCurrency(sourceAcc.currency || tx.currency || fallbackCurrency);
  const amountMinor = toMinorUnits(tx.amount, srcCurrency);
  if (amountMinor <= 0) {
    throw new Error(`Transaction "${tx.id || tx.description}" rejected: amount must be greater than zero`);
  }

  const srcCoa = buildCoaAccountForLedgerAccount(sourceAcc, fallbackCurrency);
  const srcIsLiability = isLiabilityType(sourceAcc);
  const coaAdditions = [srcCoa];

  let postings = [];
  let allowMultiCurrency = false;
  let entryType = 'TRANSACTION';

  if (tx.type === 'transfer') {
    const destAcc = resolveTransactionAccount(accounts, tx, true);
    if (!destAcc) {
      throw new Error(`Destination account not found for transfer "${tx.id || tx.description}"`);
    }
    if (destAcc.id === sourceAcc.id) {
      throw new Error('Cannot post transfer where source and destination accounts are identical');
    }

    const dstCoa = buildCoaAccountForLedgerAccount(destAcc, fallbackCurrency);
    coaAdditions.push(dstCoa);
    const dstCurrency = normalizeCurrency(destAcc.currency || fallbackCurrency);

    if (srcCurrency === dstCurrency) {
      entryType = 'TRANSFER';
      // Debit dest increases Asset or reduces Liability debt; Credit src decreases Asset or increases Liability debt
      postings = [
        {
          coaAccountId: dstCoa.id,
          linkedAccountId: destAcc.id,
          accountClass: dstCoa.type,
          currency: dstCurrency,
          debitMinor: amountMinor,
          creditMinor: 0,
          memo: `Transfer in: ${tx.description || destAcc.name}`
        },
        {
          coaAccountId: srcCoa.id,
          linkedAccountId: sourceAcc.id,
          accountClass: srcCoa.type,
          currency: srcCurrency,
          debitMinor: 0,
          creditMinor: amountMinor,
          memo: `Transfer out: ${tx.description || sourceAcc.name}`
        }
      ];
    } else {
      // Multi-currency FX transfer requires explicit conversion amount/rate so each currency balances independently
      let dstMinor = null;
      if (tx.destinationAmount !== undefined && tx.destinationAmount !== null) {
        dstMinor = toMinorUnits(tx.destinationAmount, dstCurrency);
      } else if (tx.fxRate !== undefined && Number(tx.fxRate) > 0) {
        const converted = Number((Number(tx.amount) * Number(tx.fxRate)).toFixed(4));
        dstMinor = toMinorUnits(converted, dstCurrency);
      }
      if (!dstMinor || dstMinor <= 0) {
        throw new Error(`Cross-currency transfer (${srcCurrency} -> ${dstCurrency}) requires explicit destinationAmount or fxRate to preserve currency isolation`);
      }
      entryType = 'FX_TRANSFER';
      allowMultiCurrency = true;
      const fxClearSrc = buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'fx_clearing', 'Multi-Currency FX Clearing', srcCurrency, '3040');
      const fxClearDst = buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'fx_clearing', 'Multi-Currency FX Clearing', dstCurrency, '3040');
      coaAdditions.push(fxClearSrc, fxClearDst);

      postings = [
        { coaAccountId: fxClearSrc.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EQUITY, currency: srcCurrency, debitMinor: amountMinor, creditMinor: 0, memo: `FX leg (${srcCurrency})` },
        { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: srcCoa.type, currency: srcCurrency, debitMinor: 0, creditMinor: amountMinor, memo: `Transfer out (${srcCurrency})` },
        { coaAccountId: dstCoa.id, linkedAccountId: destAcc.id, accountClass: dstCoa.type, currency: dstCurrency, debitMinor: dstMinor, creditMinor: 0, memo: `Transfer in (${dstCurrency})` },
        { coaAccountId: fxClearDst.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EQUITY, currency: dstCurrency, debitMinor: 0, creditMinor: dstMinor, memo: `FX leg (${dstCurrency})` }
      ];
    }
  } else if (tx.type === 'income') {
    if (srcIsLiability) {
      entryType = 'LIABILITY_PAYMENT';
      const clearingCoa = buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, 'liability_clearing', 'Liability Settlement Clearing', srcCurrency, '3030');
      coaAdditions.push(clearingCoa);
      postings = [
        { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: ACCOUNT_CLASSES.LIABILITY, currency: srcCurrency, debitMinor: amountMinor, creditMinor: 0, memo: tx.description || 'Liability payment' },
        { coaAccountId: clearingCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EQUITY, currency: srcCurrency, debitMinor: 0, creditMinor: amountMinor, memo: tx.description || 'Liability payment clearing' }
      ];
    } else {
      entryType = 'INCOME';
      const revCoa = resolveCategoryNominal(tx.category || 'Income', ACCOUNT_CLASSES.REVENUE, srcCurrency);
      coaAdditions.push(revCoa);
      postings = [
        { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: ACCOUNT_CLASSES.ASSET, currency: srcCurrency, debitMinor: amountMinor, creditMinor: 0, memo: tx.description || 'Income deposit' },
        { coaAccountId: revCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.REVENUE, currency: srcCurrency, debitMinor: 0, creditMinor: amountMinor, memo: tx.description || 'Revenue earned' }
      ];
    }
  } else if (tx.type === 'refund') {
    entryType = 'REFUND';
    const expCoa = resolveCategoryNominal(tx.category || 'General', ACCOUNT_CLASSES.EXPENSE, srcCurrency);
    coaAdditions.push(expCoa);
    // For Asset: debit asset (+asset); for Liability: debit liability (-debt); both credit contra-expense
    postings = [
      { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: srcCoa.type, currency: srcCurrency, debitMinor: amountMinor, creditMinor: 0, memo: tx.description || 'Refund received' },
      { coaAccountId: expCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EXPENSE, currency: srcCurrency, debitMinor: 0, creditMinor: amountMinor, memo: tx.description || 'Contra-expense refund' }
    ];
  } else {
    // Expense (asset outflow or liability debt increase)
    entryType = srcIsLiability ? 'LIABILITY_EXPENSE' : 'EXPENSE';
    const expCoa = resolveCategoryNominal(tx.category || 'General', ACCOUNT_CLASSES.EXPENSE, srcCurrency);
    coaAdditions.push(expCoa);
    postings = [
      { coaAccountId: expCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EXPENSE, currency: srcCurrency, debitMinor: amountMinor, creditMinor: 0, memo: tx.description || 'Expense' },
      { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: srcCoa.type, currency: srcCurrency, debitMinor: 0, creditMinor: amountMinor, memo: tx.description || sourceAcc.name }
    ];
  }

  const combinedCoa = [...(coaAccounts || []), ...coaAdditions];
  const created = validateAndCreateJournalEntry(
    {
      id: options.id || genId('je_tx'),
      date: tx.date || new Date().toISOString().split('T')[0],
      description: options.descriptionPrefix ? `${options.descriptionPrefix}${tx.description}` : (tx.description || `${entryType} posting`),
      referenceTransactionId: tx.id || null,
      replacesEntryId: options.replacesEntryId || null,
      entryType,
      currency: srcCurrency,
      allowMultiCurrency,
      idempotencyKey: options.idempotencyKey || null,
      auditMetadata: {
        source: options.source || 'transaction_dual_write',
        txType: tx.type,
        accountId: sourceAcc.id
      },
      postings
    },
    existingEntries,
    combinedCoa
  );

  return { ...created, coaAdditions };
}

/**
 * Create an Opening Balance or Balance Adjustment JournalEntry in integer minor units.
 */
export function createEquityOffsetEntry(acc, deltaMinor, mode = 'OPENING_BALANCE', options = {}, existingEntries = [], coaAccounts = []) {
  if (!Number.isSafeInteger(deltaMinor) || deltaMinor === 0) {
    return null;
  }

  const fallbackCurrency = normalizeCurrency(options.defaultCurrency || 'USD');
  const accCoa = buildCoaAccountForLedgerAccount(acc, fallbackCurrency);
  const currency = accCoa.currency;
  const subtype = mode === 'ADJUSTMENT' ? 'balance_adjustment' : 'opening_balance';
  const eqName = mode === 'ADJUSTMENT' ? 'Account Balance Adjustments' : 'Opening Balance Equity';
  const eqCode = mode === 'ADJUSTMENT' ? '3020' : '3010';
  const equityCoa = buildNominalCoaAccount(ACCOUNT_CLASSES.EQUITY, subtype, eqName, currency, eqCode);
  const coaAdditions = [accCoa, equityCoa];

  const isLiab = isLiabilityType(acc);
  const absMinor = Math.abs(deltaMinor);
  // Asset (+): Debit asset, Credit equity | Asset (-): Debit equity, Credit asset
  // Liability (+ debt): Debit equity, Credit liability | Liability (- debt): Debit liability, Credit equity
  const increaseNormalDebit = isLiab ? (deltaMinor < 0) : (deltaMinor > 0);

  const postings = increaseNormalDebit
    ? [
        { coaAccountId: accCoa.id, linkedAccountId: acc.id, accountClass: accCoa.type, currency, debitMinor: absMinor, creditMinor: 0, memo: `${mode}: ${acc.name}` },
        { coaAccountId: equityCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EQUITY, currency, debitMinor: 0, creditMinor: absMinor, memo: `${mode} offset` }
      ]
    : [
        { coaAccountId: equityCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.EQUITY, currency, debitMinor: absMinor, creditMinor: 0, memo: `${mode} offset` },
        { coaAccountId: accCoa.id, linkedAccountId: acc.id, accountClass: accCoa.type, currency, debitMinor: 0, creditMinor: absMinor, memo: `${mode}: ${acc.name}` }
      ];

  const combinedCoa = [...(coaAccounts || []), ...coaAdditions];
  const created = validateAndCreateJournalEntry(
    {
      id: options.id || genId(mode === 'ADJUSTMENT' ? 'je_adj' : 'je_open'),
      date: options.date || new Date().toISOString().split('T')[0],
      description: options.description || (mode === 'ADJUSTMENT' ? `Balance Adjustment: ${acc.name}` : `Opening Balance: ${acc.name}`),
      entryType: mode,
      currency,
      allowInactiveAccounts: Boolean(options.allowInactiveAccounts),
      idempotencyKey: options.idempotencyKey || null,
      auditMetadata: {
        source: options.source || 'account_ledger_sync',
        linkedAccountId: acc.id,
        deltaMinor
      },
      postings
    },
    existingEntries,
    combinedCoa
  );

  return { ...created, coaAdditions };
}

/**
 * Create balanced journal entry when contributing from an account into a Savings Goal vault.
 */
export function createGoalContributionJournalEntry(goal, sourceAcc, amountMinor, options = {}, existingEntries = [], coaAccounts = []) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Goal contribution minor amount must be positive');
  }
  const fallbackCurrency = normalizeCurrency(options.defaultCurrency || 'USD');
  const srcCoa = buildCoaAccountForLedgerAccount(sourceAcc, fallbackCurrency);
  const currency = srcCoa.currency;
  const reserveCoa = buildNominalCoaAccount(ACCOUNT_CLASSES.ASSET, 'goal_reserve', 'Savings Goal Reserves', currency, '1090');
  const coaAdditions = [srcCoa, reserveCoa];

  const postings = [
    { coaAccountId: reserveCoa.id, linkedAccountId: null, accountClass: ACCOUNT_CLASSES.ASSET, currency, debitMinor: amountMinor, creditMinor: 0, memo: `Goal reserve: ${goal.title}` },
    { coaAccountId: srcCoa.id, linkedAccountId: sourceAcc.id, accountClass: srcCoa.type, currency, debitMinor: 0, creditMinor: amountMinor, memo: `Goal funding: ${goal.title}` }
  ];

  const combinedCoa = [...(coaAccounts || []), ...coaAdditions];
  const created = validateAndCreateJournalEntry(
    {
      id: options.id || genId('je_gol'),
      date: options.date || new Date().toISOString().split('T')[0],
      description: `Goal Contribution: ${goal.title}`,
      entryType: 'GOAL_CONTRIBUTION',
      currency,
      idempotencyKey: options.idempotencyKey || null,
      auditMetadata: {
        source: 'goal_contribution',
        goalId: goal.id,
        sourceAccountId: sourceAcc.id
      },
      postings
    },
    existingEntries,
    combinedCoa
  );

  return { ...created, coaAdditions };
}

/**
 * Compute pure integer ledger balances per COA account & per currency across all posted entries.
 * Never mixes currencies and uses zero floats during accumulation.
 */
export function computeLedgerBalancesMinor(journalEntries = [], coaAccounts = []) {
  const coaMap = new Map();
  for (const coa of (coaAccounts || [])) {
    if (coa && coa.id) coaMap.set(coa.id, coa);
  }

  const balances = new Map(); // coaAccountId -> { coaAccountId, linkedAccountId, currency, accountClass, normalBalance, debitMinor, creditMinor, netMinor }

  for (const entry of (journalEntries || [])) {
    if (!entry || entry.status !== 'POSTED') continue;
    const lines = Array.isArray(entry.postings) ? entry.postings : (entry.lines || []);
    for (const line of lines) {
      if (!line || !line.coaAccountId) continue;
      const coa = coaMap.get(line.coaAccountId);
      const accountClass = line.accountClass || (coa && coa.type) || ACCOUNT_CLASSES.ASSET;
      const normalBalance = (coa && coa.normalBalance) || getNormalBalanceForClass(accountClass);
      const currency = normalizeCurrency(line.currency || (coa && coa.currency) || entry.currency || 'USD');

      let bucket = balances.get(line.coaAccountId);
      if (!bucket) {
        bucket = {
          coaAccountId: line.coaAccountId,
          linkedAccountId: line.linkedAccountId ?? (coa ? coa.linkedAccountId : null),
          currency,
          accountClass,
          normalBalance,
          debitMinor: 0,
          creditMinor: 0,
          netMinor: 0
        };
        balances.set(line.coaAccountId, bucket);
      }

      const d = Number.isSafeInteger(line.debitMinor) ? line.debitMinor : 0;
      const c = Number.isSafeInteger(line.creditMinor) ? line.creditMinor : 0;
      bucket.debitMinor += d;
      bucket.creditMinor += c;
      bucket.netMinor = normalBalance === 'debit'
        ? (bucket.debitMinor - bucket.creditMinor)
        : (bucket.creditMinor - bucket.debitMinor);
    }
  }

  return balances;
}

/**
 * Compute per-currency Trial Balance summary from all posted journal entries.
 */
export function computeTrialBalance(journalEntries = [], coaAccounts = []) {
  const byCurrency = new Map();

  for (const entry of (journalEntries || [])) {
    if (!entry || entry.status !== 'POSTED') continue;
    const lines = Array.isArray(entry.postings) ? entry.postings : (entry.lines || []);
    for (const line of lines) {
      const cur = normalizeCurrency(line.currency || entry.currency || 'USD');
      const curBucket = byCurrency.get(cur) || { currency: cur, debitMinor: 0, creditMinor: 0, entryCount: 0, balanced: true };
      curBucket.debitMinor += Number.isSafeInteger(line.debitMinor) ? line.debitMinor : 0;
      curBucket.creditMinor += Number.isSafeInteger(line.creditMinor) ? line.creditMinor : 0;
      curBucket.balanced = curBucket.debitMinor === curBucket.creditMinor;
      byCurrency.set(cur, curBucket);
    }
  }

  const coaBalances = computeLedgerBalancesMinor(journalEntries, coaAccounts);
  const classSummaryByCurrency = new Map();

  for (const b of coaBalances.values()) {
    const s = classSummaryByCurrency.get(b.currency) || { asset: 0, liability: 0, equity: 0, revenue: 0, expense: 0 };
    s[b.accountClass] = (s[b.accountClass] || 0) + b.netMinor;
    classSummaryByCurrency.set(b.currency, s);
  }

  const currencies = Array.from(byCurrency.values()).map(item => {
    const cls = classSummaryByCurrency.get(item.currency) || { asset: 0, liability: 0, equity: 0, revenue: 0, expense: 0 };
    // Assets + Expenses === Liabilities + Equity + Revenue
    const leftSide = cls.asset + cls.expense;
    const rightSide = cls.liability + cls.equity + cls.revenue;
    return {
      ...item,
      totalDebits: fromMinorUnits(item.debitMinor, item.currency),
      totalCredits: fromMinorUnits(item.creditMinor, item.currency),
      equationBalanced: leftSide === rightSide,
      classesMinor: cls
    };
  });

  const totalDebitMinor = currencies.reduce((acc, c) => acc + (c.debitMinor || 0), 0);
  const totalCreditMinor = currencies.reduce((acc, c) => acc + (c.creditMinor || 0), 0);
  const isBalanced = currencies.every(c => c.balanced && c.equationBalanced);

  return {
    currencies,
    allBalanced: isBalanced,
    isBalanced,
    totalDebitMinor,
    totalCreditMinor,
    totalDebitsMinor: totalDebitMinor,
    totalCreditsMinor: totalCreditMinor,
    imbalanceMinor: Math.abs(totalDebitMinor - totalCreditMinor)
  };
}

/**
 * Compute derived account balance in major currency units from journal entries.
 */
export function getJournalDerivedAccountBalance(account, journalEntries = [], coaAccounts = [], fallbackCurrency = 'USD') {
  if (!account || !account.id) return 0;
  const cur = normalizeCurrency(account.currency || fallbackCurrency || 'USD');
  const coaId = coaIdForLedgerAccount(account.id);
  const balances = computeLedgerBalancesMinor(journalEntries, coaAccounts);
  const entry = balances.get(coaId);
  if (!entry) return 0;
  return fromMinorUnits(entry.netMinor, cur);
}

/**
 * Idempotently synchronize Chart of Accounts and backfill missing historical journal entries
 * (existing transactions + exact implied opening balances) WITHOUT mutating existing account.balance values.
 */
export function backfillWorkspaceAccounting(workspace = {}) {
  const defaultCurrency = normalizeCurrency(workspace.settings?.currency || 'USD');
  const accounts = Array.isArray(workspace.accounts) ? workspace.accounts : [];
  const transactions = Array.isArray(workspace.transactions) ? workspace.transactions : [];
  let coaAccounts = syncChartOfAccounts(accounts, workspace.chartOfAccounts || [], defaultCurrency);
  let journalEntries = Array.isArray(workspace.journalEntries) ? [...workspace.journalEntries] : [];
  const newEntries = [];
  const newPostings = [];

  const pushCreated = (created) => {
    if (!created) return;
    if (Array.isArray(created.coaAdditions)) {
      const coaMap = new Map(coaAccounts.map(c => [c.id, c]));
      for (const addition of created.coaAdditions) {
        if (!coaMap.has(addition.id)) {
          coaMap.set(addition.id, addition);
        }
      }
      coaAccounts = Array.from(coaMap.values());
    }
    journalEntries.push(created.entry);
    newEntries.push(created.entry);
    newPostings.push(...created.postings);
  };

  // 1. Backfill missing journal entries for existing active transactions
  for (const tx of transactions) {
    if (!tx || !tx.id) continue;
    const alreadyHasEntry = journalEntries.some(e => e && e.referenceTransactionId === tx.id);
    if (alreadyHasEntry) continue;

    try {
      const created = createEntryForTransaction(
        tx,
        accounts,
        {
          id: `je_tx_${tx.id}`,
          idempotencyKey: `tx_backfill:${tx.id}`,
          defaultCurrency,
          source: 'historical_backfill'
        },
        journalEntries,
        coaAccounts
      );
      pushCreated(created);
    } catch {
      // Unresolvable orphan or zero-amount historical row is left unjournaled so Reconciliation flags it explicitly
    }
  }

  // 2. Compute current derived balance per existing account vs stored balance, and backfill implied opening equity if non-zero & not yet posted
  const currentBalances = computeLedgerBalancesMinor(journalEntries, coaAccounts);
  for (const acc of accounts) {
    if (!acc || !acc.id) continue;
    const cur = normalizeCurrency(acc.currency || defaultCurrency);
    const storedMinor = toMinorUnits(Number(acc.balance) || 0, cur);
    const coaId = coaIdForLedgerAccount(acc.id);
    const existingLedgerMinor = currentBalances.get(coaId)?.netMinor || 0;
    const diffMinor = storedMinor - existingLedgerMinor;

    const alreadyOpened = journalEntries.some(
      e => e && e.idempotencyKey === `opening_backfill:${acc.id}`
    );

    if (!alreadyOpened && diffMinor !== 0) {
      const opening = createEquityOffsetEntry(
        acc,
        diffMinor,
        'OPENING_BALANCE',
        {
          id: `je_open_${acc.id}`,
          idempotencyKey: `opening_backfill:${acc.id}`,
          defaultCurrency,
          source: 'historical_opening_backfill',
          description: `Opening Balance: ${acc.name}`
        },
        journalEntries,
        coaAccounts
      );
      pushCreated(opening);
    }
  }

  return {
    chartOfAccounts: coaAccounts,
    journalEntries,
    newEntries,
    newPostings
  };
}
