/**
 * Ledgexia Analytics Page Feature Engine
 * Handles analytical timeframe selection, multi-chart mode rendering, and category velocity telemetry.
 */

import { store } from '../core/state.js';
import { ChartComponent } from '../components/chart.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';

export class AnalyticsFeature {
  static init() {
    this.render();
    store.subscribe(() => this.render());
  }

  static render() {
    const chartContainer = document.getElementById('analytics-chart-container') || document.querySelector('.chart-container');
    if (chartContainer && chartContainer.id !== 'dashboard-chart-container') {
      ChartComponent.render(chartContainer.id);
    }

    const categoryContainer = document.getElementById('analytics-category-breakdown');
    if (!categoryContainer) return;

    const state = store.getState();
    const transactions = state.transactions || [];
    const currency = state.settings.currency || 'USD';

    // Calculate totals by category
    const categoryTotals = {};
    let totalExpense = 0;

    transactions.forEach(tx => {
      if (tx.type === 'expense') {
        const cat = tx.category || 'General';
        const amt = Number(tx.amount) || 0;
        categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
        totalExpense += amt;
      }
    });

    const entries = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);

    if (entries.length === 0) {
      categoryContainer.innerHTML = `<div class="p-4 text-muted text-center">No expense categories recorded.</div>`;
      return;
    }

    let html = '';
    entries.forEach(([cat, amount]) => {
      const pct = totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0;
      html += `
        <div class="p-3 bg-surface-elevated rounded-md border border-subtle flex justify-between items-center mb-2">
          <div>
            <div class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(cat)}</div>
            <div class="text-xs text-muted">${pct}% of total spending</div>
          </div>
          <div class="font-mono font-semibold">${CurrencyUtil.format(amount, currency)}</div>
        </div>
      `;
    });

    categoryContainer.innerHTML = html;
  }
}
