/**
 * Ledgexia Reports Page Feature Engine
 * Handles financial statement generation, period selection, preview table rendering, and exports.
 */

import { store } from '../core/state.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { Exporter } from '../data/exporter.js';

export class ReportsFeature {
  static init() {
    this.reportType = 'cashflow';
    this.reportPeriod = '2026-Q3';
    this.renderPreview();
  }

  static renderPreview() {
    const container = document.getElementById('report-preview-container');
    if (!container) return;

    const state = store.getState();
    const currency = state.settings.currency || 'USD';
    const allTransactions = state.transactions || [];
    const transactions = allTransactions.filter(tx => {
      const d = tx.date || '';
      if (this.reportPeriod === 'FY-2026-27') return d >= '2026-04-01' && d <= '2027-03-31';
      if (this.reportPeriod === 'FY-2025-26') return d >= '2025-04-01' && d <= '2026-03-31';
      if (this.reportPeriod === '2026-Q3') return d >= '2026-07-01' && d <= '2026-09-30';
      if (this.reportPeriod === '2026-Q2') return d >= '2026-04-01' && d <= '2026-06-30';
      if (this.reportPeriod === '2025-YTD') return d >= '2025-01-01' && d <= '2025-12-31';
      return true;
    });

    const displayTxs = transactions.length > 0 ? transactions : allTransactions;

    let html = `
      <div class="card p-4">
        <h4 class="font-bold text-base mb-2">Statement Preview: ${this.reportType.toUpperCase()} (${this.reportPeriod})</h4>
        <table class="data-table mb-4">
          <thead>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th>Category</th>
              <th class="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${displayTxs.slice(0, 5).map(tx => `
              <tr>
                <td>${tx.date}</td>
                <td>${tx.description}</td>
                <td>${tx.category}</td>
                <td class="text-right font-mono">${CurrencyUtil.format(tx.amount, currency)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    container.innerHTML = html;
  }

  static async generateReport() {
    await store.waitForPersistence();
    const state = store.getState();
    const csvText = Exporter.toCSV(state.transactions || []);
    const timestamp = new Date().toISOString().split('T')[0];
    Exporter.downloadFile(csvText, `ledgexia-report-${this.reportType}-${timestamp}.csv`, 'text/csv');
    Toast.show({
      type: 'success',
      title: 'Statement Generated',
      message: `Downloaded ${this.reportType} report statement.`
    });
  }
}
