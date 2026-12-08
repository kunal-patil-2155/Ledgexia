/**
 * Ledgexia Recurring Obligations Feature Controller
 * Tracks subscriptions, recurring utility bills, and fixed commitments with normalized monthly projections.
 */

import { store } from '../core/state.js';
import { idbEngine } from '../data/indexeddb.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { Toast } from '../components/toast.js';

export class RecurringFeature {
  static init() {
    this.activeFilter = 'all';
    this._executions = [];

    this.refreshExecutions();
    this.render();
    this.populateAccountsDropdown();
    this.bindForm();

    store.subscribe(() => {
      this.refreshExecutions();
      this.render();
      this.populateAccountsDropdown();
    });
  }

  static async refreshExecutions() {
    try {
      if (idbEngine.isAvailable()) {
        this._executions = await idbEngine.getAll('recurring_executions');
      }
    } catch {}
  }

  static setFilter(filter) {
    this.activeFilter = filter;
    this.render();
  }

  static populateAccountsDropdown() {
    const select = document.getElementById('recurring-account');
    if (!select) return;

    const accounts = store.getState().accounts || [];
    select.innerHTML = accounts.map(a => `
      <option value="${a.id}">${FormatUtil.escapeHTML(a.name)} (${FormatUtil.capitalize(a.type)})</option>
    `).join('');
  }

  static render() {
    const tbody = document.getElementById('recurring-list-tbody');
    if (!tbody) return;

    const state = store.getState();
    const recurring = state.recurring || [];
    const accounts = state.accounts || [];
    const currency = state.settings?.currency || 'USD';
    const privacy = Boolean(state.settings?.privacyMode);

    // Compute Metrics
    let monthlyCommitted = 0;
    let upcomingDue = 0;
    const now = new Date();

    recurring.forEach(r => {
      if (r.status === 'paused') return;
      const amt = parseFloat(r.amount) || 0;
      if (r.type === 'income') return;

      // Cadence normalization
      let monthlyMultiplier = 1;
      if (r.frequency === 'yearly') monthlyMultiplier = 1 / 12;
      else if (r.frequency === 'weekly') monthlyMultiplier = 4.33;
      else if (r.frequency === 'biweekly') monthlyMultiplier = 2.16;
      else if (r.frequency === 'quarterly') monthlyMultiplier = 1 / 3;

      monthlyCommitted += (amt * monthlyMultiplier);

      // Check next due in 7 days
      if (r.nextDate) {
        const dueDate = new Date(r.nextDate);
        const daysDiff = (dueDate - now) / (1000 * 60 * 60 * 24);
        if (daysDiff >= 0 && daysDiff <= 7) {
          upcomingDue += amt;
        }
      }
    });

    const annualCommitted = monthlyCommitted * 12;

    // Update Metric Elements
    const monthlyEl = document.getElementById('recurring-monthly-total');
    if (monthlyEl) monthlyEl.textContent = privacy ? '••••••' : CurrencyUtil.format(monthlyCommitted, currency);

    const annualEl = document.getElementById('recurring-annual-total');
    if (annualEl) annualEl.textContent = privacy ? '••••••' : CurrencyUtil.format(annualCommitted, currency);

    const upcomingEl = document.getElementById('recurring-upcoming-due');
    if (upcomingEl) upcomingEl.textContent = privacy ? '••••••' : CurrencyUtil.format(upcomingDue, currency);

    const countEl = document.getElementById('recurring-count');
    if (countEl) countEl.textContent = recurring.length;

    // Filter Items
    const filtered = recurring.filter(r => {
      if (this.activeFilter === 'subscription') return r.type === 'subscription';
      if (this.activeFilter === 'bill') return r.type === 'bill';
      if (this.activeFilter === 'income') return r.type === 'income';
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-8">No recurring schedules found matching filter.</td></tr>`;
      return;
    }

    const todayStr = new Date().toISOString().split('T')[0];
    tbody.innerHTML = filtered.map(r => {
      const amt = parseFloat(r.amount) || 0;
      const isPaused = r.status === 'paused';
      const isCancelled = r.status === 'cancelled';
      const isDue = r.status === 'active' && r.nextDate && r.nextDate <= todayStr;
      const isIncome = r.type === 'income';
      const acc = accounts.find(a => a.id === r.accountId);
      const accName = acc ? acc.name : 'Primary Account';
      const execs = (this._executions || []).filter(e => e.recurringId === r.id);
      const latestExec = execs.sort((a, b) => (b.lastAttemptAt || '').localeCompare(a.lastAttemptAt || ''))[0];
      const completedCount = execs.filter(e => e.status === 'completed').length;
      const isProcessing = latestExec?.status === 'processing';
      const isFailed = latestExec?.status === 'failed';
      const statusBadge = isCancelled
        ? '<span class="badge badge-danger">Cancelled</span>'
        : isPaused
          ? '<span class="badge badge-neutral">Paused</span>'
          : isProcessing
            ? '<span class="badge badge-info">Processing</span>'
            : isFailed
              ? `<span class="badge badge-danger" title="${FormatUtil.escapeHTML(latestExec.failureReason || 'Execution failed')}">Failed</span>`
              : isDue
                ? '<span class="badge badge-warning">Due</span>'
                : '<span class="badge badge-success">Scheduled</span>';
      const execMeta = completedCount > 0
        ? `<div class="text-xs text-muted">${completedCount} completed</div>`
        : isFailed
          ? `<div class="text-xs text-danger">${FormatUtil.escapeHTML(latestExec.failureReason || 'Failed')}</div>`
          : '';

      return `
        <tr data-recurring-id="${r.id}" class="${(isPaused || isCancelled) ? 'opacity-50' : ''}">
          <td>
            <div class="font-medium text-primary text-sm">${FormatUtil.escapeHTML(r.name)}</div>
            <div class="text-xs text-muted">${FormatUtil.capitalize(r.type || 'subscription')}</div>
          </td>
          <td><span class="badge badge-subtle">${FormatUtil.escapeHTML(r.category || 'General')}</span></td>
          <td class="text-xs font-semibold uppercase text-secondary">${FormatUtil.escapeHTML(r.frequency || 'Monthly')}</td>
          <td class="font-bold tabular-nums text-sm ${isIncome ? 'text-success' : 'text-primary'}">
            ${privacy ? '••••••' : (isIncome ? '+' : '-') + CurrencyUtil.format(amt, currency)}
          </td>
          <td class="text-xs text-muted tabular-nums">${FormatUtil.escapeHTML(r.nextDate || '—')}</td>
          <td class="text-xs text-secondary">${FormatUtil.escapeHTML(accName)}</td>
          <td>
            ${statusBadge}
            ${execMeta}
          </td>
          <td class="text-right">
            <div class="flex justify-end gap-1">
              ${(r.status === 'active' && r.nextDate) ? `<button class="btn btn-primary btn-xs" data-action="execute-recurring-occurrence" data-id="${r.id}" data-date="${FormatUtil.escapeHTML(r.nextDate)}" title="${isFailed ? 'Retry failed occurrence' : 'Execute occurrence'}">${isFailed ? 'Retry' : 'Execute'}</button>` : ''}
              ${!isCancelled ? `<button class="btn btn-ghost btn-xs" data-action="toggle-recurring" data-id="${r.id}" title="${isPaused ? 'Resume schedule' : 'Pause schedule'}">${isPaused ? 'Resume' : 'Pause'}</button>` : ''}
              <button class="btn btn-ghost btn-xs" data-action="edit-recurring" data-id="${r.id}">Edit</button>
              ${!isCancelled ? `<button class="btn btn-ghost btn-xs text-warning" data-action="cancel-recurring" data-id="${r.id}">Cancel</button>` : ''}
              <button class="btn btn-ghost btn-xs text-danger" data-action="delete-recurring" data-id="${r.id}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  static bindForm() {
    const form = document.getElementById('recurring-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('recurring-id')?.value;
      const name = document.getElementById('recurring-name')?.value.trim();
      const amount = parseFloat(document.getElementById('recurring-amount')?.value) || 0;
      const type = document.getElementById('recurring-type')?.value;
      const frequency = document.getElementById('recurring-frequency')?.value;
      const nextDate = document.getElementById('recurring-next-date')?.value;
      const category = document.getElementById('recurring-category')?.value;
      const accountId = document.getElementById('recurring-account')?.value;
      const submitBtn = document.getElementById('save-recurring-btn');

      if (!name) {
        Toast.show({ type: 'warning', title: 'Input Required', message: 'Please enter a name.' });
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      const result = id
        ? await store.editRecurringAsync(id, { name, amount, type, frequency, nextDate, category, accountId })
        : await store.addRecurringAsync({ name, amount, type, frequency, nextDate, category, accountId });
      if (submitBtn) submitBtn.disabled = false;

      if (result && result.success) {
        form.reset();
        const modal = document.getElementById('recurring-modal');
        if (modal && typeof modal.close === 'function') {
          modal.close();
        }
        Toast.show({
          type: 'success',
          title: id ? 'Obligation Updated' : 'Recurring Schedule Added',
          message: `Committed "${name}" to IndexedDB.`
        });
      } else {
        Toast.show({
          type: 'error',
          title: 'Save Failed',
          message: result?.error || 'Failed to save recurring obligation to IndexedDB.'
        });
      }
    });
  }

  static openAddModal() {
    const form = document.getElementById('recurring-form');
    if (form) form.reset();
    const idInput = document.getElementById('recurring-id');
    if (idInput) idInput.value = '';
    const dateInput = document.getElementById('recurring-next-date');
    if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];
    const title = document.getElementById('recurring-modal-title');
    if (title) title.textContent = 'Add Subscription / Obligation';

    const modal = document.getElementById('recurring-modal');
    if (modal && typeof modal.showModal === 'function') {
      modal.showModal();
    }
  }

  static openEditModal(id) {
    const item = (store.getState().recurring || []).find(r => r.id === id);
    if (!item) return;

    const idInput = document.getElementById('recurring-id');
    if (idInput) idInput.value = item.id;
    const nameInput = document.getElementById('recurring-name');
    if (nameInput) nameInput.value = item.name || '';
    const amtInput = document.getElementById('recurring-amount');
    if (amtInput) amtInput.value = item.amount || 0;
    const typeInput = document.getElementById('recurring-type');
    if (typeInput) typeInput.value = item.type || 'subscription';
    const freqInput = document.getElementById('recurring-frequency');
    if (freqInput) freqInput.value = item.frequency || 'monthly';
    const dateInput = document.getElementById('recurring-next-date');
    if (dateInput) dateInput.value = item.nextDate || '';
    const catInput = document.getElementById('recurring-category');
    if (catInput) catInput.value = item.category || 'Entertainment';
    const accInput = document.getElementById('recurring-account');
    if (accInput) accInput.value = item.accountId || '';

    const title = document.getElementById('recurring-modal-title');
    if (title) title.textContent = 'Edit Subscription / Obligation';

    const modal = document.getElementById('recurring-modal');
    if (modal && typeof modal.showModal === 'function') {
      modal.showModal();
    }
  }
}
