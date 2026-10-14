/**
 * Ledgexia Dashboard Live Sync Engine
 * Reactively updates net worth, cashflow, budget utilization, and financial health score cards.
 */

import { store } from '../core/state.js';
import { FinancialHealthEngine } from './health.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';

export class DashboardFeature {
  static init() {
    this.render();
    store.subscribe(() => this.render());
  }

  static render() {
    const state = store.getState();
    const currency = state.settings.currency || 'USD';
    const privacy = state.settings.privacyMode;

    // 1. Calculate Net Worth
    const netWorth = state.accounts.reduce((sum, acc) => sum + Number(acc.balance || 0), 0);

    // 2. Calculate Monthly Cashflow
    let income = 0;
    let expense = 0;
    state.transactions.forEach(tx => {
      if (tx.type === 'income') income += Number(tx.amount || 0);
      else if (tx.type === 'expense') expense += Number(tx.amount || 0);
    });
    const cashflow = income - expense;

    // 3. Financial Health Score
    const health = FinancialHealthEngine.calculate(state);

    // Update DOM Metric Elements if present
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
      healthBadgeEl.textContent = health.rating;
    }

    // Render Recent Transactions table on dashboard if present
    const recentTable = document.getElementById('dashboard-recent-transactions');
    if (recentTable) {
      const recent = state.transactions.slice(0, 4);
      if (recent.length === 0) {
        recentTable.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No recent transactions.</td></tr>`;
      } else {
        recentTable.innerHTML = recent.map(tx => `
          <tr data-action="view-transaction-detail" data-id="${tx.id}">
            <td class="font-medium">${FormatUtil.escapeHTML(tx.description)}</td>
            <td><span class="badge ${tx.type === 'income' ? 'badge-success' : 'badge-subtle'}">${FormatUtil.escapeHTML(tx.category)}</span></td>
            <td class="text-xs text-muted">${tx.date}</td>
            <td class="text-right font-bold ${tx.type === 'income' ? 'text-success' : 'text-primary'}">
              ${privacy ? '••••••' : CurrencyUtil.format(tx.amount, currency)}
            </td>
          </tr>
        `).join('');
      }
    }
  }
}
