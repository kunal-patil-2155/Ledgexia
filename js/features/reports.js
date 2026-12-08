/**
 * Ledgexia Reports Page Feature Engine
 * Handles financial statement generation, period selection, preview table rendering, and exports.
 */

import { store } from '../core/state.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { Exporter } from '../data/exporter.js';
import { formatMinorDecimal } from '../accounting/minor-units.js';
import { reconcileWorkspace } from '../accounting/reconciliation.js';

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
    if (this.reportType === 'trialbalance') {
      const report = state.reconciliationReport || reconcileWorkspace(state);
      const tbList = report.summary?.trialBalanceCurrencies || [];
      container.innerHTML = `
        <div class="card p-4">
          <div class="flex justify-between items-center mb-3">
            <h4 class="font-bold text-base">Double-Entry Trial Balance & Reconciliation (${FormatUtil.escapeHTML(this.reportPeriod)})</h4>
            <span class="badge ${report.overallStatus === 'PASSED' ? 'badge-success' : 'badge-danger'}">${FormatUtil.escapeHTML(report.overallStatus)}</span>
          </div>
          <div class="mb-3 text-xs text-muted">
            ${tbList.map(tb => `<span class="badge badge-subtle mr-2">${FormatUtil.escapeHTML(tb.currency)}: Debits ${formatMinorDecimal(tb.debitMinor, tb.currency)} == Credits ${formatMinorDecimal(tb.creditMinor, tb.currency)}</span>`).join('')}
          </div>
          <table class="data-table mb-2">
            <thead>
              <tr>
                <th>Account</th>
                <th class="text-right">Stored</th>
                <th class="text-right">Derived</th>
                <th class="text-right">Difference</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${(report.accounts || []).map(a => `
                <tr>
                  <td>${FormatUtil.escapeHTML(a.accountName)} (${FormatUtil.escapeHTML(a.currency)})</td>
                  <td class="text-right font-mono">${CurrencyUtil.format(a.existingBalance, a.currency)}</td>
                  <td class="text-right font-mono">${CurrencyUtil.format(a.journalDerivedBalance, a.currency)}</td>
                  <td class="text-right font-mono">${CurrencyUtil.format(a.difference, a.currency)}</td>
                  <td><span class="badge ${a.status === 'MATCHED' ? 'badge-success' : 'badge-danger'}">${FormatUtil.escapeHTML(a.status)}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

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
