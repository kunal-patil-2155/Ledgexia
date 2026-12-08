/**
 * Ledgexia Budgets Feature Engine
 * Handles Category Budget CRUD, Period-Bounded Utilization, Rollover Policies,
 * Spending Pace Analytics, Multi-Currency, Goal Linkage & State Sync.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { BudgetCalculator } from './budgets/budget-calculator.js';

export class BudgetsFeature {
  static init() {
    this.selectedPeriod = '2026-08';
    this.filterStatus = 'all';

    // Hook period selector event if already present in DOM
    const periodSelect = document.querySelector('[data-action="budget-period-select"]');
    if (periodSelect && periodSelect.value) {
      this.selectedPeriod = periodSelect.value;
      periodSelect.addEventListener('change', (e) => {
        this.selectedPeriod = e.target.value;
        this.render();
      });
    }

    const filterSelect = document.querySelector('[data-action="filter-budget"]');
    if (filterSelect && filterSelect.value) {
      this.filterStatus = filterSelect.value;
      filterSelect.addEventListener('change', (e) => {
        this.filterStatus = e.target.value;
        this.render();
      });
    }

    this.render();
    store.subscribe(() => this.render());
  }

  static onPeriodChange(period) {
    if (period) {
      this.selectedPeriod = period;
      this.render();
    }
  }

  static render() {
    const container = document.getElementById('budgets-grid-container') || document.querySelector('.budgets-grid');
    if (!container) return;

    // Sync active period from dropdown if available
    const periodSelect = document.querySelector('[data-action="budget-period-select"]');
    if (periodSelect && periodSelect.value) {
      this.selectedPeriod = periodSelect.value;
    }

    const filterSelect = document.querySelector('[data-action="filter-budget"]');
    if (filterSelect && filterSelect.value) {
      this.filterStatus = filterSelect.value;
    }

    const state = store.getState();
    const budgets = state.budgets || [];
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];
    const goals = state.goals || [];
    const defaultCurrency = state.settings?.currency || 'USD';

    if (budgets.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted" style="grid-column: 1 / -1;">
          No active budgets created. Click "+ Create Budget" to set category limits.
        </div>
      `;
      return;
    }

    // Map metrics for each budget
    let budgetMetrics = budgets.map(bgt => {
      // Use budget's designated period or active period context
      const metrics = BudgetCalculator.computeBudgetMetrics(
        bgt,
        budgets,
        transactions,
        accounts,
        defaultCurrency
      );
      return { bgt, metrics };
    });

    // Apply status filter if set
    if (this.filterStatus !== 'all') {
      budgetMetrics = budgetMetrics.filter(item => item.metrics.status === this.filterStatus);
    }

    if (budgetMetrics.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted" style="grid-column: 1 / -1;">
          No budgets found matching the filter "${FormatUtil.escapeHTML(this.filterStatus)}".
        </div>
      `;
      return;
    }

    let html = '';
    budgetMetrics.forEach(({ bgt, metrics }) => {
      const currency = metrics.currency;
      const spent = metrics.spent;
      const allocated = metrics.effectiveAllocated;
      const remaining = metrics.remaining;
      const percentage = metrics.percentage;
      const isExceeded = metrics.status === 'exceeded';

      // Rollover badge display if rollover applied
      let rolloverBadge = '';
      if (metrics.rolloverAmount !== 0) {
        const sign = metrics.rolloverAmount > 0 ? '+' : '';
        const rollType = metrics.rolloverAmount > 0 ? 'Surplus' : 'Deficit';
        const rollBadgeClass = metrics.rolloverAmount > 0 ? 'badge-success' : 'badge-warning';
        rolloverBadge = `
          <span class="badge ${rollBadgeClass} text-xs" title="Rollover ${rollType} from previous period: Base ${CurrencyUtil.format(metrics.baseAllocated, currency)}">
            Rollover: ${sign}${CurrencyUtil.format(metrics.rolloverAmount, currency)}
          </span>
        `;
      }

      // Goal link badge if linked
      let goalBadge = '';
      if (bgt.goalId) {
        const linkedGoal = goals.find(g => g.id === bgt.goalId);
        if (linkedGoal) {
          goalBadge = `
            <div class="mt-1 text-xs text-brand flex items-center gap-1" title="Budget allocation feeds goal: ${FormatUtil.escapeHTML(linkedGoal.title)}">
              <span>🎯 Linked Goal: <strong>${FormatUtil.escapeHTML(linkedGoal.title)}</strong></span>
            </div>
          `;
        }
      }

      // Overspending or remaining label
      const remainingLabel = isExceeded
        ? `<span class="text-danger font-bold">Over budget by: ${CurrencyUtil.format(metrics.overspendAmount, currency)}</span>`
        : `<span>Remaining: ${CurrencyUtil.format(remaining, currency)}</span>`;

      // Spending pace indicator
      let paceInfo = '';
      if (metrics.range.isCurrent) {
        paceInfo = `
          <div class="spending-pace-info text-xs text-muted mb-2 flex justify-between">
            <span>Daily Avg: <strong>${CurrencyUtil.format(metrics.averageDaily, currency)}/day</strong></span>
            <span>Forecast: <strong>${CurrencyUtil.format(metrics.projectedEndSpend, currency)}</strong></span>
          </div>
        `;
      }

      html += `
        <div class="card budget-card mb-4" data-id="${bgt.id}">
          <div class="card-header flex justify-between items-center mb-3">
            <div>
              <div class="flex items-center gap-2">
                <h3 class="card-title text-base font-bold">${FormatUtil.escapeHTML(bgt.category)}</h3>
                ${rolloverBadge}
              </div>
              <span class="text-xs text-muted">${FormatUtil.escapeHTML(metrics.range.label)}</span>
              ${goalBadge}
            </div>
            <div class="flex items-center gap-2">
              <span class="badge ${metrics.badgeClass}">${FormatUtil.escapeHTML(metrics.statusLabel)}</span>
              <button class="btn btn-ghost btn-sm" data-action="delete-budget-record" data-id="${bgt.id}" title="Delete Budget">&times;</button>
            </div>
          </div>

          <div class="budget-metrics flex justify-between text-sm mb-2">
            <div>Spent: <span class="font-bold text-primary">${CurrencyUtil.format(spent, currency)}</span></div>
            <div>Limit: <span class="font-bold text-secondary">${CurrencyUtil.format(allocated, currency)}</span></div>
          </div>

          <div class="progress-track mb-2" style="background: var(--bg-tertiary); height: 8px; border-radius: 4px; overflow: hidden; position: relative;">
            <div class="progress-fill ${metrics.progressClass}" style="width: ${percentage}%; height: 100%; transition: width 0.3s ease;"></div>
          </div>

          ${paceInfo}

          <div class="flex justify-between items-center text-xs text-muted mt-2 pt-2 border-t border-subtle">
            ${remainingLabel}
            <div class="flex gap-2">
              <button class="btn btn-ghost btn-xs" data-action="view-budget-detail" data-id="${bgt.id}">Details</button>
              <button class="btn btn-ghost btn-xs" data-action="edit-budget" data-id="${bgt.id}">Edit Limit</button>
            </div>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  }

  static openCreateModal() {
    const state = store.getState();
    const goals = state.goals || [];
    const currency = state.settings?.currency || 'USD';

    let goalOptions = '<option value="">None (Independent Budget)</option>';
    goals.forEach(g => {
      goalOptions += `<option value="${FormatUtil.escapeHTML(g.id)}">${FormatUtil.escapeHTML(g.title)} ($${g.targetAmount})</option>`;
    });

    Modal.openCustom('Create Category Budget Limit', `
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
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Allocated Limit</label>
            <input type="number" step="10" id="bgt-limit" class="form-control" placeholder="1000" required>
          </div>
          <div class="form-group">
            <label class="form-label">Currency</label>
            <select id="bgt-currency" class="form-control form-select">
              <option value="${currency}" selected>${currency} (Default)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="JPY">JPY (¥)</option>
              <option value="INR">INR (₹)</option>
            </select>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Period Cadence</label>
            <select id="bgt-period-type" class="form-control form-select">
              <option value="monthly" selected>Monthly</option>
              <option value="weekly">Weekly</option>
              <option value="quarterly">Quarterly</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>
          <div class="form-group" id="bgt-period-input-group">
            <label class="form-label">Period Identifier</label>
            <input type="text" id="bgt-period" class="form-control" value="${this.selectedPeriod || '2026-08'}" placeholder="e.g. 2026-08 or 2026-Q3">
          </div>
        </div>
        <div class="grid-two-col mb-3" id="bgt-custom-dates-group" style="display: none;">
          <div class="form-group">
            <label class="form-label">Start Date</label>
            <input type="date" id="bgt-start-date" class="form-control" value="2026-08-01">
          </div>
          <div class="form-group">
            <label class="form-label">End Date</label>
            <input type="date" id="bgt-end-date" class="form-control" value="2026-08-31">
          </div>
        </div>
        <div class="grid-two-col mb-4">
          <div class="form-group">
            <label class="form-label">Rollover Policy</label>
            <select id="bgt-rollover-policy" class="form-control form-select">
              <option value="none" selected>No Rollover (Reset Periodically)</option>
              <option value="surplus">Carry Forward Surplus (+ Savings)</option>
              <option value="deficit">Carry Forward Deficit (- Overspend)</option>
              <option value="both">Carry Forward Both (Net Balance)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Link to Savings Goal</label>
            <select id="bgt-goal-id" class="form-control form-select">
              ${goalOptions}
            </select>
          </div>
        </div>
        <div id="bgt-create-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="bgt-create-submit-btn" class="btn btn-primary btn-sm">Create Budget</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#create-budget-form');
      const errEl = modalEl.querySelector('#bgt-create-error');
      const submitBtn = modalEl.querySelector('#bgt-create-submit-btn');
      const periodTypeSelect = modalEl.querySelector('#bgt-period-type');
      const customDatesGroup = modalEl.querySelector('#bgt-custom-dates-group');
      const periodInput = modalEl.querySelector('#bgt-period');

      if (periodTypeSelect && customDatesGroup && periodInput) {
        periodTypeSelect.addEventListener('change', () => {
          if (periodTypeSelect.value === 'custom') {
            customDatesGroup.style.display = 'grid';
            periodInput.value = 'custom';
          } else {
            customDatesGroup.style.display = 'none';
            if (periodTypeSelect.value === 'quarterly') periodInput.value = '2026-Q3';
            else if (periodTypeSelect.value === 'weekly') periodInput.value = '2026-W34';
            else periodInput.value = '2026-08';
          }
        });
      }

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const category = modalEl.querySelector('#bgt-category').value;
          const limit = parseFloat(modalEl.querySelector('#bgt-limit').value);
          const periodType = modalEl.querySelector('#bgt-period-type').value;
          const period = modalEl.querySelector('#bgt-period').value.trim() || '2026-08';
          const rolloverPolicy = modalEl.querySelector('#bgt-rollover-policy').value;
          const bgtCurrency = modalEl.querySelector('#bgt-currency').value;
          const goalId = modalEl.querySelector('#bgt-goal-id').value || null;
          const startDate = periodType === 'custom' ? modalEl.querySelector('#bgt-start-date').value : null;
          const endDate = periodType === 'custom' ? modalEl.querySelector('#bgt-end-date').value : null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.addBudgetAsync({
            category,
            limit,
            allocated: limit,
            periodType,
            period,
            rolloverPolicy,
            currency: bgtCurrency,
            goalId,
            startDate,
            endDate
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Budget Created',
              message: `Committed ${category} budget (${bgtCurrency} ${limit}) to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to save budget to IndexedDB.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Budget Save Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static openEditModal(id) {
    const state = store.getState();
    const bgt = (state.budgets || []).find(b => b.id === id);
    if (!bgt) return;

    const goals = state.goals || [];
    let goalOptions = '<option value="">None (Independent Budget)</option>';
    goals.forEach(g => {
      const isSel = bgt.goalId === g.id ? 'selected' : '';
      goalOptions += `<option value="${FormatUtil.escapeHTML(g.id)}" ${isSel}>${FormatUtil.escapeHTML(g.title)} ($${g.targetAmount})</option>`;
    });

    Modal.openCustom(`Edit Budget: ${FormatUtil.escapeHTML(bgt.category)}`, `
      <form id="edit-budget-form">
        <div class="form-group mb-3">
          <label class="form-label">Allocated Limit</label>
          <input type="number" step="10" id="bgt-limit" class="form-control" value="${bgt.allocated || bgt.limit || 500}" required>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Rollover Policy</label>
            <select id="bgt-rollover-policy" class="form-control form-select">
              <option value="none" ${bgt.rolloverPolicy === 'none' ? 'selected' : ''}>No Rollover</option>
              <option value="surplus" ${bgt.rolloverPolicy === 'surplus' ? 'selected' : ''}>Carry Forward Surplus</option>
              <option value="deficit" ${bgt.rolloverPolicy === 'deficit' ? 'selected' : ''}>Carry Forward Deficit</option>
              <option value="both" ${bgt.rolloverPolicy === 'both' ? 'selected' : ''}>Carry Forward Both</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Link to Savings Goal</label>
            <select id="bgt-goal-id" class="form-control form-select">
              ${goalOptions}
            </select>
          </div>
        </div>
        <div id="bgt-edit-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="bgt-edit-submit-btn" class="btn btn-primary btn-sm">Update Budget</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#edit-budget-form');
      const errEl = modalEl.querySelector('#bgt-edit-error');
      const submitBtn = modalEl.querySelector('#bgt-edit-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const limit = parseFloat(modalEl.querySelector('#bgt-limit').value);
          const rolloverPolicy = modalEl.querySelector('#bgt-rollover-policy').value;
          const goalId = modalEl.querySelector('#bgt-goal-id').value || null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.editBudgetAsync(id, {
            limit,
            allocated: limit,
            rolloverPolicy,
            goalId
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'info',
              title: 'Limit Updated',
              message: `Committed updated limit for ${bgt.category} ($${limit}) to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to update budget in IndexedDB.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Budget Update Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static openHistoricalComparisonModal() {
    const state = store.getState();
    const budgets = state.budgets || [];
    const transactions = state.transactions || [];
    const currency = state.settings?.currency || 'USD';

    const testPeriods = ['2026-08', '2026-07', '2026-06'];
    let rowsHtml = '';

    budgets.forEach(bgt => {
      rowsHtml += `<tr><td colspan="4" class="font-bold bg-subtle py-1 px-2">${FormatUtil.escapeHTML(bgt.category)}</td></tr>`;
      testPeriods.forEach(p => {
        const range = BudgetCalculator.parsePeriod(p, 'monthly');
        const spent = BudgetCalculator.calculateSpent(bgt, transactions, state.accounts, currency, range);
        const limit = Number(bgt.allocated || bgt.limit || 500);
        const diff = limit - spent;
        const diffColor = diff >= 0 ? 'text-success' : 'text-danger';

        rowsHtml += `
          <tr>
            <td class="py-1 px-3 text-xs">${FormatUtil.escapeHTML(range.label)}</td>
            <td class="py-1 px-3 text-xs">${CurrencyUtil.format(limit, currency)}</td>
            <td class="py-1 px-3 text-xs font-medium">${CurrencyUtil.format(spent, currency)}</td>
            <td class="py-1 px-3 text-xs font-bold ${diffColor}">${diff >= 0 ? '+' : ''}${CurrencyUtil.format(diff, currency)}</td>
          </tr>
        `;
      });
    });

    Modal.openCustom('Historical Budget Performance', `
      <div class="table-container mb-4">
        <table class="data-table text-sm">
          <thead>
            <tr>
              <th>Period</th>
              <th>Budget Limit</th>
              <th>Actual Spent</th>
              <th>Net Variance</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="4" class="text-center text-muted py-4">No budget records found.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="flex justify-end">
        <button class="btn btn-secondary btn-sm" data-modal-close>Close</button>
      </div>
    `);
  }
}
