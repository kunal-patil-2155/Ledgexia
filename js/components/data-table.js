/**
 * Ledgexia Reusable Data Table Component Renderer
 */

import { CurrencyUtil } from '../utils/currency.js';
import { DateUtil } from '../utils/dates.js';
import { FormatUtil } from '../utils/formatting.js';

export class DataTable {
  /**
   * Render financial transactions table HTML
   * @param {HTMLElement} container 
   * @param {Array} rows 
   */
  static renderTransactions(container, rows = []) {
    if (!container) return;

    if (!rows.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"/></svg>
          </div>
          <div class="empty-state-title">No Transactions Recorded</div>
          <div class="empty-state-description">Your financial ledger is currently empty.</div>
        </div>
      `;
      return;
    }

    const tableHtml = `
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th>Category</th>
              <th class="text-right">Amount</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(row => `
              <tr>
                <td class="text-muted">${FormatUtil.escapeHTML(DateUtil.formatReadable(row.date))}</td>
                <td class="font-semibold text-primary">${FormatUtil.escapeHTML(row.description)}</td>
                <td><span class="badge badge-neutral">${FormatUtil.escapeHTML(row.category)}</span></td>
                <td class="text-right amount-cell ${row.type === 'income' ? 'amount-income' : 'amount-expense'}">
                  ${row.type === 'income' ? '+' : '-'}${CurrencyUtil.format(row.amount)}
                </td>
                <td><span class="badge badge-success">Cleared</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    container.innerHTML = tableHtml;
  }
}
