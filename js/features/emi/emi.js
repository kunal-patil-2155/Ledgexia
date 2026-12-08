import { store } from '../../core/state.js';
import { idbEngine } from '../../data/indexeddb.js';
import { Modal } from '../../components/modal.js';
import { Toast } from '../../components/toast.js';
import { CurrencyUtil } from '../../utils/currency.js';
import { FormatUtil } from '../../utils/formatting.js';
import { EmiEngine } from './emi-engine.js';

export class EmiFeature {
  static async init() {
    this._schedules = [];
    this._installments = [];
    await this.refresh();
    store.subscribe(() => this.refresh());
  }

  static async refresh() {
    try {
      if (idbEngine.isAvailable()) {
        this._schedules = await idbEngine.getAll('emi_schedules');
        this._installments = await idbEngine.getAll('emi_installments');
      }
    } catch {}
    this.render();
  }

  static render() {
    const tbody = document.getElementById('emi-schedules-tbody');
    if (!tbody) return;

    const currency = store.getState().settings?.currency || 'USD';
    const summaryMap = EmiEngine.computeSummary(this._schedules, this._installments);
    const curSummary = summaryMap[currency] || {
      totalScheduledEmiMinor: 0,
      upcomingCount: 0,
      dueCount: 0,
      overdueCount: 0,
      paidCount: 0,
      remainingPrincipalMinor: 0
    };

    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('emi-total-monthly', CurrencyUtil.format(curSummary.totalScheduledEmiMinor / 100, currency));
    setEl('emi-upcoming-count', String(curSummary.upcomingCount + curSummary.dueCount));
    setEl('emi-overdue-count', String(curSummary.overdueCount));
    setEl('emi-paid-count', String(curSummary.paidCount));

    if (this._schedules.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-8">No EMI schedules found. Click "+ Create EMI Schedule" to begin.</td></tr>';
      return;
    }

    tbody.innerHTML = this._schedules.map(s => {
      const insts = this._installments.filter(i => i.scheduleId === s.id).sort((a, b) => a.installmentNumber - b.installmentNumber);
      const nextInst = insts.find(i => EmiEngine.deriveInstallmentStatus(i) !== 'paid' && EmiEngine.deriveInstallmentStatus(i) !== 'skipped');
      const remCount = insts.filter(i => EmiEngine.deriveInstallmentStatus(i) !== 'paid' && EmiEngine.deriveInstallmentStatus(i) !== 'skipped').length;
      const badge = s.status === 'active' ? 'badge-success' : s.status === 'paused' ? 'badge-neutral' : 'badge-danger';

      return `
        <tr data-emi-id="${s.id}">
          <td>
            <div class="font-medium text-primary">${FormatUtil.escapeHTML(s.liabilityName || s.liabilityId)}</div>
            <div class="text-xs text-muted">${s.tenureMonths} months @ ${s.annualInterestRate}%</div>
          </td>
          <td class="font-bold tabular-nums">${CurrencyUtil.format(s.emiAmountMinor / 100, s.currency)}</td>
          <td class="text-xs tabular-nums">${FormatUtil.escapeHTML(s.startDate)}</td>
          <td class="text-xs tabular-nums">${FormatUtil.escapeHTML(nextInst ? nextInst.dueDate : 'Completed')}</td>
          <td class="text-xs">${remCount} / ${s.tenureMonths}</td>
          <td><span class="badge ${badge}">${FormatUtil.escapeHTML(s.status)}</span></td>
          <td class="text-right">
            <div class="flex justify-end gap-1">
              ${nextInst && s.status === 'active' ? `<button class="btn btn-primary btn-xs" data-action="record-emi-payment" data-id="${nextInst.id}">Pay Next</button>` : ''}
              <button class="btn btn-ghost btn-xs" data-action="view-emi-detail" data-id="${s.id}">Schedule</button>
              ${s.status === 'active' ? `<button class="btn btn-ghost btn-xs" data-action="pause-emi" data-id="${s.id}">Pause</button>` : ''}
              ${s.status === 'paused' ? `<button class="btn btn-ghost btn-xs" data-action="resume-emi" data-id="${s.id}">Resume</button>` : ''}
              ${s.status !== 'cancelled' ? `<button class="btn btn-ghost btn-xs text-danger" data-action="cancel-emi" data-id="${s.id}">Cancel</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  static async openCreateModal() {
    const liabs = (await idbEngine.getAll('liabilities')).filter(l => l.status !== 'settled' && l.status !== 'archived' && l.type !== 'credit_card');
    if (liabs.length === 0) {
      Toast.show({ type: 'warning', title: 'No Eligible Liabilities', message: 'Create an active loan or borrowed-money liability first.' });
      return;
    }
    const opts = liabs.map(l => `<option value="${l.id}">${FormatUtil.escapeHTML(l.name)} (${CurrencyUtil.format(l.outstandingPrincipalMinor / 100, l.currency)})</option>`).join('');
    Modal.openCustom('Create EMI Schedule', `
      <form id="create-emi-form">
        <div class="form-group mb-3">
          <label class="form-label">Linked Liability</label>
          <select id="emi-liab" class="form-control form-select" required>${opts}</select>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Annual Interest Rate (%)</label>
            <input type="number" step="0.01" min="0" id="emi-rate" class="form-control" value="10.5" required>
          </div>
          <div class="form-group">
            <label class="form-label">Tenure (Months)</label>
            <input type="number" min="1" max="360" id="emi-tenure" class="form-control" value="12" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Start Date</label>
            <input type="date" id="emi-start" class="form-control" value="${EmiEngine.formatLocalDate(new Date())}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Due Day (1-31)</label>
            <input type="number" min="1" max="31" id="emi-due-day" class="form-control" value="5" required>
          </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Generate Schedule</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#create-emi-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await EmiEngine.createSchedule({
          liabilityId: modalEl.querySelector('#emi-liab').value,
          annualInterestRate: modalEl.querySelector('#emi-rate').value,
          tenureMonths: modalEl.querySelector('#emi-tenure').value,
          startDate: modalEl.querySelector('#emi-start').value,
          dueDay: modalEl.querySelector('#emi-due-day').value
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'EMI Schedule Created', message: `Generated ${res.installments.length} instalments.` });
        } else {
          Toast.show({ type: 'error', title: 'Creation Failed', message: res.error });
        }
      });
    });
  }

  static openPaymentModal(installmentId) {
    const inst = this._installments.find(i => i.id === installmentId);
    if (!inst) return;
    const sched = this._schedules.find(s => s.id === inst.scheduleId);
    const cur = sched?.currency || 'USD';
    const remaining = (inst.scheduledEmiMinor - (inst.paidAmountMinor || 0)) / 100;
    const accounts = store.getState().accounts || [];
    const accOpts = accounts.map(a => `<option value="${a.id}">${FormatUtil.escapeHTML(a.name)}</option>`).join('');

    Modal.openCustom(`Pay EMI #${inst.installmentNumber}`, `
      <form id="record-emi-pay-form">
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Amount (${cur})</label>
            <input type="number" step="0.01" min="0.01" id="ep-amount" class="form-control" value="${remaining.toFixed(2)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Source Account</label>
            <select id="ep-source" class="form-control form-select">${accOpts}</select>
          </div>
        </div>
        <div class="form-group mb-3">
          <label class="form-label">Payment Date</label>
          <input type="date" id="ep-date" class="form-control" value="${EmiEngine.formatLocalDate(new Date())}" required>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Confirm EMI Payment</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#record-emi-pay-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await EmiEngine.recordInstallmentPayment(installmentId, {
          amount: modalEl.querySelector('#ep-amount').value,
          sourceAccountId: modalEl.querySelector('#ep-source').value,
          paymentDate: modalEl.querySelector('#ep-date').value
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'EMI Paid', message: 'Instalment payment and journal entry committed.' });
        } else {
          Toast.show({ type: 'error', title: 'Payment Failed', message: res.error });
        }
      });
    });
  }

  static openDetailModal(scheduleId) {
    const sched = this._schedules.find(s => s.id === scheduleId);
    if (!sched) return;
    const insts = this._installments.filter(i => i.scheduleId === scheduleId).sort((a, b) => a.installmentNumber - b.installmentNumber);
    const rows = insts.map(i => `
      <tr>
        <td>#${i.installmentNumber}</td>
        <td>${FormatUtil.escapeHTML(i.dueDate)}</td>
        <td>${CurrencyUtil.format(i.principalMinor / 100, sched.currency)}</td>
        <td>${CurrencyUtil.format(i.interestMinor / 100, sched.currency)}</td>
        <td>${CurrencyUtil.format(i.scheduledEmiMinor / 100, sched.currency)}</td>
        <td>${FormatUtil.escapeHTML(EmiEngine.deriveInstallmentStatus(i))}</td>
      </tr>
    `).join('');
    Modal.openCustom(`Amortization: ${FormatUtil.escapeHTML(sched.liabilityName || sched.id)}`, `
      <div class="table-container" style="max-height: 360px; overflow-y: auto;">
        <table class="data-table">
          <thead><tr><th>#</th><th>Due</th><th>Principal</th><th>Interest</th><th>EMI</th><th>Status</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }
}
