/**
 * Ledgexia Transactions Feature Engine
 * Handles Transaction CRUD, Search, Filter, Sort, Pagination & CSV Operations.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { Exporter } from '../data/exporter.js';

export class TransactionsFeature {
  static init() {
    this.filterCategory = 'all';
    this.filterType = 'all';
    this.searchQuery = '';
    this.sortField = 'date';
    this.sortOrder = 'desc';
    this.currentPage = 1;
    this.pageSize = 10;

    this.render();

    // Subscribe to state store changes
    store.subscribe(() => {
      this.render();
    });
  }

  static render() {
    const container = document.getElementById('transactions-table-body');
    if (!container) return;

    const state = store.getState();
    let transactions = state.transactions || [];

    // Filter by type
    if (this.filterType !== 'all') {
      transactions = transactions.filter(tx => tx.type === this.filterType);
    }

    // Filter by category
    if (this.filterCategory !== 'all') {
      transactions = transactions.filter(tx => tx.category === this.filterCategory);
    }

    // Filter by search query
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      transactions = transactions.filter(tx => 
        tx.description.toLowerCase().includes(q) || 
        tx.category.toLowerCase().includes(q)
      );
    }

    // Sort transactions
    transactions.sort((a, b) => {
      let valA = a[this.sortField];
      let valB = b[this.sortField];

      if (this.sortField === 'amount') {
        valA = Number(valA);
        valB = Number(valB);
      }

      if (valA < valB) return this.sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return this.sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    // Pagination
    const totalItems = transactions.length;
    const totalPages = Math.ceil(totalItems / this.pageSize) || 1;
    this.currentPage = Math.min(this.currentPage, totalPages);
    
    const startIndex = (this.currentPage - 1) * this.pageSize;
    const paginatedItems = transactions.slice(startIndex, startIndex + this.pageSize);

    if (paginatedItems.length === 0) {
      container.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-8 text-muted">
            No transaction records found matching your filters.
          </td>
        </tr>
      `;
      return;
    }

    const currency = state.settings.currency || 'USD';
    const privacy = state.settings.privacyMode;

    let html = '';
    paginatedItems.forEach(tx => {
      const isIncome = tx.type === 'income';
      const amountStr = privacy ? '••••••' : CurrencyUtil.format(tx.amount, currency);
      const sign = isIncome ? '+' : '-';
      const badgeClass = isIncome ? 'badge-success' : 'badge-neutral';
      const escapedDesc = FormatUtil.escapeHTML(tx.description);
      const escapedCategory = FormatUtil.escapeHTML(tx.category);

      html += `
        <tr data-action="view-transaction-detail" data-id="${tx.id}" style="cursor: pointer;">
          <td class="font-medium">${tx.date}</td>
          <td>
            <div class="font-medium text-primary">${escapedDesc}</div>
            <div class="text-xs text-muted">${tx.account || 'Checking'}</div>
          </td>
          <td><span class="badge ${badgeClass}">${escapedCategory}</span></td>
          <td><span class="badge badge-subtle">${tx.status || 'cleared'}</span></td>
          <td class="text-right font-bold ${isIncome ? 'text-success' : 'text-primary'}">
            ${sign} ${amountStr}
          </td>
          <td class="text-right">
            <button class="btn btn-ghost btn-sm" data-action="delete-transaction-record" data-id="${tx.id}" onclick="event.stopPropagation();" title="Delete record">&times;</button>
          </td>
        </tr>
      `;
    });

    container.innerHTML = html;

    // Update pagination labels if present
    const pageLabel = document.getElementById('pagination-info');
    if (pageLabel) {
      pageLabel.textContent = `Page ${this.currentPage} of ${totalPages} (${totalItems} total records)`;
    }
  }

  static openAddModal() {
    const modalContent = `
      <form id="add-transaction-form">
        <div class="form-group mb-3">
          <label class="form-label">Description</label>
          <input type="text" id="tx-description" class="form-control" placeholder="e.g. AWS Cloud Services" required>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Type</label>
            <select id="tx-type" class="form-control form-select">
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Amount</label>
            <input type="number" step="0.01" id="tx-amount" class="form-control" placeholder="0.00" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="tx-category" class="form-control form-select">
              <option value="Infrastructure">Infrastructure</option>
              <option value="Groceries">Groceries</option>
              <option value="Housing">Housing & Rent</option>
              <option value="Utilities">Utilities</option>
              <option value="Income">Income</option>
              <option value="General">General</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Date</label>
            <input type="date" id="tx-date" class="form-control" value="${new Date().toISOString().split('T')[0]}" required>
          </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Transaction</button>
        </div>
      </form>
    `;

    Modal.openCustom('Record New Transaction', modalContent, (modalEl) => {
      const form = modalEl.querySelector('#add-transaction-form');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const description = modalEl.querySelector('#tx-description').value;
          const type = modalEl.querySelector('#tx-type').value;
          const amount = parseFloat(modalEl.querySelector('#tx-amount').value);
          const category = modalEl.querySelector('#tx-category').value;
          const date = modalEl.querySelector('#tx-date').value;

          store.addTransaction({ description, type, amount, category, date });
          Modal.closeCustom();
          Toast.show({
            type: 'success',
            title: 'Transaction Saved',
            message: `Recorded ${type} of $${amount.toFixed(2)}`
          });
        });
      }
    });
  }

  static promptDelete(id) {
    const tx = store.getState().transactions.find(t => t.id === id);
    if (!tx) return;

    Modal.openCustom('Confirm Delete Record', `
      <p class="text-sm mb-4">Are you sure you want to delete <strong>${tx.description}</strong> ($${tx.amount})?</p>
      <div class="flex justify-end gap-2">
        <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
        <button id="confirm-delete-btn" class="btn btn-primary btn-sm" style="background: var(--color-danger);">Delete Record</button>
      </div>
    `, (modalEl) => {
      const confirmBtn = modalEl.querySelector('#confirm-delete-btn');
      if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
          store.deleteTransaction(id);
          Modal.closeCustom();
          Toast.show({
            type: 'warning',
            title: 'Transaction Deleted',
            message: 'Transaction record removed from store.'
          });
        });
      }
    });
  }
}
