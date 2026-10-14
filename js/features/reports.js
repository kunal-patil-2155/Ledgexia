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
    const transactions = state.transactions || [];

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
            ${transactions.slice(0, 5).map(tx => `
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

  static generateReport() {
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
