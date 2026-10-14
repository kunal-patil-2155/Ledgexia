/**
 * Ledgexia Budgets Feature Engine
 * Handles Category Budget CRUD, Utilization Calculation, Alert Thresholds & State Sync.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';

export class BudgetsFeature {
  static init() {
    this.render();
    store.subscribe(() => this.render());
  }

  static render() {
    const container = document.getElementById('budgets-grid-container') || document.querySelector('.budgets-grid');
    if (!container) return;

    const state = store.getState();
    const budgets = state.budgets || [];
    const transactions = state.transactions || [];
    const currency = state.settings.currency || 'USD';

    if (budgets.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted">
          No active budgets created. Click "+ Create Budget" to set category limits.
        </div>
      `;
      return;
    }

    let html = '';
    budgets.forEach(bgt => {
      // Calculate spent amount from transactions
      const categorySpent = transactions
        .filter(tx => tx.type === 'expense' && (tx.category === bgt.category || tx.category.includes(bgt.category.split(' ')[0])))
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

      const allocated = Number(bgt.allocated || bgt.limit || 500);
      const spent = Math.max(categorySpent, Number(bgt.spent || 0));
      const percentage = Math.min(100, Math.round((spent / allocated) * 100));
      const remaining = Math.max(0, allocated - spent);

      let statusBadge = `<span class="badge badge-success">Normal</span>`;
      let progressClass = 'progress-bar-success';

      if (percentage >= 100) {
        statusBadge = `<span class="badge badge-danger">Exceeded</span>`;
        progressClass = 'progress-bar-danger';
      } else if (percentage >= 80) {
        statusBadge = `<span class="badge badge-warning">Warning</span>`;
        progressClass = 'progress-bar-warning';
      }

      html += `
        <div class="card budget-card mb-4" data-id="${bgt.id}">
          <div class="card-header flex justify-between items-center mb-3">
            <div>
              <h3 class="card-title text-base font-bold">${bgt.category}</h3>
              <span class="text-xs text-muted">Monthly Limit</span>
            </div>
            <div class="flex items-center gap-2">
              ${statusBadge}
              <button class="btn btn-ghost btn-sm" data-action="delete-budget-record" data-id="${bgt.id}" title="Delete Budget">&times;</button>
            </div>
          </div>

          <div class="budget-metrics flex justify-between text-sm mb-2">
            <div>Spent: <span class="font-bold text-primary">${CurrencyUtil.format(spent, currency)}</span></div>
            <div>Limit: <span class="font-bold text-secondary">${CurrencyUtil.format(allocated, currency)}</span></div>
          </div>

          <div class="progress-track mb-3" style="background: var(--bg-tertiary); height: 8px; border-radius: 4px; overflow: hidden;">
            <div class="progress-fill ${progressClass}" style="width: ${percentage}%; height: 100%; transition: width 0.3s ease;"></div>
          </div>

          <div class="flex justify-between items-center text-xs text-muted">
            <span>Remaining: ${CurrencyUtil.format(remaining, currency)}</span>
            <button class="btn btn-ghost btn-sm" data-action="edit-budget" data-id="${bgt.id}">Edit Limit</button>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  }

  static openCreateModal() {
    Modal.openCustom('Create Budget Limit', `
      <form id="create-budget-form">
        <div class="form-group mb-3">
          <label class="form-label">Category Name</label>
          <select id="bgt-category" class="form-control form-select">
            <option value="Housing & Rent">Housing & Rent</option>
            <option value="Groceries">Groceries</option>
            <option value="Dining & Social">Dining & Social</option>
            <option value="Software & Hardware">Software & Hardware</option>
            <option value="Utilities">Utilities</option>
            <option value="Transportation">Transportation</option>
            <option value="General">General</option>
          </select>
        </div>
        <div class="form-group mb-4">
          <label class="form-label">Monthly Allocated Limit</label>
          <input type="number" step="10" id="bgt-limit" class="form-control" placeholder="1000" required>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Create Budget</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#create-budget-form');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const category = modalEl.querySelector('#bgt-category').value;
          const limit = parseFloat(modalEl.querySelector('#bgt-limit').value);

          store.addBudget({ category, limit });
          Modal.closeCustom();
          Toast.show({
            type: 'success',
            title: 'Budget Created',
            message: `Set ${category} monthly limit to $${limit}.`
          });
        });
      }
    });
  }

  static openEditModal(id) {
    const bgt = store.getState().budgets.find(b => b.id === id);
    if (!bgt) return;

    Modal.openCustom(`Edit Budget: ${bgt.category}`, `
      <form id="edit-budget-form">
        <div class="form-group mb-4">
          <label class="form-label">Monthly Allocated Limit</label>
          <input type="number" step="10" id="bgt-limit" class="form-control" value="${bgt.allocated || bgt.limit || 500}" required>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Update Limit</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#edit-budget-form');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const limit = parseFloat(modalEl.querySelector('#bgt-limit').value);
          store.editBudget(id, { limit, allocated: limit });
          Modal.closeCustom();
          Toast.show({
            type: 'info',
            title: 'Limit Updated',
            message: `Updated limit for ${bgt.category} to $${limit}.`
          });
        });
      }
    });
  }
}
