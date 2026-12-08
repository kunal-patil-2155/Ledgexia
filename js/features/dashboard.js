/**
 * Ledgexia Dashboard Live Sync Engine
 * Reactively updates net worth, assets, liabilities, cashflow, budget utilization, and recent transactions.
 */

import { store } from '../core/state.js';
import { idbEngine } from '../data/indexeddb.js';
import { LiabilityEngine } from './liabilities/liability-engine.js';
import { EmiEngine } from './emi/emi-engine.js';
import { HealthScoreEngine } from '../intelligence/health-score.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { ChartComponent } from '../components/chart.js';

export class DashboardFeature {
  static init() {
    this._liabilitySummaryByCurrency = {};
    this._emiSummaryByCurrency = {};
    this._hasE2Liabilities = false;
    this.render();
    this.refreshLiabilitiesSummary();
    store.subscribe(() => {
      this.render();
      this.refreshLiabilitiesSummary();
    });
  }

  static async refreshLiabilitiesSummary() {
    try {
      if (!idbEngine.isAvailable()) return;
      const [liabs, pays, emiScheds, emiInsts] = await Promise.all([
        idbEngine.getAll('liabilities'),
        idbEngine.getAll('liability_payments'),
        idbEngine.getAll('emi_schedules'),
        idbEngine.getAll('emi_installments')
      ]);
      this._hasE2Liabilities = Array.isArray(liabs) && liabs.some(l => l.status !== 'archived');
      this._liabilitySummaryByCurrency = LiabilityEngine.computeSummary(liabs || [], pays || []);
      this._emiSummaryByCurrency = EmiEngine.computeSummary(emiScheds || [], emiInsts || []);
      this.render();
    } catch {}
  }

  static render() {
    const state = store.getState();
    const currency = state.settings?.currency || 'USD';
    const privacy = Boolean(state.settings?.privacyMode);
    const accounts = state.accounts || [];
    const transactions = state.transactions || [];

    // 1. Calculate Net Worth, Assets & Liabilities
    let totalAssets = 0;
    let totalLiabilities = 0;
    let liquidBalance = 0;

    accounts.forEach(acc => {
      const bal = store.getAccountDisplayBalance(acc);
      if (acc.type === 'credit' || acc.type === 'loan') {
        if (!this._hasE2Liabilities) {
          totalLiabilities += bal;
        }
      } else {
        totalAssets += bal;
        if (acc.type === 'checking' || acc.type === 'savings' || acc.type === 'cash') {
          liquidBalance += bal;
        }
      }
    });

    const curLiabSummary = (this._liabilitySummaryByCurrency || {})[currency] || null;
    if (this._hasE2Liabilities && curLiabSummary) {
      totalLiabilities = (curLiabSummary.totalOutstandingMinor || 0) / 100;
    }

    const netWorth = totalAssets - totalLiabilities;

    // 2. Calculate Cashflow (Trailing month)
    let income = 0;
    let expense = 0;
    transactions.forEach(tx => {
      const amt = parseFloat(tx.amount) || 0;
      if (tx.type === 'income') income += amt;
      else if (tx.type === 'expense') expense += amt;
    });
    const cashflow = income - expense;

    // 3. Health Score
    const health = HealthScoreEngine.calculate(state);

    // Update Top & Metric Elements
    const netWorthEl = document.getElementById('dash-net-worth');
    if (netWorthEl) {
      netWorthEl.textContent = privacy ? '••••••' : CurrencyUtil.format(netWorth, currency);
    }

    const cashflowEl = document.getElementById('dash-cashflow');
    if (cashflowEl) {
      cashflowEl.textContent = privacy ? '••••••' : `${cashflow >= 0 ? '+' : ''}${CurrencyUtil.format(cashflow, currency)}`;
    }

    const healthScoreEl = document.getElementById('dash-health-score');
    if (healthScoreEl) {
      healthScoreEl.textContent = `${health.score} / 100`;
    }

    const healthBadgeEl = document.getElementById('dash-health-badge');
    if (healthBadgeEl) {
      healthBadgeEl.textContent = `${health.rating} (${health.grade})`;
    }

    // 4. Render Asset Allocation List dynamically
    const accountsListEl = document.getElementById('dashboard-accounts-list');
    if (accountsListEl) {
      if (accounts.length === 0) {
        accountsListEl.innerHTML = `<div class="text-xs text-muted py-2">No accounts connected.</div>`;
      } else {
        accountsListEl.innerHTML = accounts.map(acc => {
          const isLiability = acc.type === 'credit' || acc.type === 'loan';
          const bal = store.getAccountDisplayBalance(acc);
          return `
            <div class="flex items-center justify-between">
              <div>
                <div class="font-medium text-primary text-sm">${FormatUtil.escapeHTML(acc.name)}</div>
                <div class="text-xs text-muted">${FormatUtil.escapeHTML(acc.institution || acc.type)} ${acc.accountNumber ? FormatUtil.escapeHTML(acc.accountNumber) : ''}</div>
              </div>
              <div class="font-mono font-semibold text-sm ${isLiability ? 'text-danger' : 'text-primary'}">
                ${privacy ? '••••••' : (isLiability ? '-' : '') + CurrencyUtil.format(bal, currency)}
              </div>
            </div>
          `;
        }).join('');
      }
    }

    // 5. Render Recent Transactions Table
    const recentTable = document.getElementById('dashboard-recent-transactions');
    if (recentTable) {
      const recent = transactions.slice(0, 5);
      if (recent.length === 0) {
        recentTable.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No recent transactions recorded.</td></tr>`;
      } else {
        recentTable.innerHTML = recent.map(tx => {
          const isIncome = tx.type === 'income';
          const amt = parseFloat(tx.amount) || 0;
          return `
            <tr data-action="view-transaction-detail" data-id="${tx.id}">
              <td class="font-medium text-sm">${FormatUtil.escapeHTML(tx.description)}</td>
              <td><span class="badge ${isIncome ? 'badge-success' : 'badge-subtle'}">${FormatUtil.escapeHTML(tx.category)}</span></td>
              <td class="text-xs text-muted">${FormatUtil.escapeHTML(tx.date)}</td>
              <td class="text-right font-bold tabular-nums text-sm ${isIncome ? 'text-success' : 'text-primary'}">
                ${privacy ? '••••••' : (isIncome ? '+' : '-') + CurrencyUtil.format(amt, currency)}
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }
}
