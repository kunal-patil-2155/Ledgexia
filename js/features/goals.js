/**
 * Ledgexia Goals Feature Engine
 * Handles Savings Goal Vault CRUD, Milestone Progress Tracking, Contribution Planning,
 * Pause/Resume Lifecycle, Contribution History & Budget Linkage.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { GoalCalculator } from './goals/goal-calculator.js';

export class GoalsFeature {
  static init() {
    this.filterStatus = 'all';

    const filterSelect = document.querySelector('[data-action="goal-filter"]');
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

  static render() {
    const container = document.getElementById('goals-grid-container') || document.querySelector('.goals-grid');
    if (!container) return;

    const filterSelect = document.querySelector('[data-action="goal-filter"]');
    if (filterSelect && filterSelect.value) {
      this.filterStatus = filterSelect.value;
    }

    const state = store.getState();
    const allGoals = state.goals || [];
    const currency = state.settings?.currency || 'USD';

    if (allGoals.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted" style="grid-column: 1 / -1;">
          No savings goals configured. Click "+ Add New Goal" to set a target wealth vault.
        </div>
      `;
      return;
    }

    let goals = [...allGoals];
    if (this.filterStatus !== 'all') {
      goals = goals.filter(gol => {
        const isComplete = (Number(gol.currentAmount) || 0) >= (Number(gol.targetAmount) || 1000);
        const isPaused = gol.status === 'paused';
        const isActive = !isPaused && !isComplete;

        if (this.filterStatus === 'active') return isActive;
        if (this.filterStatus === 'completed') return isComplete;
        if (this.filterStatus === 'paused') return isPaused;
        return true;
      });
    }

    if (goals.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted" style="grid-column: 1 / -1;">
          No goal vaults found matching the filter "${FormatUtil.escapeHTML(this.filterStatus)}".
        </div>
      `;
      return;
    }

    let html = '';
    goals.forEach(gol => {
      const plan = GoalCalculator.calculatePlanning(gol);
      const isComplete = plan.isComplete;
      const isPaused = gol.status === 'paused';

      let statusBadge = `<span class="badge badge-brand">Active</span>`;
      if (isComplete) {
        statusBadge = `<span class="badge badge-success">Completed</span>`;
      } else if (isPaused) {
        statusBadge = `<span class="badge badge-warning">Paused</span>`;
      }

      // Milestones display
      const achievedMilestones = gol.achievedMilestones || GoalCalculator.getAchievedMilestones(plan.percentage);
      const milestonesBadge = achievedMilestones.length > 0
        ? `<span class="badge badge-subtle text-xs" title="Milestones reached: ${achievedMilestones.join(', ')}">🏆 ${achievedMilestones.join(', ')}</span>`
        : '';

      // Linked budget category badge
      let linkedBudgetBadge = '';
      if (gol.linkedBudgetCategory) {
        linkedBudgetBadge = `
          <div class="mt-1 text-xs text-brand flex items-center gap-1" title="Linked to budget: ${FormatUtil.escapeHTML(gol.linkedBudgetCategory)}">
            <span>📊 Linked Budget: <strong>${FormatUtil.escapeHTML(gol.linkedBudgetCategory)}</strong></span>
          </div>
        `;
      }

      const pauseBtnLabel = isPaused ? 'Resume' : 'Pause';

      html += `
        <div class="card goal-card mb-4" data-id="${gol.id}">
          <div class="card-header flex justify-between items-center mb-3">
            <div>
              <div class="flex items-center gap-2">
                <h3 class="card-title text-base font-bold">${FormatUtil.escapeHTML(gol.title)}</h3>
                ${statusBadge}
              </div>
              <span class="text-xs text-muted">Target Date: ${FormatUtil.escapeHTML(gol.targetDate || '2026-12-31')}</span>
              ${linkedBudgetBadge}
            </div>
            <div class="flex items-center gap-2">
              <span class="badge ${isComplete ? 'badge-success' : 'badge-brand'} font-bold">${plan.percentage}%</span>
              <button class="btn btn-ghost btn-sm" data-action="delete-goal-record" data-id="${gol.id}" title="Delete Goal">&times;</button>
            </div>
          </div>

          <div class="goal-metrics flex justify-between text-sm mb-2">
            <div>Saved: <span class="font-bold text-success">${CurrencyUtil.format(plan.currentAmount, currency)}</span></div>
            <div>Target: <span class="font-bold text-primary">${CurrencyUtil.format(plan.targetAmount, currency)}</span></div>
          </div>

          <div class="progress-track mb-2" style="background: var(--bg-tertiary); height: 8px; border-radius: 4px; overflow: hidden; position: relative;">
            <div class="progress-fill ${isComplete ? 'progress-bar-success' : (isPaused ? 'progress-bar-warning' : 'progress-bar-brand')}" style="width: ${plan.percentage}%; height: 100%; transition: width 0.3s ease;"></div>
          </div>

          <div class="goal-plan-info text-xs text-muted mb-3 flex justify-between items-center">
            <span>${FormatUtil.escapeHTML(plan.planSummary)}</span>
            ${milestonesBadge}
          </div>

          <div class="flex justify-between items-center text-xs text-muted pt-2 border-t border-subtle">
            <div class="flex gap-2">
              <button class="btn btn-ghost btn-xs" data-action="view-goal-contributions" data-id="${gol.id}" title="View contribution log">History (${(gol.contributions || []).length})</button>
              <button class="btn btn-ghost btn-xs" data-action="edit-goal" data-id="${gol.id}">Edit</button>
              ${!isComplete ? `<button class="btn btn-ghost btn-xs" data-action="toggle-goal-status" data-id="${gol.id}">${pauseBtnLabel}</button>` : ''}
            </div>
            ${!isComplete && !isPaused ? `<button class="btn btn-primary btn-sm" data-action="contribute-goal" data-id="${gol.id}">Transfer Funds</button>` : ''}
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  }

  static openCreateModal() {
    const state = store.getState();
    const budgets = state.budgets || [];

    let budgetOptions = '<option value="">None (Independent Goal)</option>';
    budgets.forEach(b => {
      budgetOptions += `<option value="${FormatUtil.escapeHTML(b.category)}">${FormatUtil.escapeHTML(b.category)} (Budget: $${b.limit || b.allocated || 0})</option>`;
    });

    Modal.openCustom('Create Savings Goal Vault', `
      <form id="create-goal-form">
        <div class="form-group mb-3">
          <label class="form-label">Goal Title</label>
          <input type="text" id="gol-title" class="form-control" placeholder="e.g. Vacation Fund" required>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Target Amount</label>
            <input type="number" step="50" id="gol-target" class="form-control" placeholder="5000" required>
          </div>
          <div class="form-group">
            <label class="form-label">Initial Balance</label>
            <input type="number" step="10" id="gol-current" class="form-control" value="0">
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="gol-category" class="form-control form-select">
              <option value="Emergency Fund">Emergency Fund</option>
              <option value="Real Estate">Real Estate</option>
              <option value="Travel">Travel & Leisure</option>
              <option value="Investment">Investment</option>
              <option value="Education">Education</option>
              <option value="General Savings">General Savings</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Target Date</label>
            <input type="date" id="gol-date" class="form-control" value="2026-12-31" required>
          </div>
        </div>
        <div class="grid-two-col mb-4">
          <div class="form-group">
            <label class="form-label">Contribution Frequency</label>
            <select id="gol-frequency" class="form-control form-select">
              <option value="monthly" selected>Monthly Plan</option>
              <option value="weekly">Weekly Plan</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Link to Budget Category</label>
            <select id="gol-budget-link" class="form-control form-select">
              ${budgetOptions}
            </select>
          </div>
        </div>
        <div id="gol-create-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="gol-create-submit-btn" class="btn btn-primary btn-sm">Create Goal Vault</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#create-goal-form');
      const errEl = modalEl.querySelector('#gol-create-error');
      const submitBtn = modalEl.querySelector('#gol-create-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = modalEl.querySelector('#gol-title').value;
          const targetAmount = parseFloat(modalEl.querySelector('#gol-target').value);
          const currentAmount = parseFloat(modalEl.querySelector('#gol-current').value || 0);
          const category = modalEl.querySelector('#gol-category').value;
          const targetDate = modalEl.querySelector('#gol-date').value;
          const frequency = modalEl.querySelector('#gol-frequency').value;
          const linkedBudgetCategory = modalEl.querySelector('#gol-budget-link').value || null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.addGoalAsync({
            title,
            targetAmount,
            currentAmount,
            category,
            targetDate,
            frequency,
            linkedBudgetCategory,
            status: currentAmount >= targetAmount ? 'completed' : 'active'
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Goal Vault Created',
              message: `Committed goal vault "${title}" ($${targetAmount}) to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to persist goal vault.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Goal Save Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static openEditModal(id) {
    const goal = (store.getState().goals || []).find(g => g.id === id);
    if (!goal) return;

    const state = store.getState();
    const budgets = state.budgets || [];

    let budgetOptions = '<option value="">None (Independent Goal)</option>';
    budgets.forEach(b => {
      const isSel = goal.linkedBudgetCategory === b.category ? 'selected' : '';
      budgetOptions += `<option value="${FormatUtil.escapeHTML(b.category)}" ${isSel}>${FormatUtil.escapeHTML(b.category)}</option>`;
    });

    Modal.openCustom(`Edit Goal: ${FormatUtil.escapeHTML(goal.title)}`, `
      <form id="edit-goal-form">
        <div class="form-group mb-3">
          <label class="form-label">Goal Title</label>
          <input type="text" id="gol-edit-title" class="form-control" value="${FormatUtil.escapeHTML(goal.title)}" required>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Target Amount</label>
            <input type="number" step="50" id="gol-edit-target" class="form-control" value="${goal.targetAmount}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Target Date</label>
            <input type="date" id="gol-edit-date" class="form-control" value="${goal.targetDate || '2026-12-31'}" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="gol-edit-category" class="form-control form-select">
              <option value="Emergency Fund" ${goal.category === 'Emergency Fund' ? 'selected' : ''}>Emergency Fund</option>
              <option value="Real Estate" ${goal.category === 'Real Estate' ? 'selected' : ''}>Real Estate</option>
              <option value="Travel" ${goal.category === 'Travel' ? 'selected' : ''}>Travel & Leisure</option>
              <option value="Investment" ${goal.category === 'Investment' ? 'selected' : ''}>Investment</option>
              <option value="Education" ${goal.category === 'Education' ? 'selected' : ''}>Education</option>
              <option value="General Savings" ${goal.category === 'General Savings' ? 'selected' : ''}>General Savings</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Status</label>
            <select id="gol-edit-status" class="form-control form-select">
              <option value="active" ${goal.status !== 'paused' && goal.status !== 'completed' ? 'selected' : ''}>Active</option>
              <option value="paused" ${goal.status === 'paused' ? 'selected' : ''}>Paused</option>
              <option value="completed" ${goal.status === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
          </div>
        </div>
        <div class="form-group mb-4">
          <label class="form-label">Link to Budget Category</label>
          <select id="gol-edit-budget-link" class="form-control form-select">
            ${budgetOptions}
          </select>
        </div>
        <div id="gol-edit-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="gol-edit-submit-btn" class="btn btn-primary btn-sm">Update Goal</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#edit-goal-form');
      const errEl = modalEl.querySelector('#gol-edit-error');
      const submitBtn = modalEl.querySelector('#gol-edit-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = modalEl.querySelector('#gol-edit-title').value;
          const targetAmount = parseFloat(modalEl.querySelector('#gol-edit-target').value);
          const targetDate = modalEl.querySelector('#gol-edit-date').value;
          const category = modalEl.querySelector('#gol-edit-category').value;
          const status = modalEl.querySelector('#gol-edit-status').value;
          const linkedBudgetCategory = modalEl.querySelector('#gol-edit-budget-link').value || null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.editGoalAsync(id, {
            title,
            targetAmount,
            targetDate,
            category,
            status,
            linkedBudgetCategory
          });

          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'info',
              title: 'Goal Updated',
              message: `Committed updates for "${title}" to IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to update goal.';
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

  static openContributeModal(id) {
    const goal = (store.getState().goals || []).find(g => g.id === id);
    if (!goal) return;

    if (goal.status === 'paused') {
      Toast.show({
        type: 'warning',
        title: 'Goal Paused',
        message: `"${goal.title}" is currently paused. Resume it to transfer funds.`
      });
      return;
    }

    const state = store.getState();
    const accounts = (state.accounts || []).filter(a => a.type === 'checking' || a.type === 'savings' || a.isPrimary);
    let accountOptions = '';
    accounts.forEach(acc => {
      accountOptions += `<option value="${FormatUtil.escapeHTML(acc.id)}">${FormatUtil.escapeHTML(acc.name)} ($${acc.balance})</option>`;
    });

    Modal.openCustom(`Contribute to: ${FormatUtil.escapeHTML(goal.title)}`, `
      <form id="contribute-goal-form">
        <div class="form-group mb-3">
          <label class="form-label">Source Account</label>
          <select id="contrib-account" class="form-control form-select">
            ${accountOptions || '<option value="">Primary Checking</option>'}
          </select>
        </div>
        <div class="form-group mb-4">
          <label class="form-label">Contribution Amount</label>
          <input type="number" step="10" id="contrib-amount" class="form-control" placeholder="250" required>
        </div>
        <div id="gol-contrib-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="gol-contrib-submit-btn" class="btn btn-primary btn-sm">Transfer Funds</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#contribute-goal-form');
      const errEl = modalEl.querySelector('#gol-contrib-error');
      const submitBtn = modalEl.querySelector('#gol-contrib-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const amount = parseFloat(modalEl.querySelector('#contrib-amount').value);
          const accountId = modalEl.querySelector('#contrib-account').value || null;

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.contributeGoalAsync(id, amount, accountId);
          if (result && result.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Contribution Committed',
              message: `Transferred $${amount.toFixed(2)} to "${goal.title}" in IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = result?.error || 'Failed to persist goal contribution.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({
              type: 'error',
              title: 'Contribution Failed',
              message: errMsg
            });
          }
        });
      }
    });
  }

  static openContributionHistoryModal(id) {
    const goal = (store.getState().goals || []).find(g => g.id === id);
    if (!goal) return;

    const contributions = goal.contributions || [];
    const currency = store.getState().settings?.currency || 'USD';

    let rowsHtml = '';
    contributions.forEach((c, idx) => {
      rowsHtml += `
        <tr>
          <td class="py-2 px-3 text-xs">${FormatUtil.escapeHTML(c.date || '')}</td>
          <td class="py-2 px-3 text-xs font-bold text-success">+${CurrencyUtil.format(c.amount, currency)}</td>
          <td class="py-2 px-3 text-xs text-muted">${FormatUtil.escapeHTML(c.sourceAccountName || c.sourceAccountId || 'Checking')}</td>
          <td class="py-2 px-3 text-xs text-muted font-mono">${FormatUtil.escapeHTML(c.journalEntryId || 'Synced')}</td>
        </tr>
      `;
    });

    Modal.openCustom(`Contribution History: ${FormatUtil.escapeHTML(goal.title)}`, `
      <div class="mb-3 text-sm text-muted">
        Total saved in vault: <strong class="text-success">${CurrencyUtil.format(goal.currentAmount || 0, currency)}</strong> of ${CurrencyUtil.format(goal.targetAmount || 1000, currency)}
      </div>
      <div class="table-container mb-4">
        <table class="data-table text-sm">
          <thead>
            <tr>
              <th>Date</th>
              <th>Amount</th>
              <th>Source Account</th>
              <th>Journal Ref</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="4" class="text-center text-muted py-4">No contributions recorded yet. Use "Transfer Funds" to begin saving.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="flex justify-end">
        <button class="btn btn-secondary btn-sm" data-modal-close>Close</button>
      </div>
    `);
  }
}
