/**
 * Ledgexia Goals Feature Engine
 * Handles Savings Goal Vault CRUD, Milestone Progress Tracking & Transfers.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';

export class GoalsFeature {
  static init() {
    this.render();
    store.subscribe(() => this.render());
  }

  static render() {
    const container = document.getElementById('goals-grid-container') || document.querySelector('.goals-grid');
    if (!container) return;

    const state = store.getState();
    const goals = state.goals || [];
    const currency = state.settings.currency || 'USD';

    if (goals.length === 0) {
      container.innerHTML = `
        <div class="card p-6 text-center text-muted">
          No savings goals configured. Click "+ Add Goal" to set a target wealth vault.
        </div>
      `;
      return;
    }

    let html = '';
    goals.forEach(gol => {
      const target = Number(gol.targetAmount) || 1000;
      const current = Number(gol.currentAmount) || 0;
      const percentage = Math.min(100, Math.round((current / target) * 100));
      const isComplete = percentage >= 100;

      html += `
        <div class="card goal-card mb-4" data-id="${gol.id}">
          <div class="card-header flex justify-between items-center mb-3">
            <div>
              <h3 class="card-title text-base font-bold">${gol.title}</h3>
              <span class="text-xs text-muted">Target Date: ${gol.targetDate || '2026-12-31'}</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="badge ${isComplete ? 'badge-success' : 'badge-brand'}">${percentage}%</span>
              <button class="btn btn-ghost btn-sm" data-action="delete-goal-record" data-id="${gol.id}" title="Delete Goal">&times;</button>
            </div>
          </div>

          <div class="goal-metrics flex justify-between text-sm mb-2">
            <div>Saved: <span class="font-bold text-success">${CurrencyUtil.format(current, currency)}</span></div>
            <div>Target: <span class="font-bold text-primary">${CurrencyUtil.format(target, currency)}</span></div>
          </div>

          <div class="progress-track mb-3" style="background: var(--bg-tertiary); height: 8px; border-radius: 4px; overflow: hidden;">
            <div class="progress-fill ${isComplete ? 'progress-bar-success' : 'progress-bar-brand'}" style="width: ${percentage}%; height: 100%; transition: width 0.3s ease;"></div>
          </div>

          <div class="flex justify-between items-center text-xs text-muted">
            <span>Category: ${gol.category || 'Savings'}</span>
            <button class="btn btn-primary btn-sm" data-action="contribute-goal" data-id="${gol.id}">Transfer Funds</button>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  }

  static openCreateModal() {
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
        <div class="grid-two-col mb-4">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="gol-category" class="form-control form-select">
              <option value="Emergency Fund">Emergency Fund</option>
              <option value="Real Estate">Real Estate</option>
              <option value="Travel">Travel & Leisure</option>
              <option value="Investment">Investment</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Target Date</label>
            <input type="date" id="gol-date" class="form-control" value="2026-12-31" required>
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

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.addGoalAsync({ title, targetAmount, currentAmount, category, targetDate });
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

  static openContributeModal(id) {
    const goal = store.getState().goals.find(g => g.id === id);
    if (!goal) return;

    Modal.openCustom(`Contribute to: ${goal.title}`, `
      <form id="contribute-goal-form">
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
          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const result = await store.contributeGoalAsync(id, amount);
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
}
