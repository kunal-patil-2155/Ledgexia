/**
 * Ledgexia Accounts & Portfolio Feature Controller
 * Manages connected financial institutions, asset vs liability classification, and account CRUD.
 */

import { store } from '../core/state.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { Toast } from '../components/toast.js';

export class AccountsFeature {
  static init() {
    this.activeFilter = 'all';

    this.render();
    this.bindForm();

    store.subscribe(() => {
      this.render();
    });
  }

  static setFilter(filter) {
    this.activeFilter = filter;
    this.render();
  }

  static render() {
    const container = document.getElementById('accounts-list-container');
    if (!container) return;

    const state = store.getState();
    const accounts = state.accounts || [];
    const currency = state.settings?.currency || 'USD';
    const privacy = Boolean(state.settings?.privacyMode);

    // Compute Metrics
    let totalAssets = 0;
    let totalLiabilities = 0;

    accounts.forEach(a => {
      const b = parseFloat(a.balance) || 0;
      if (a.type === 'credit' || a.type === 'loan') {
        totalLiabilities += b;
      } else {
        totalAssets += b;
      }
    });

    const netWorth = totalAssets - totalLiabilities;

    // Update Metric Elements
    const assetsEl = document.getElementById('account-metric-assets');
    if (assetsEl) assetsEl.textContent = privacy ? '••••••' : CurrencyUtil.format(totalAssets, currency);

    const liabEl = document.getElementById('account-metric-liabilities');
    if (liabEl) liabEl.textContent = privacy ? '••••••' : CurrencyUtil.format(totalLiabilities, currency);

    const nwEl = document.getElementById('account-metric-networth');
    if (nwEl) nwEl.textContent = privacy ? '••••••' : CurrencyUtil.format(netWorth, currency);

    const countEl = document.getElementById('account-metric-count');
    if (countEl) countEl.textContent = accounts.length;

    // Filter accounts
    const filtered = accounts.filter(a => {
      const isLiab = a.type === 'credit' || a.type === 'loan';
      if (this.activeFilter === 'asset') return !isLiab;
      if (this.activeFilter === 'liability') return isLiab;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="col-span-full py-12 text-center text-muted">
          <svg width="40" height="40" class="mx-auto mb-2 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/></svg>
          <p>No accounts found matching the current filter.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(acc => {
      const isLiability = acc.type === 'credit' || acc.type === 'loan';
      const bal = parseFloat(acc.balance) || 0;
      const typeLabel = FormatUtil.capitalize(acc.type || 'Checking');

      return `
        <div class="card account-card ${isLiability ? 'liability' : ''}" data-account-id="${acc.id}">
          <div class="card-header flex justify-between items-start mb-2">
            <div>
              <h3 class="card-title text-base">${FormatUtil.escapeHTML(acc.name)}</h3>
              <p class="card-subtitle text-xs text-muted">${FormatUtil.escapeHTML(acc.institution || 'Bank')} • ${FormatUtil.escapeHTML(acc.accountNumber || '•••• 0000')}</p>
            </div>
            <span class="badge ${isLiability ? 'badge-danger' : 'badge-brand'}">${typeLabel}</span>
          </div>

          <div class="my-4">
            <span class="text-xs text-secondary">${isLiability ? 'Outstanding Balance' : 'Available Balance'}</span>
            <div class="text-2xl font-bold tabular-nums mt-1 ${isLiability ? 'text-danger' : 'text-success'}">
              ${privacy ? '••••••' : CurrencyUtil.format(bal, currency)}
            </div>
          </div>

          <div class="account-actions pt-3 border-t border-subtle flex justify-end gap-2">
            <button class="btn btn-ghost btn-xs" data-action="edit-account" data-id="${acc.id}">Edit</button>
            <button class="btn btn-ghost btn-xs text-danger" data-action="delete-account" data-id="${acc.id}">Disconnect</button>
          </div>
        </div>
      `;
    }).join('');
  }

  static bindForm() {
    const form = document.getElementById('account-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('account-id')?.value;
      const name = document.getElementById('account-name')?.value.trim();
      const type = document.getElementById('account-type')?.value;
      const balance = parseFloat(document.getElementById('account-balance')?.value) || 0;
      const mask = document.getElementById('account-mask')?.value.trim();
      const submitBtn = document.getElementById('save-account-btn');

      if (!name) {
        Toast.show({ type: 'warning', title: 'Input Required', message: 'Please enter an account name.' });
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      const result = id
        ? await store.editAccountAsync(id, { name, type, balance, accountNumber: mask ? `•••• ${mask}` : undefined })
        : await store.addAccountAsync({ name, type, balance, mask });
      if (submitBtn) submitBtn.disabled = false;

      if (result && result.success) {
        form.reset();
        const modal = document.getElementById('account-modal');
        if (modal && typeof modal.close === 'function') {
          modal.close();
        }
        Toast.show({
          type: 'success',
          title: id ? 'Account Updated' : 'Account Connected',
          message: `Committed "${name}" to IndexedDB.`
        });
      } else {
        Toast.show({
          type: 'error',
          title: 'Account Save Failed',
          message: result?.error || 'Failed to persist account to IndexedDB.'
        });
      }
    });
  }

  static openAddModal() {
    const form = document.getElementById('account-form');
    if (form) form.reset();
    const idInput = document.getElementById('account-id');
    if (idInput) idInput.value = '';
    const title = document.getElementById('account-modal-title');
    if (title) title.textContent = 'Add Account';

    const modal = document.getElementById('account-modal');
    if (modal && typeof modal.showModal === 'function') {
      modal.showModal();
    }
  }

  static openEditModal(id) {
    const acc = (store.getState().accounts || []).find(a => a.id === id);
    if (!acc) return;

    const idInput = document.getElementById('account-id');
    if (idInput) idInput.value = acc.id;
    const nameInput = document.getElementById('account-name');
    if (nameInput) nameInput.value = acc.name || '';
    const typeInput = document.getElementById('account-type');
    if (typeInput) typeInput.value = acc.type || 'checking';
    const balInput = document.getElementById('account-balance');
    if (balInput) balInput.value = acc.balance || 0;
    const title = document.getElementById('account-modal-title');
    if (title) title.textContent = 'Edit Account';

    const modal = document.getElementById('account-modal');
    if (modal && typeof modal.showModal === 'function') {
      modal.showModal();
    }
  }
}
