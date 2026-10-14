/**
 * Ledgexia Universal Search Palette Component
 */

import { store } from '../core/state.js';
import { Modal } from './modal.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';

export class SearchPalette {
  static init() {
    const searchModal = Modal.ensureModalMarkup('search-modal');
    if (!searchModal) return;

    const searchInput = document.getElementById('global-search-input');
    const searchClearBtn = document.getElementById('global-search-clear-btn');
    const searchResultsContainer = document.getElementById('global-search-results');

    if (searchInput && !searchInput.dataset.bound) {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', (e) => {
        const query = e.target.value.trim().toLowerCase();
        if (searchClearBtn) {
          searchClearBtn.style.display = query ? 'block' : 'none';
        }
        this.renderResults(query, searchResultsContainer);
      });
    }

    if (searchClearBtn && searchInput && !searchClearBtn.dataset.bound) {
      searchClearBtn.dataset.bound = 'true';
      searchClearBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchClearBtn.style.display = 'none';
        this.renderResults('', searchResultsContainer);
        searchInput.focus();
      });
    }
  }

  static open() {
    this.init();
    Modal.open('search-modal');
    const searchInput = document.getElementById('global-search-input');
    const searchResultsContainer = document.getElementById('global-search-results');
    if (searchInput) {
      searchInput.value = '';
      setTimeout(() => searchInput.focus(), 50);
    }
    this.renderResults('', searchResultsContainer);
  }

  static renderResults(query, container) {
    if (!container) return;

    const state = store.getState();
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];
    const budgets = state.budgets || [];
    const goals = state.goals || [];

    if (!query) {
      container.innerHTML = `
        <div class="empty-state py-6">
          <div class="empty-state-icon" style="width: 40px; height: 40px; margin-bottom: 0.5rem;">
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 0 0114 0z"/></svg>
          </div>
          <div class="empty-state-title text-sm">Type to search financial records</div>
          <div class="empty-state-description text-xs">Search transactions, merchants, accounts, budgets, and savings goals.</div>
        </div>
      `;
      return;
    }

    const matchedTx = transactions.filter(t => 
      (t.description && t.description.toLowerCase().includes(query)) ||
      (t.category && t.category.toLowerCase().includes(query)) ||
      (t.amount && t.amount.toString().includes(query))
    );

    const matchedAccounts = accounts.filter(a =>
      (a.name && a.name.toLowerCase().includes(query)) ||
      (a.institution && a.institution.toLowerCase().includes(query)) ||
      (a.type && a.type.toLowerCase().includes(query))
    );

    const matchedBudgets = budgets.filter(b =>
      b.category && b.category.toLowerCase().includes(query)
    );

    const matchedGoals = goals.filter(g =>
      (g.title && g.title.toLowerCase().includes(query)) ||
      (g.category && g.category.toLowerCase().includes(query))
    );

    const totalMatches = matchedTx.length + matchedAccounts.length + matchedBudgets.length + matchedGoals.length;

    if (totalMatches === 0) {
      container.innerHTML = `
        <div class="empty-state py-6">
          <div class="empty-state-title text-sm">No matching records found</div>
          <div class="empty-state-description text-xs">No transactions, accounts, or budgets match "${FormatUtil.escapeHTML(query)}".</div>
        </div>
      `;
      return;
    }

    let html = '<div class="flex-col gap-3 py-2">';

    if (matchedAccounts.length) {
      html += `<div class="text-xs font-semibold text-muted uppercase tracking-wider">Accounts (${matchedAccounts.length})</div>`;
      matchedAccounts.forEach(acc => {
        html += `
          <div class="p-3 bg-surface-elevated rounded-md flex justify-between items-center">
            <div>
              <div class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(acc.name)}</div>
              <div class="text-xs text-muted">${FormatUtil.escapeHTML(acc.institution || '')} • ${FormatUtil.escapeHTML(acc.type || '')}</div>
            </div>
            <div class="font-mono font-semibold text-sm">${CurrencyUtil.format(acc.balance, acc.currency)}</div>
          </div>
        `;
      });
    }

    if (matchedTx.length) {
      html += `<div class="text-xs font-semibold text-muted uppercase tracking-wider mt-2">Transactions (${matchedTx.length})</div>`;
      matchedTx.forEach(tx => {
        html += `
          <div class="p-3 bg-surface-elevated rounded-md flex justify-between items-center">
            <div>
              <div class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(tx.description)}</div>
              <div class="text-xs text-muted">${FormatUtil.escapeHTML(tx.date || '')} • ${FormatUtil.escapeHTML(tx.category || '')}</div>
            </div>
            <div class="font-mono font-semibold text-sm ${tx.type === 'income' ? 'text-success' : 'text-primary'}">
              ${tx.type === 'income' ? '+' : '-'}${CurrencyUtil.format(tx.amount)}
            </div>
          </div>
        `;
      });
    }

    if (matchedBudgets.length) {
      html += `<div class="text-xs font-semibold text-muted uppercase tracking-wider mt-2">Budgets (${matchedBudgets.length})</div>`;
      matchedBudgets.forEach(bgt => {
        html += `
          <div class="p-3 bg-surface-elevated rounded-md flex justify-between items-center">
            <div>
              <div class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(bgt.category)}</div>
              <div class="text-xs text-muted">Allocated: ${CurrencyUtil.format(bgt.allocated)}</div>
            </div>
            <div class="font-mono text-sm">${CurrencyUtil.format(bgt.spent)} spent</div>
          </div>
        `;
      });
    }

    if (matchedGoals.length) {
      html += `<div class="text-xs font-semibold text-muted uppercase tracking-wider mt-2">Goals (${matchedGoals.length})</div>`;
      matchedGoals.forEach(gol => {
        html += `
          <div class="p-3 bg-surface-elevated rounded-md flex justify-between items-center">
            <div>
              <div class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(gol.title)}</div>
              <div class="text-xs text-muted">Target: ${CurrencyUtil.format(gol.targetAmount)}</div>
            </div>
            <div class="font-mono text-sm">${CurrencyUtil.format(gol.currentAmount)} saved</div>
          </div>
        `;
      });
    }

    html += '</div>';
    container.innerHTML = html;
  }
}
