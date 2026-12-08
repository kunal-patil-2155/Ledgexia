/**
 * Ledgexia Transactions Feature Engine
 * Handles Transaction CRUD, Search, Filter, Sort, Pagination & Commit-Gated UI Confirmations.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { ReviewManager } from './transactions/review-manager.js';

export class TransactionsFeature {
  static init() {
    this.currentView = 'all'; // 'all' | 'review'
    this.filterCategory = 'all';
    this.filterType = 'all';
    this.searchQuery = '';
    this.sortField = 'date';
    this.sortOrder = 'desc';
    this.currentPage = 1;
    this.pageSize = 10;

    this.render();
    store.subscribe(() => {
      this.render();
    });
  }

  static render() {
    const container = document.getElementById('transactions-table-body');
    if (!container) return;

    const state = store.getState();
    const allTxs = state.transactions || [];
    const reviewQueue = ReviewManager.getReviewQueue(allTxs, state.accounts || []);

    // Update review inbox badge in DOM
    const badgeEl = document.getElementById('review-inbox-badge');
    if (badgeEl) {
      if (reviewQueue.length > 0) {
        badgeEl.textContent = String(reviewQueue.length);
        badgeEl.style.display = 'inline-block';
      } else {
        badgeEl.style.display = 'none';
      }
    }

    // Update tab button styles and description
    const allBtn = document.getElementById('view-all-tx-btn');
    const revBtn = document.getElementById('view-review-tx-btn');
    const modeDescEl = document.getElementById('view-mode-description');
    if (allBtn && revBtn) {
      if (this.currentView === 'review') {
        allBtn.className = 'btn btn-sm btn-secondary';
        revBtn.className = 'btn btn-sm btn-primary';
        if (modeDescEl) modeDescEl.textContent = `Review Inbox: ${reviewQueue.length} transaction(s) requiring review or action.`;
      } else {
        allBtn.className = 'btn btn-sm btn-primary';
        revBtn.className = 'btn btn-sm btn-secondary';
        if (modeDescEl) modeDescEl.textContent = 'Showing all historical ledger transactions.';
      }
    }

    let transactions = this.currentView === 'review' ? [...reviewQueue] : [...allTxs];

    if (this.filterType !== 'all') {
      transactions = transactions.filter(tx => tx.type === this.filterType);
    }

    if (this.filterCategory !== 'all') {
      transactions = transactions.filter(tx => tx.category === this.filterCategory);
    }

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      transactions = transactions.filter(tx =>
        (tx.description || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q)
      );
    }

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

    const totalItems = transactions.length;
    const totalPages = Math.ceil(totalItems / this.pageSize) || 1;
    this.currentPage = Math.min(this.currentPage, totalPages);

    const startIndex = (this.currentPage - 1) * this.pageSize;
    const paginatedItems = transactions.slice(startIndex, startIndex + this.pageSize);

    if (paginatedItems.length === 0) {
      const emptyMsg = this.currentView === 'review'
        ? 'No transactions require review at this time. All entries are categorized and approved!'
        : 'No transaction records found matching your filters.';
      container.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-8 text-muted">
            ${emptyMsg}
          </td>
        </tr>
      `;
      const pageLabel = document.getElementById('pagination-info');
      if (pageLabel) {
        pageLabel.textContent = `Page 1 of 1 (0 total records)`;
      }
      return;
    }

    const currency = state.settings.currency || 'USD';
    const privacy = state.settings.privacyMode;

    let html = '';
    paginatedItems.forEach(tx => {
      const isIncome = tx.type === 'income';
      const amountStr = privacy ? '••••••' : CurrencyUtil.format(tx.amount, currency);
      const sign = isIncome ? '+' : (tx.type === 'transfer' ? '⇄' : '-');
      const escapedDesc = FormatUtil.escapeHTML(tx.description);
      const escapedCategory = FormatUtil.escapeHTML(tx.category);
      const accountLabel = FormatUtil.escapeHTML(tx.account || tx.accountId || 'Checking');

      if (this.currentView === 'review') {
        let flagBadge = '<span class="badge badge-warning">Needs Review</span>';
        if (tx.flagReason === 'potential_duplicate') {
          flagBadge = '<span class="badge badge-danger">Duplicate Candidate</span>';
        } else if (tx.flagReason === 'uncategorized') {
          flagBadge = '<span class="badge badge-warning">Uncategorized</span>';
        } else if (tx.flagReason === 'suspicious_activity') {
          flagBadge = '<span class="badge badge-brand">Suspicious</span>';
        } else if (tx.flagReason === 'rule_flagged') {
          flagBadge = '<span class="badge badge-neutral">Rule Flagged</span>';
        }

        let actionButtons = '';
        if (tx.flagReason === 'potential_duplicate') {
          const primId = tx.duplicateMatch?.primaryId || '';
          actionButtons = `
            <button class="btn btn-primary btn-xs" data-action="open-resolve-duplicate" data-id="${tx.id}" data-primary-id="${primId}">Resolve</button>
          `;
        } else {
          actionButtons = `
            <button class="btn btn-primary btn-xs" data-action="categorize-review-tx" data-id="${tx.id}">Categorize</button>
            <button class="btn btn-ghost btn-xs" data-action="approve-review-tx" data-id="${tx.id}" title="Approve Transaction">Approve</button>
          `;
        }

        html += `
          <tr data-action="view-transaction-detail" data-id="${tx.id}" style="cursor: pointer;">
            <td class="font-medium">${FormatUtil.escapeHTML(tx.date)}</td>
            <td>
              <div class="font-medium text-primary">${escapedDesc}</div>
              <div class="text-xs text-muted">${accountLabel} &bull; ${FormatUtil.escapeHTML(tx.flagDetails || '')}</div>
            </td>
            <td>${flagBadge}</td>
            <td><span class="badge badge-subtle">${FormatUtil.escapeHTML(tx.reviewStatus || 'needs_review')}</span></td>
            <td class="text-right font-bold ${isIncome ? 'text-success' : 'text-primary'}">
              ${sign} ${amountStr}
            </td>
            <td class="text-right">
              <div class="flex justify-end gap-1">
                ${actionButtons}
              </div>
            </td>
          </tr>
        `;
      } else {
        const badgeClass = isIncome ? 'badge-success' : 'badge-neutral';
        html += `
          <tr data-action="view-transaction-detail" data-id="${tx.id}" style="cursor: pointer;">
            <td class="font-medium">${FormatUtil.escapeHTML(tx.date)}</td>
            <td>
              <div class="font-medium text-primary">${escapedDesc}</div>
              <div class="text-xs text-muted">${accountLabel}</div>
            </td>
            <td><span class="badge ${badgeClass}">${escapedCategory}</span></td>
            <td><span class="badge badge-subtle">${FormatUtil.escapeHTML(tx.status || 'cleared')}</span></td>
            <td class="text-right font-bold ${isIncome ? 'text-success' : 'text-primary'}">
              ${sign} ${amountStr}
            </td>
            <td class="text-right">
              <div class="flex justify-end gap-1">
                <button class="btn btn-ghost btn-xs" data-action="edit-transaction-record" data-id="${tx.id}" title="Edit record">Edit</button>
                <button class="btn btn-ghost btn-sm" data-action="delete-transaction-record" data-id="${tx.id}" title="Delete record">&times;</button>
              </div>
            </td>
          </tr>
        `;
      }
    });

    container.innerHTML = html;

    const pageLabel = document.getElementById('pagination-info');
    if (pageLabel) {
      pageLabel.textContent = `Page ${this.currentPage} of ${totalPages} (${totalItems} total records)`;
    }
  }

  static switchView(view) {
    this.currentView = view || 'all';
    this.currentPage = 1;
    this.render();
  }

  static async approveTransaction(id) {
    const res = await store.editTransactionAsync(id, {
      reviewStatus: 'approved',
      flagReason: null
    });
    if (res && res.success) {
      Toast.show({
        type: 'success',
        title: 'Transaction Approved',
        message: 'Transaction marked approved in ledger.'
      });
    } else {
      Toast.show({
        type: 'error',
        title: 'Approval Failed',
        message: res?.error || 'Failed to approve transaction.'
      });
    }
  }

  static openResolveDuplicateModal(duplicateId, primaryId) {
    const state = store.getState();
    const dupTx = (state.transactions || []).find(t => t.id === duplicateId);
    const primTx = (state.transactions || []).find(t => t.id === primaryId);
    if (!dupTx) return;

    Modal.openCustom('Resolve Duplicate Transaction', `
      <div class="mb-4">
        <p class="text-sm mb-3">The following transactions appear to be potential duplicates:</p>
        <div class="card p-3 mb-2 bg-subtle">
          <div class="text-xs font-bold text-muted mb-1">Primary Transaction</div>
          <div class="flex justify-between font-medium">
            <span>${FormatUtil.escapeHTML(primTx ? primTx.description : 'Primary Record')} (${FormatUtil.escapeHTML(primTx ? primTx.date : '')})</span>
            <span>$${primTx ? Number(primTx.amount).toFixed(2) : '0.00'}</span>
          </div>
        </div>
        <div class="card p-3 mb-3 bg-subtle border-warning">
          <div class="text-xs font-bold text-warning mb-1">Candidate Duplicate</div>
          <div class="flex justify-between font-medium">
            <span>${FormatUtil.escapeHTML(dupTx.description)} (${FormatUtil.escapeHTML(dupTx.date)})</span>
            <span>$${Number(dupTx.amount).toFixed(2)}</span>
          </div>
        </div>
        <div class="text-xs text-muted mb-4">
          Choose how you wish to resolve this duplicate:
        </div>
        <div class="flex-col gap-2">
          <button class="btn btn-secondary w-full text-left p-3 mb-2" id="btn-resolve-keep-both">
            <strong>1. Keep Both:</strong> Confirm both transactions are legitimate separate events and approve them.
          </button>
          <button class="btn btn-secondary w-full text-left p-3 mb-2" id="btn-resolve-exclude">
            <strong>2. Exclude Duplicate:</strong> Mark candidate duplicate as excluded via an immutable journal reversal.
          </button>
          <button class="btn btn-secondary w-full text-left p-3 mb-2" id="btn-resolve-merge">
            <strong>3. Merge Details:</strong> Transfer tags and notes into primary record and exclude duplicate via reversal.
          </button>
        </div>
      </div>
      <div id="resolve-dup-error" class="text-xs text-danger mb-3" style="display: none;"></div>
      <div class="flex justify-end">
        <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
      </div>
    `, (modalEl) => {
      const errEl = modalEl.querySelector('#resolve-dup-error');
      const handleResolution = async (resolutionType) => {
        const res = await ReviewManager.resolveDuplicate(duplicateId, primaryId, resolutionType, store);
        if (res && res.success) {
          Modal.closeCustom();
          Toast.show({
            type: 'success',
            title: 'Duplicate Resolved',
            message: res.message
          });
        } else {
          const errMsg = res?.error || 'Failed to resolve duplicate.';
          if (errEl) {
            errEl.textContent = errMsg;
            errEl.style.display = 'block';
          }
        }
      };

      modalEl.querySelector('#btn-resolve-keep-both')?.addEventListener('click', () => handleResolution('keep_both'));
      modalEl.querySelector('#btn-resolve-exclude')?.addEventListener('click', () => handleResolution('exclude'));
      modalEl.querySelector('#btn-resolve-merge')?.addEventListener('click', () => handleResolution('merge'));
    });
  }

  static openCategorizeModal(id) {
    const tx = (store.getState().transactions || []).find(t => t.id === id);
    if (!tx) return;

    Modal.openCustom('Categorize & Review Transaction', `
      <form id="categorize-review-form">
        <div class="card p-3 mb-3 bg-subtle">
          <div class="flex justify-between font-medium mb-1">
            <span>${FormatUtil.escapeHTML(tx.description)}</span>
            <span>$${Number(tx.amount).toFixed(2)}</span>
          </div>
          <div class="text-xs text-muted">${FormatUtil.escapeHTML(tx.date)} &bull; ${FormatUtil.escapeHTML(tx.account || 'Checking')}</div>
        </div>
        <div class="form-group mb-3">
          <label class="form-label">Category</label>
          <select id="cat-review-select" class="form-control form-select" required>
            <option value="Groceries" ${tx.category === 'Groceries' ? 'selected' : ''}>Groceries</option>
            <option value="Dining & Social" ${tx.category === 'Dining & Social' ? 'selected' : ''}>Dining & Social</option>
            <option value="Housing & Rent" ${tx.category === 'Housing & Rent' ? 'selected' : ''}>Housing & Rent</option>
            <option value="Utilities" ${tx.category === 'Utilities' ? 'selected' : ''}>Utilities</option>
            <option value="Infrastructure" ${tx.category === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
            <option value="Software & Hardware" ${tx.category === 'Software & Hardware' ? 'selected' : ''}>Software & Hardware</option>
            <option value="Transportation" ${tx.category === 'Transportation' ? 'selected' : ''}>Transportation</option>
            <option value="Entertainment" ${tx.category === 'Entertainment' ? 'selected' : ''}>Entertainment</option>
            <option value="Income" ${tx.category === 'Income' ? 'selected' : ''}>Income</option>
            <option value="General" ${tx.category === 'General' ? 'selected' : ''}>General</option>
          </select>
        </div>
        <div class="form-group mb-4">
          <label class="flex items-center gap-2 cursor-pointer text-sm">
            <input type="checkbox" id="cat-save-as-rule" checked>
            <span>Always categorize "<strong>${FormatUtil.escapeHTML(tx.description)}</strong>" as this category (Save as Rule)</span>
          </label>
        </div>
        <div id="cat-review-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="cat-review-submit-btn" class="btn btn-primary btn-sm">Confirm & Approve</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#categorize-review-form');
      const errEl = modalEl.querySelector('#cat-review-error');
      const submitBtn = modalEl.querySelector('#cat-review-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const selectedCategory = modalEl.querySelector('#cat-review-select').value;
          const saveAsRule = modalEl.querySelector('#cat-save-as-rule').checked;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const editRes = await store.editTransactionAsync(id, {
            category: selectedCategory,
            reviewStatus: 'approved',
            flagReason: null
          });

          if (editRes && editRes.success) {
            if (saveAsRule) {
              await store.addRuleAsync({
                name: `Auto-categorize ${tx.description}`,
                priority: 10,
                conditions: [{ field: 'description', operator: 'contains', value: tx.description }],
                actions: [{ type: 'set_category', value: selectedCategory }]
              });
            }
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Transaction Categorized',
              message: `Updated category to "${selectedCategory}" and marked approved.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = editRes?.error || 'Failed to update transaction category.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
          }
        });
      }
    });
  }

  static _buildAccountOptions(selectedIdOrName = '') {
    const accounts = store.getState().accounts || [];
    if (accounts.length === 0) {
      return '<option value="Primary Checking">Primary Checking</option>';
    }
    return accounts.map((a, idx) => {
      const isSelected = selectedIdOrName
        ? (a.id === selectedIdOrName || a.name === selectedIdOrName)
        : (a.isPrimary || idx === 0);
      return `<option value="${FormatUtil.escapeHTML(a.id)}" ${isSelected ? 'selected' : ''}>${FormatUtil.escapeHTML(a.name)}</option>`;
    }).join('');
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
              <option value="refund">Refund</option>
              <option value="transfer">Transfer</option>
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
              <option value="Transfer">Transfer</option>
              <option value="General">General</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Date</label>
            <input type="date" id="tx-date" class="form-control" value="${new Date().toISOString().split('T')[0]}" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Account</label>
            <select id="tx-account" class="form-control form-select">
              ${this._buildAccountOptions()}
            </select>
          </div>
          <div class="form-group" id="tx-dest-group" style="display: none;">
            <label class="form-label">Destination Account</label>
            <select id="tx-destination-account" class="form-control form-select">
              ${this._buildAccountOptions()}
            </select>
          </div>
        </div>
        <div id="tx-form-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="tx-submit-btn" class="btn btn-primary btn-sm">Save Transaction</button>
        </div>
      </form>
    `;

    Modal.openCustom('Record New Transaction', modalContent, (modalEl) => {
      const form = modalEl.querySelector('#add-transaction-form');
      const typeSelect = modalEl.querySelector('#tx-type');
      const destGroup = modalEl.querySelector('#tx-dest-group');
      const errEl = modalEl.querySelector('#tx-form-error');
      const submitBtn = modalEl.querySelector('#tx-submit-btn');

      if (typeSelect && destGroup) {
        typeSelect.addEventListener('change', () => {
          destGroup.style.display = typeSelect.value === 'transfer' ? 'block' : 'none';
        });
      }

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const description = modalEl.querySelector('#tx-description').value;
          const type = modalEl.querySelector('#tx-type').value;
          const amount = parseFloat(modalEl.querySelector('#tx-amount').value);
          const category = modalEl.querySelector('#tx-category').value;
          const date = modalEl.querySelector('#tx-date').value;
          const accountId = modalEl.querySelector('#tx-account')?.value || null;
          const destinationAccountId = type === 'transfer' ? (modalEl.querySelector('#tx-destination-account')?.value || null) : null;
          const matchedAcc = (store.getState().accounts || []).find(a => a.id === accountId);
          const matchedDest = destinationAccountId ? (store.getState().accounts || []).find(a => a.id === destinationAccountId) : null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.addTransactionAsync({
            description,
            type,
            amount,
            category,
            date,
            accountId,
            account: matchedAcc ? matchedAcc.name : 'Primary Checking',
            destinationAccountId,
            destinationAccount: matchedDest ? matchedDest.name : null
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Transaction Saved',
              message: `Committed ${type} of $${amount.toFixed(2)} to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to save transaction to IndexedDB.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Persistence Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static openEditModal(id) {
    const tx = (store.getState().transactions || []).find(t => t.id === id);
    if (!tx) return;

    const modalContent = `
      <form id="edit-transaction-form">
        <div class="form-group mb-3">
          <label class="form-label">Description</label>
          <input type="text" id="edit-tx-description" class="form-control" value="${FormatUtil.escapeHTML(tx.description)}" required>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Type</label>
            <select id="edit-tx-type" class="form-control form-select">
              <option value="expense" ${tx.type === 'expense' ? 'selected' : ''}>Expense</option>
              <option value="income" ${tx.type === 'income' ? 'selected' : ''}>Income</option>
              <option value="refund" ${tx.type === 'refund' ? 'selected' : ''}>Refund</option>
              <option value="transfer" ${tx.type === 'transfer' ? 'selected' : ''}>Transfer</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Amount</label>
            <input type="number" step="0.01" id="edit-tx-amount" class="form-control" value="${Number(tx.amount)}" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <input type="text" id="edit-tx-category" class="form-control" value="${FormatUtil.escapeHTML(tx.category)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Date</label>
            <input type="date" id="edit-tx-date" class="form-control" value="${FormatUtil.escapeHTML(tx.date)}" required>
          </div>
        </div>
        <div id="edit-tx-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="edit-tx-submit-btn" class="btn btn-primary btn-sm">Update Transaction</button>
        </div>
      </form>
    `;

    Modal.openCustom('Edit Transaction', modalContent, (modalEl) => {
      const form = modalEl.querySelector('#edit-transaction-form');
      const errEl = modalEl.querySelector('#edit-tx-error');
      const submitBtn = modalEl.querySelector('#edit-tx-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const description = modalEl.querySelector('#edit-tx-description').value;
          const type = modalEl.querySelector('#edit-tx-type').value;
          const amount = parseFloat(modalEl.querySelector('#edit-tx-amount').value);
          const category = modalEl.querySelector('#edit-tx-category').value;
          const date = modalEl.querySelector('#edit-tx-date').value;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.editTransactionAsync(id, {
            description,
            type,
            amount,
            category,
            date
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Transaction Updated',
              message: `Committed changes for "${description}" to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to update transaction in IndexedDB.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Update Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static promptDelete(id) {
    const tx = store.getState().transactions.find(t => t.id === id);
    if (!tx) return;

    Modal.openCustom('Confirm Delete Record', `
      <p class="text-sm mb-4">Are you sure you want to delete <strong>${FormatUtil.escapeHTML(tx.description)}</strong> ($${Number(tx.amount).toFixed(2)})?</p>
      <div id="delete-tx-error" class="text-xs text-danger mb-3" style="display: none;"></div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
        <button id="confirm-delete-btn" class="btn btn-primary btn-sm" style="background: var(--color-danger);">Delete Record</button>
      </div>
    `, (modalEl) => {
      const confirmBtn = modalEl.querySelector('#confirm-delete-btn');
      const errEl = modalEl.querySelector('#delete-tx-error');
      if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
          confirmBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.deleteTransactionAsync(id);
          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'warning',
              title: 'Transaction Deleted',
              message: 'Transaction permanently deleted from IndexedDB.'
            });
          } else {
            confirmBtn.disabled = false;
            const errMsg = result?.error || 'Failed to delete transaction from IndexedDB.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Delete Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }
}
