import { store } from '../core/state.js';
import { idbEngine } from '../data/indexeddb.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { LiabilityEngine } from './liabilities/liability-engine.js';

export class LiabilitiesFeature {
  static async init() {
    this.filterType = 'all';
    this.filterStatus = 'all';
    this._liabilities = [];
    this._payments = [];
    await this.refresh();
    store.subscribe(() => this.refresh());
  }

  static async refresh() {
    try {
      if (idbEngine.isAvailable()) {
        this._liabilities = await idbEngine.getAll('liabilities');
        this._payments = await idbEngine.getAll('liability_payments');
      }
    } catch {}
    this.render();
  }

  static render() {
    const tbody = document.getElementById('liabilities-tbody');
    if (!tbody) return;

    const currency = store.getState().settings?.currency || 'USD';
    const summaryMap = LiabilityEngine.computeSummary(this._liabilities, this._payments);
    const curSummary = summaryMap[currency] || {
      totalOutstandingMinor: 0,
      totalOriginalMinor: 0,
      totalPrincipalRepaidMinor: 0,
      totalInterestPaidMinor: 0,
      activeCount: 0,
      settledCount: 0,
      overdueCount: 0
    };

    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('liab-total-outstanding', CurrencyUtil.format(curSummary.totalOutstandingMinor / 100, currency));
    setEl('liab-total-repaid', CurrencyUtil.format(curSummary.totalPrincipalRepaidMinor / 100, currency));
    setEl('liab-total-interest', CurrencyUtil.format(curSummary.totalInterestPaidMinor / 100, currency));
    setEl('liab-active-count', String(curSummary.activeCount));

    let items = [...this._liabilities];
    if (this.filterType !== 'all') items = items.filter(l => l.type === this.filterType);
    if (this.filterStatus !== 'all') items = items.filter(l => LiabilityEngine.deriveStatus(l) === this.filterStatus);

    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-8">No liabilities recorded. Click "+ Add Liability" to begin.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map(l => {
      const status = LiabilityEngine.deriveStatus(l);
      const badge = status === 'settled' ? 'badge-success' : status === 'overdue' ? 'badge-danger' : status === 'archived' ? 'badge-neutral' : 'badge-warning';
      return `
        <tr data-liability-id="${l.id}">
          <td>
            <div class="font-medium text-primary">${FormatUtil.escapeHTML(l.name)}</div>
            <div class="text-xs text-muted">${FormatUtil.escapeHTML(l.creditor)}</div>
          </td>
          <td class="text-xs uppercase">${FormatUtil.escapeHTML(l.type.replace('_', ' '))}</td>
          <td class="font-bold tabular-nums">${CurrencyUtil.format(l.outstandingPrincipalMinor / 100, l.currency)}</td>
          <td class="text-muted tabular-nums">${CurrencyUtil.format(l.originalAmountMinor / 100, l.currency)}</td>
          <td class="text-xs tabular-nums">${FormatUtil.escapeHTML(l.dueDate || '—')}</td>
          <td><span class="badge ${badge}">${FormatUtil.escapeHTML(status.replace('_', ' '))}</span></td>
          <td class="text-right">
            <div class="flex justify-end gap-1">
              ${status !== 'settled' && status !== 'archived' ? `<button class="btn btn-primary btn-xs" data-action="record-liability-payment" data-id="${l.id}">Pay</button>` : ''}
              <button class="btn btn-ghost btn-xs" data-action="view-liability-history" data-id="${l.id}">History</button>
              ${status !== 'settled' && status !== 'archived' ? `<button class="btn btn-ghost btn-xs" data-action="settle-liability" data-id="${l.id}">Settle</button>` : ''}
              ${status !== 'archived' ? `<button class="btn btn-ghost btn-xs text-muted" data-action="archive-liability" data-id="${l.id}">Archive</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  static openAddModal() {
    const accounts = store.getState().accounts || [];
    const accOpts = accounts.map(a => `<option value="${a.id}">${FormatUtil.escapeHTML(a.name)} (${a.currency || 'USD'})</option>`).join('');
    Modal.openCustom('Add Liability', `
      <form id="add-liability-form">
        <div class="form-group mb-3">
          <label class="form-label">Liability Name</label>
          <input type="text" id="liab-name" class="form-control" required placeholder="e.g. Home Loan / Chase Sapphire">
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Type</label>
            <select id="liab-type" class="form-control form-select">
              <option value="credit_card">Credit Card</option>
              <option value="personal_loan">Personal Loan</option>
              <option value="borrowed_money">Borrowed Money</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Creditor / Lender</label>
            <input type="text" id="liab-creditor" class="form-control" required placeholder="Bank or Person">
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Original Amount</label>
            <input type="number" step="0.01" min="0" id="liab-amount" class="form-control" required>
          </div>
          <div class="form-group">
            <label class="form-label">Currency</label>
            <input type="text" id="liab-currency" class="form-control" value="${store.getState().settings?.currency || 'USD'}">
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Interest Rate (%)</label>
            <input type="number" step="0.01" min="0" id="liab-rate" class="form-control" value="0">
          </div>
          <div class="form-group">
            <label class="form-label">Due Date</label>
            <input type="date" id="liab-due" class="form-control">
          </div>
        </div>
        <div class="form-group mb-3">
          <label class="flex items-center gap-2 text-sm">
            <input type="checkbox" id="liab-disburse">
            <span>Record cash disbursement into account</span>
          </label>
          <select id="liab-target-acc" class="form-control form-select mt-2">${accOpts}</select>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Liability</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#add-liability-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await LiabilityEngine.createLiability({
          name: modalEl.querySelector('#liab-name').value,
          type: modalEl.querySelector('#liab-type').value,
          creditor: modalEl.querySelector('#liab-creditor').value,
          originalAmount: modalEl.querySelector('#liab-amount').value,
          currency: modalEl.querySelector('#liab-currency').value,
          interestRate: modalEl.querySelector('#liab-rate').value,
          dueDate: modalEl.querySelector('#liab-due').value || null
        }, {
          recordBorrowingDisbursement: modalEl.querySelector('#liab-disburse').checked,
          targetAccountId: modalEl.querySelector('#liab-target-acc').value
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'Liability Saved', message: `${res.liability.name} recorded.` });
        } else {
          Toast.show({ type: 'error', title: 'Save Failed', message: res.error });
        }
      });
    });
  }

  static openPaymentModal(liabilityId) {
    const liab = this._liabilities.find(l => l.id === liabilityId);
    if (!liab) return;
    const accounts = store.getState().accounts || [];
    const accOpts = accounts.map(a => `<option value="${a.id}">${FormatUtil.escapeHTML(a.name)}</option>`).join('');
    Modal.openCustom(`Record Payment: ${FormatUtil.escapeHTML(liab.name)}`, `
      <form id="record-liab-payment-form">
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Principal</label>
            <input type="number" step="0.01" min="0" id="lp-principal" class="form-control" value="${(liab.outstandingPrincipalMinor / 100).toFixed(2)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Interest</label>
            <input type="number" step="0.01" min="0" id="lp-interest" class="form-control" value="0.00" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Fees</label>
            <input type="number" step="0.01" min="0" id="lp-fees" class="form-control" value="0.00" required>
          </div>
          <div class="form-group">
            <label class="form-label">Source Account</label>
            <select id="lp-source" class="form-control form-select">${accOpts}</select>
          </div>
        </div>
        <div class="form-group mb-3">
          <label class="form-label">Payment Date</label>
          <input type="date" id="lp-date" class="form-control" value="${new Date().toISOString().split('T')[0]}" required>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Confirm Payment</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#record-liab-payment-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await LiabilityEngine.recordPayment(liabilityId, {
          principal: modalEl.querySelector('#lp-principal').value,
          interest: modalEl.querySelector('#lp-interest').value,
          fees: modalEl.querySelector('#lp-fees').value,
          sourceAccountId: modalEl.querySelector('#lp-source').value,
          paymentDate: modalEl.querySelector('#lp-date').value
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'Payment Committed', message: 'Repayment and journal entry committed.' });
        } else {
          Toast.show({ type: 'error', title: 'Payment Failed', message: res.error });
        }
      });
    });
  }

  static openHistoryModal(liabilityId) {
    const liab = this._liabilities.find(l => l.id === liabilityId);
    if (!liab) return;
    const payments = this._payments.filter(p => p.liabilityId === liabilityId);
    const rows = payments.length === 0
      ? '<p class="text-sm text-muted">No payments recorded yet.</p>'
      : payments.map(p => `
          <div class="card p-3 mb-2">
            <div class="flex justify-between text-sm font-medium">
              <span>${FormatUtil.escapeHTML(p.paymentDate)}</span>
              <span>${CurrencyUtil.format(p.totalAmountMinor / 100, liab.currency)}</span>
            </div>
            <div class="text-xs text-muted">Principal: ${CurrencyUtil.format(p.principalMinor / 100, liab.currency)} &bull; Interest: ${CurrencyUtil.format(p.interestMinor / 100, liab.currency)} &bull; Fees: ${CurrencyUtil.format(p.feesMinor / 100, liab.currency)}</div>
            <div class="text-xs text-muted">Tx: ${FormatUtil.escapeHTML(p.transactionId)} &bull; JE: ${FormatUtil.escapeHTML(p.journalEntryId)}</div>
          </div>
        `).join('');
    Modal.openCustom(`Payment History: ${FormatUtil.escapeHTML(liab.name)}`, `<div>${rows}</div>`);
  }
}
