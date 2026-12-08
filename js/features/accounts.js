/**
 * Ledgexia Accounts & Portfolio Feature Controller
 * Manages connected financial institutions, asset vs liability classification, and account CRUD.
 */

import { store } from '../core/state.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { Toast } from '../components/toast.js';
import { formatMinorDecimal, fromMinorUnits } from '../accounting/minor-units.js';
import { computeLedgerBalancesMinor, getEffectiveJournalStatus } from '../accounting/journal-engine.js';
import { reconcileWorkspace } from '../accounting/reconciliation.js';

export class AccountsFeature {
  static init() {
    this.activeFilter = 'all';
    this.accountingTab = 'reconciliation';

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

  static setAccountingTab(tab) {
    this.accountingTab = tab || 'reconciliation';
    this.renderAccountingLedger();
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
      const b = store.getAccountDisplayBalance(a);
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
    } else {
      container.innerHTML = filtered.map(acc => {
        const isLiability = acc.type === 'credit' || acc.type === 'loan';
        const bal = store.getAccountDisplayBalance(acc);
        const typeLabel = FormatUtil.capitalize(acc.type || 'Checking');
        const accCur = acc.currency || currency;

        return `
          <div class="card account-card ${isLiability ? 'liability' : ''}" data-account-id="${acc.id}">
            <div class="card-header flex justify-between items-start mb-2">
              <div>
                <h3 class="card-title text-base">${FormatUtil.escapeHTML(acc.name)}</h3>
                <p class="card-subtitle text-xs text-muted">${FormatUtil.escapeHTML(acc.institution || 'Bank')} • ${FormatUtil.escapeHTML(acc.accountNumber || '•••• 0000')} (${FormatUtil.escapeHTML(accCur)})</p>
              </div>
              <span class="badge ${isLiability ? 'badge-danger' : 'badge-brand'}">${typeLabel}</span>
            </div>

            <div class="my-4">
              <span class="text-xs text-secondary">${isLiability ? 'Outstanding Balance' : 'Available Balance'}</span>
              <div class="text-2xl font-bold tabular-nums mt-1 ${isLiability ? 'text-danger' : 'text-success'}">
                ${privacy ? '••••••' : CurrencyUtil.format(bal, accCur)}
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

    this.renderAccountingLedger();
  }

  static renderAccountingLedger() {
    const panel = document.getElementById('accounting-ledger-panel');
    if (!panel) return;

    const state = store.getState();
    const report = state.reconciliationReport || reconcileWorkspace(state);
    const derivedOn = state.accountingConfig?.derivedBalancesEnabled === true;

    const stageBadge = document.getElementById('accounting-stage-badge');
    if (stageBadge) {
      stageBadge.textContent = derivedOn ? 'Stage 3: Derived General Ledger' : 'Stage 1: Dual-Write Shadow';
      stageBadge.className = `badge ${derivedOn ? 'badge-success' : 'badge-brand'}`;
    }

    const statusBadge = document.getElementById('reconciliation-status-badge');
    if (statusBadge) {
      statusBadge.textContent = report.overallStatus;
      statusBadge.className = `badge ${report.overallStatus === 'PASSED' ? 'badge-success' : 'badge-danger'}`;
    }

    const toggleBtn = document.getElementById('toggle-derived-balances-btn');
    if (toggleBtn) {
      toggleBtn.textContent = derivedOn ? 'Revert to Shadow Mode (Stage 1)' : 'Enable Stage 3 Derived Balances';
    }

    const warningEl = document.getElementById('accounting-integrity-warning');
    if (warningEl) {
      if (report.overallStatus === 'PASSED') {
        warningEl.style.display = 'none';
        warningEl.innerHTML = '';
      } else {
        warningEl.style.display = 'block';
        warningEl.innerHTML = `<strong>Financial Integrity Warning (${FormatUtil.escapeHTML(report.overallStatus)}):</strong> ${(report.recommendations || []).map(r => FormatUtil.escapeHTML(r)).join(' | ')}`;
      }
    }

    const privacy = Boolean(state.settings?.privacyMode);

    if (this.accountingTab === 'coa') {
      const coaList = state.chartOfAccounts || [];
      const balances = computeLedgerBalancesMinor(state.journalEntries || [], coaList);
      panel.innerHTML = `
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>COA Account</th>
                <th>Class</th>
                <th>Normal</th>
                <th>Currency</th>
                <th>Status</th>
                <th class="text-right">Ledger Balance</th>
              </tr>
            </thead>
            <tbody>
              ${coaList.map(c => {
                const b = balances.get(c.id);
                const balMinor = b ? b.netMinor : 0;
                const valStr = privacy ? '••••••' : CurrencyUtil.format(fromMinorUnits(balMinor, c.currency || 'USD'), c.currency || 'USD');
                return `
                  <tr>
                    <td class="font-mono text-xs">${FormatUtil.escapeHTML(c.code || '—')}</td>
                    <td>
                      <div class="font-medium text-sm">${FormatUtil.escapeHTML(c.name)}</div>
                      <div class="text-xs text-muted font-mono">${FormatUtil.escapeHTML(c.id)}</div>
                    </td>
                    <td><span class="badge badge-subtle">${FormatUtil.escapeHTML((c.type || '').toUpperCase())}</span></td>
                    <td class="text-xs uppercase">${FormatUtil.escapeHTML(c.normalBalance)}</td>
                    <td class="text-xs font-mono">${FormatUtil.escapeHTML(c.currency)}</td>
                    <td><span class="badge ${c.active !== false ? 'badge-success' : 'badge-neutral'}">${c.active !== false ? 'Active' : 'Inactive'}</span></td>
                    <td class="text-right font-mono font-semibold">${valStr}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    if (this.accountingTab === 'journal') {
      const entries = [...(state.journalEntries || [])].reverse();
      if (entries.length === 0) {
        panel.innerHTML = `<div class="py-6 text-center text-muted text-sm">No double-entry journal postings recorded yet.</div>`;
        return;
      }
      panel.innerHTML = `
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Entry ID</th>
                <th>Date & Type</th>
                <th>Description / Links</th>
                <th>Postings (&ge; 2 Lines)</th>
                <th>Status</th>
                <th class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${entries.slice(0, 40).map(je => {
                const effStatus = getEffectiveJournalStatus(je, state.journalEntries || []);
                const lines = Array.isArray(je.postings) ? je.postings : (je.lines || []);
                const canReverse = effStatus === 'POSTED' && je.entryType !== 'REVERSAL';
                return `
                  <tr>
                    <td class="font-mono text-xs">${FormatUtil.escapeHTML(je.id)}</td>
                    <td class="text-xs">
                      <div>${FormatUtil.escapeHTML(je.date)}</div>
                      <span class="badge badge-subtle">${FormatUtil.escapeHTML(je.entryType || 'TX')}</span>
                    </td>
                    <td>
                      <div class="text-sm font-medium">${FormatUtil.escapeHTML(je.description)}</div>
                      <div class="text-xs text-muted font-mono">
                        ${je.referenceTransactionId ? `Tx: ${FormatUtil.escapeHTML(je.referenceTransactionId)}` : ''}
                        ${je.reversalOf ? ` ReversalOf: ${FormatUtil.escapeHTML(je.reversalOf)}` : ''}
                      </div>
                    </td>
                    <td class="text-xs font-mono">
                      ${lines.map(l => `<div>${l.debitMinor > 0 ? 'DR' : 'CR'} ${FormatUtil.escapeHTML(l.coaAccountId)}: ${privacy ? '••••' : formatMinorDecimal(l.amountMinor, l.currency)} ${FormatUtil.escapeHTML(l.currency)}</div>`).join('')}
                    </td>
                    <td><span class="badge ${effStatus === 'REVERSED' ? 'badge-warning' : 'badge-success'}">${FormatUtil.escapeHTML(effStatus)}</span></td>
                    <td class="text-right">
                      ${canReverse ? `<button class="btn btn-ghost btn-xs text-warning" data-action="reverse-journal-entry" data-id="${FormatUtil.escapeHTML(je.id)}">Reverse</button>` : '<span class="text-xs text-muted">—</span>'}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    // Default tab: Reconciliation Report
    const rows = report.accounts || [];
    const tbHtml = (report.summary?.trialBalanceCurrencies || []).map(tb => `
      <span class="badge ${tb.balanced && tb.equationBalanced ? 'badge-success' : 'badge-danger'} mr-2">
        ${FormatUtil.escapeHTML(tb.currency)} Trial Balance: DR ${privacy ? '••••' : formatMinorDecimal(tb.debitMinor, tb.currency)} == CR ${privacy ? '••••' : formatMinorDecimal(tb.creditMinor, tb.currency)} (${tb.balanced ? 'Balanced' : 'IMBALANCED'})
      </span>
    `).join('');

    panel.innerHTML = `
      <div class="mb-3 flex flex-wrap gap-2 items-center justify-between text-xs">
        <div>${tbHtml || '<span class="text-muted">No posted currency totals yet.</span>'}</div>
        <div class="text-muted">
          Entries: <strong>${report.summary?.totalJournalEntries || 0}</strong> |
          Reversals: <strong>${report.summary?.reversalEntriesCount || 0}</strong> |
          Matched Accounts: <strong>${report.summary?.matchedAccounts || 0}/${report.summary?.totalAccounts || 0}</strong>
        </div>
      </div>
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>Account ID</th>
              <th class="text-right">Stored Balance</th>
              <th class="text-right">Journal Derived</th>
              <th class="text-right">Difference</th>
              <th>Status</th>
              <th>Explanation & Recommended Resolution</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>
                  <div class="font-medium text-sm">${FormatUtil.escapeHTML(r.accountName)}</div>
                  <div class="text-xs text-muted font-mono">${FormatUtil.escapeHTML(r.accountId)} (${FormatUtil.escapeHTML(r.currency)})</div>
                </td>
                <td class="text-right font-mono">${privacy ? '••••' : CurrencyUtil.format(r.existingBalance, r.currency)}</td>
                <td class="text-right font-mono">${privacy ? '••••' : CurrencyUtil.format(r.journalDerivedBalance, r.currency)}</td>
                <td class="text-right font-mono font-bold ${r.differenceMinor !== 0 ? 'text-danger' : 'text-success'}">${privacy ? '••••' : CurrencyUtil.format(r.difference, r.currency)}</td>
                <td><span class="badge ${r.status === 'MATCHED' ? 'badge-success' : 'badge-danger'}">${FormatUtil.escapeHTML(r.status)}</span></td>
                <td class="text-xs">
                  <div>${FormatUtil.escapeHTML(r.explanation)}</div>
                  ${r.status !== 'MATCHED' ? `<div class="text-warning mt-1">Fix: ${FormatUtil.escapeHTML(r.recommendedResolution)}</div>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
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
