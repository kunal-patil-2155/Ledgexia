/**
 * Ledgexia Accounting Reconciliation & Safe Stage-3 Promotion Engine
 * Compares existing account balances against journal-derived balances,
 * transaction history, transfers, liabilities, opening balances, and reversals.
 * Never silently alters user account balances.
 */

import { normalizeCurrency, toMinorUnits, fromMinorUnits } from './minor-units.js';
import { coaIdForLedgerAccount, isLiabilityType } from './chart-of-accounts.js';
import {
  computeLedgerBalancesMinor,
  computeTrialBalance,
  findActiveEntryForTransaction,
  isJournalEntryReversed,
  resolveTransactionAccount
} from './journal-engine.js';

function computeTxEffectMinorOnAccount(tx, acc, accCurrency) {
  const isSource = (acc.id === tx.accountId || acc.name === tx.account || acc.id === tx.account);
  const isDest = (acc.id === tx.destinationAccountId || acc.name === tx.destinationAccount || acc.id === tx.destinationAccount);
  const isLiab = isLiabilityType(acc);

  if (tx.type === 'transfer') {
    const srcMinor = toMinorUnits(tx.amount || 0, accCurrency);
    if (isSource) return isLiab ? srcMinor : -srcMinor;
    if (isDest) {
      const dstVal = tx.destinationAmount !== undefined ? tx.destinationAmount : (tx.fxRate ? Number(tx.amount) * Number(tx.fxRate) : tx.amount);
      const dstMinor = toMinorUnits(dstVal || 0, accCurrency);
      return isLiab ? -dstMinor : dstMinor;
    }
    return 0;
  }

  if (!isSource) return 0;
  const amtMinor = toMinorUnits(tx.amount || 0, accCurrency);
  if (tx.type === 'income' || tx.type === 'refund') return isLiab ? -amtMinor : amtMinor;
  if (tx.type === 'expense') return isLiab ? amtMinor : -amtMinor;
  return 0;
}

/**
 * Perform full Stage-2 reconciliation of workspace accounts, transactions, COA, and journal entries.
 * Strictly read-only: never modifies existing balances.
 */
export function reconcileWorkspace(state = {}) {
  const defaultCurrency = normalizeCurrency(state.settings?.currency || 'USD');
  const accounts = Array.isArray(state.accounts) ? state.accounts : [];
  const transactions = Array.isArray(state.transactions) ? state.transactions : [];
  const coaAccounts = Array.isArray(state.chartOfAccounts) ? state.chartOfAccounts : [];
  const journalEntries = Array.isArray(state.journalEntries) ? state.journalEntries : [];

  const coaMap = new Map(coaAccounts.map(c => [c.id, c]));
  const ledgerBalances = computeLedgerBalancesMinor(journalEntries, coaAccounts);
  const trialBalance = computeTrialBalance(journalEntries, coaAccounts);

  // Validate journal-wide invariants
  let unbalancedEntriesCount = 0;
  let underPostedEntriesCount = 0;
  let duplicateReversalsCount = 0;
  const reversalCounts = new Map();

  for (const entry of journalEntries) {
    if (!entry) continue;
    const lines = Array.isArray(entry.postings) ? entry.postings : (entry.lines || []);
    if (lines.length < 2) underPostedEntriesCount++;

    const perCur = new Map();
    for (const line of lines) {
      const c = normalizeCurrency(line.currency || entry.currency || 'USD');
      const prev = perCur.get(c) || { d: 0, c: 0 };
      prev.d += Number(line.debitMinor) || 0;
      prev.c += Number(line.creditMinor) || 0;
      perCur.set(c, prev);
    }
    for (const tot of perCur.values()) {
      if (tot.d <= 0 || tot.d !== tot.c) {
        unbalancedEntriesCount++;
        break;
      }
    }

    if (entry.reversalOf) {
      const count = (reversalCounts.get(entry.reversalOf) || 0) + 1;
      reversalCounts.set(entry.reversalOf, count);
      if (count > 1) duplicateReversalsCount++;
    }
  }

  // Check active transactions coverage in journal
  const unjournaledTransactions = [];
  for (const tx of transactions) {
    if (!tx || !tx.id) continue;
    const activeJe = findActiveEntryForTransaction(tx.id, journalEntries);
    if (!activeJe) {
      unjournaledTransactions.push(tx.id);
    }
  }

  // Check orphaned reversals pointing to nonexistent original entries
  const entryIds = new Set(journalEntries.map(e => e && e.id).filter(Boolean));
  const orphanedReversals = journalEntries.filter(e => e && e.reversalOf && !entryIds.has(e.reversalOf));

  // Reconcile every Ledgexia account against COA & Journal Postings
  const accountRows = [];
  let accountDiscrepancies = 0;

  for (const acc of accounts) {
    if (!acc || !acc.id) continue;
    const currency = normalizeCurrency(acc.currency || defaultCurrency);
    const existingMinor = toMinorUnits(Number(acc.balance) || 0, currency);
    const coaId = coaIdForLedgerAccount(acc.id);
    const coaRecord = coaMap.get(coaId) || null;
    const ledgerInfo = ledgerBalances.get(coaId);
    const derivedMinor = ledgerInfo ? ledgerInfo.netMinor : 0;
    const differenceMinor = existingMinor - derivedMinor;

    // Compare transaction history + recorded non-tx journal entries (OPENING_BALANCE, ADJUSTMENT, GOAL_CONTRIBUTION)
    let txHistoryMinor = 0;
    let unjournaledForAcc = 0;
    for (const tx of transactions) {
      const eff = computeTxEffectMinorOnAccount(tx, acc, currency);
      if (eff !== 0) {
        txHistoryMinor += eff;
        if (!findActiveEntryForTransaction(tx.id, journalEntries)) {
          unjournaledForAcc++;
        }
      }
    }

    let status = 'MATCHED';
    let explanation = 'Existing balance matches double-entry journal postings down to minor currency units.';
    let recommendedResolution = 'No action required.';

    if (!coaRecord) {
      status = 'MISSING_COA';
      accountDiscrepancies++;
      explanation = `Account "${acc.name}" (${acc.id}) lacks a linked Chart of Accounts record.`;
      recommendedResolution = 'Run Chart of Accounts synchronization / backfill.';
    } else if (differenceMinor !== 0) {
      status = 'DISCREPANCY';
      accountDiscrepancies++;
      const existingStr = fromMinorUnits(existingMinor, currency);
      const derivedStr = fromMinorUnits(derivedMinor, currency);
      const diffStr = fromMinorUnits(differenceMinor, currency);

      if (unjournaledForAcc > 0) {
        explanation = `Stored balance (${existingStr} ${currency}) differs from journal (${derivedStr} ${currency}) by ${diffStr} ${currency}; ${unjournaledForAcc} transaction(s) lack active journal entries.`;
        recommendedResolution = 'Backfill missing transaction journal entries or review raw historical entries.';
      } else {
        explanation = `Stored balance (${existingStr} ${currency}) differs from journal-derived balance (${derivedStr} ${currency}) by ${diffStr} ${currency} due to unposted direct balance modification or missing opening/adjustment entry.`;
        recommendedResolution = 'Review account history and post an explicit equity Opening Balance or Balance Adjustment journal entry after user verification.';
      }
    } else if (unjournaledForAcc > 0) {
      status = 'UNJOURNALED_TRANSACTIONS';
      accountDiscrepancies++;
      explanation = `Balance matches incidentally, but ${unjournaledForAcc} active transaction(s) referencing this account are missing journal entries.`;
      recommendedResolution = 'Post missing transaction journal entries to restore audit trail completeness.';
    }

    accountRows.push({
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.type || 'checking',
      currency,
      coaAccountId: coaId,
      existingBalance: fromMinorUnits(existingMinor, currency),
      journalDerivedBalance: fromMinorUnits(derivedMinor, currency),
      difference: fromMinorUnits(differenceMinor, currency),
      existingMinor,
      derivedMinor,
      differenceMinor,
      transactionHistoryMinor: txHistoryMinor,
      status,
      explanation,
      recommendedResolution
    });
  }

  const invariantViolations =
    unbalancedEntriesCount +
    underPostedEntriesCount +
    duplicateReversalsCount +
    orphanedReversals.length +
    (trialBalance.allBalanced ? 0 : 1) +
    unjournaledTransactions.length;

  let overallStatus = 'PASSED';
  if (invariantViolations > 0) {
    overallStatus = 'INVARIANT_FAILURE';
  } else if (accountDiscrepancies > 0) {
    overallStatus = 'DISCREPANCY_DETECTED';
  }

  const recommendations = [];
  if (unbalancedEntriesCount > 0) recommendations.push(`Inspect ${unbalancedEntriesCount} unbalanced journal entry record(s).`);
  if (underPostedEntriesCount > 0) recommendations.push(`Inspect ${underPostedEntriesCount} journal entry record(s) having fewer than 2 postings.`);
  if (duplicateReversalsCount > 0) recommendations.push(`Investigate ${duplicateReversalsCount} duplicate reversal chain(s).`);
  if (unjournaledTransactions.length > 0) recommendations.push(`Backfill or investigate ${unjournaledTransactions.length} unjournaled transaction(s).`);
  for (const row of accountRows) {
    if (row.status !== 'MATCHED') {
      recommendations.push(`[${row.accountId}] ${row.recommendedResolution}`);
    }
  }

  return {
    id: `rec_rep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
    overallStatus,
    safeToActivateStage3: overallStatus === 'PASSED' && accountDiscrepancies === 0 && invariantViolations === 0,
    summary: {
      totalAccounts: accountRows.length,
      matchedAccounts: accountRows.filter(r => r.status === 'MATCHED').length,
      accountDiscrepancies,
      totalTransactions: transactions.length,
      unjournaledTransactionCount: unjournaledTransactions.length,
      totalJournalEntries: journalEntries.length,
      activeEntriesCount: journalEntries.filter(e => e && !isJournalEntryReversed(e.id, journalEntries) && e.entryType !== 'REVERSAL').length,
      reversalEntriesCount: journalEntries.filter(e => e && e.entryType === 'REVERSAL').length,
      trialBalanceCurrencies: trialBalance.currencies
    },
    invariants: {
      unbalancedEntriesCount,
      underPostedEntriesCount,
      duplicateReversalsCount,
      orphanedReversalsCount: orphanedReversals.length,
      trialBalanceBalanced: trialBalance.allBalanced,
      unjournaledTransactionIds: unjournaledTransactions
    },
    accounts: accountRows,
    recommendations
  };
}
