/**
 * Intelligence Engine: Deterministic Financial Health Score Calculator
 * Holistic 0-100 wellness index evaluating savings rate, emergency runway, debt ratio, and budget adherence.
 */

import { getJournalDerivedAccountBalance } from '../accounting/journal-engine.js';

export class HealthScoreEngine {
  /**
   * Evaluate health metrics deterministically
   * @param {Object} state - current application state
   * @returns {Object} health report
   */
  static calculate(state = {}) {
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];
    const budgets = state.budgets || [];
    const recurring = state.recurring || [];
    const useDerived = state.accountingConfig?.derivedBalancesEnabled === true && Array.isArray(state.journalEntries);
    const defaultCurrency = state.settings?.currency || 'USD';

    // 1. Calculate Income & Expense
    let income = 0;
    let expense = 0;
    transactions.forEach(t => {
      const amt = parseFloat(t.amount) || 0;
      if (t.type === 'income') income += amt;
      if (t.type === 'expense') expense += amt;
    });

    // 2. Savings Rate (30 pts max)
    const savingsRatio = income > 0 ? Math.max(0, (income - expense) / income) : 0;
    const savingsRate = +(savingsRatio * 100).toFixed(1);
    let savingsScore = 0;
    if (savingsRate >= 35) savingsScore = 30;
    else if (savingsRate >= 20) savingsScore = 24;
    else if (savingsRate >= 10) savingsScore = 16;
    else if (savingsRate > 0) savingsScore = 8;

    // 3. Asset & Debt Ratios (25 pts max for Debt, 25 pts max for Runway)
    let totalAssets = 0;
    let totalLiabilities = 0;
    let liquidCash = 0;

    accounts.forEach(acc => {
      const bal = useDerived
        ? getJournalDerivedAccountBalance(acc, state.journalEntries, state.chartOfAccounts || [], defaultCurrency)
        : (parseFloat(acc.balance) || 0);
      if (acc.type === 'credit' || acc.type === 'loan') {
        totalLiabilities += bal;
      } else {
        totalAssets += bal;
        if (acc.type === 'checking' || acc.type === 'savings' || acc.type === 'cash') {
          liquidCash += bal;
        }
      }
    });

    const recurringBurn = recurring.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    const monthlyBurn = expense > 0 ? expense : recurringBurn;
    const runwayMonths = monthlyBurn > 0 ? +(liquidCash / monthlyBurn).toFixed(1) : (liquidCash > 0 ? 12.0 : 0.0);

    let runwayScore = 0;
    if (runwayMonths >= 6) runwayScore = 25;
    else if (runwayMonths >= 3) runwayScore = 18;
    else if (runwayMonths >= 1.5) runwayScore = 12;
    else if (runwayMonths > 0) runwayScore = 5;
    else runwayScore = 2;

    const debtRatio = totalAssets > 0 ? +((totalLiabilities / totalAssets) * 100).toFixed(1) : (totalLiabilities > 0 ? 100.0 : 0.0);
    let debtScore = 0;
    if (debtRatio <= 5) debtScore = 25;
    else if (debtRatio <= 15) debtScore = 22;
    else if (debtRatio <= 30) debtScore = 15;
    else if (debtRatio <= 50) debtScore = 8;
    else debtScore = 2;

    // 4. Budget Adherence (20 pts max)
    let budgetAllocated = 0;
    let budgetSpent = 0;
    budgets.forEach(b => {
      budgetAllocated += parseFloat(b.limit || b.allocated || 0);
      budgetSpent += parseFloat(b.spent || 0);
    });

    let adherenceRate = 100;
    if (budgetAllocated > 0) {
      adherenceRate = Math.max(0, +((1 - Math.max(0, budgetSpent - budgetAllocated) / budgetAllocated) * 100).toFixed(1));
    }
    let adherenceScore = 0;
    if (adherenceRate >= 95) adherenceScore = 20;
    else if (adherenceRate >= 85) adherenceScore = 16;
    else if (adherenceRate >= 70) adherenceScore = 10;
    else adherenceScore = 4;

    // Total Score
    const totalScore = Math.min(100, Math.max(10, savingsScore + runwayScore + debtScore + adherenceScore));

    let rating = 'Robust';
    let grade = 'Grade B';
    if (totalScore >= 85) {
      rating = 'Exceptional';
      grade = 'Grade A';
    } else if (totalScore >= 70) {
      rating = 'Robust';
      grade = 'Grade B';
    } else if (totalScore >= 50) {
      rating = 'Moderate';
      grade = 'Grade C';
    } else {
      rating = 'Needs Attention';
      grade = 'Grade D';
    }

    const recommendations = [];
    if (savingsScore < 20) {
      recommendations.push('Boost discretionary savings by auditing recurring non-essential subscriptions.');
    }
    if (runwayMonths < 4) {
      recommendations.push(`Emergency buffer (${runwayMonths} mo) is below the recommended 6-month resilience threshold.`);
    }
    if (debtRatio > 25) {
      recommendations.push(`Liabilities comprise ${debtRatio}% of assets; prioritize paying down high-APR revolving debt.`);
    }
    if (adherenceScore < 15) {
      recommendations.push('One or more spending categories have exceeded target budget caps this cycle.');
    }
    if (recommendations.length === 0) {
      recommendations.push('Finances are in prime condition! Consider channeling excess surplus into long-term investments.');
    }

    return {
      score: totalScore,
      rating,
      grade,
      savingsRate,
      runwayMonths,
      debtToIncome: +(debtRatio / 100).toFixed(2),
      debtRatio,
      adherenceRate,
      breakdown: {
        savings: { score: savingsScore, max: 30, value: `${savingsRate}%` },
        runway: { score: runwayScore, max: 25, value: `${runwayMonths} mo` },
        debt: { score: debtScore, max: 25, value: `${debtRatio}%` },
        adherence: { score: adherenceScore, max: 20, value: `${adherenceRate}%` }
      },
      recommendations,
      metadata: {
        calculation: 'Deterministic multi-pillar wellness index (Savings 30%, Runway 25%, Debt 25%, Budget 20%)',
        supportingData: { income, expense, totalAssets, totalLiabilities, liquidCash, recurringBurn },
        timeWindow: 'Cumulative recorded ledger history',
        hasSufficientData: transactions.length >= 3 && (income > 0 || expense > 0),
        assumptions: ['Cleared ledger transactions represent actual cashflow', 'Resilience target is 6 months baseline burn'],
        limitations: transactions.length < 3 ? ['Sparse transaction ledger; calculations reflect initial or zero-state conditions'] : []
      }
    };
  }
}
