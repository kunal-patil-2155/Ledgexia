import { store } from '../../core/state.js';
import { idbEngine } from '../../data/indexeddb.js';
import { Modal } from '../../components/modal.js';
import { Toast } from '../../components/toast.js';
import { CurrencyUtil } from '../../utils/currency.js';
import { FormatUtil } from '../../utils/formatting.js';
import { InvestmentEngine } from './investment-engine.js';

export class InvestmentsFeature {
  static async init() {
    this._investments = [];
    await this.refresh();
    store.subscribe(() => this.refresh());
  }

  static async refresh() {
    try {
      if (idbEngine.isAvailable()) {
        this._investments = await idbEngine.getAll('investments');
      }
    } catch {}
    this.render();
  }

  static render() {
    const tbody = document.getElementById('investments-tbody');
    if (!tbody) return;

    const currency = store.getState().settings?.currency || 'USD';
    const summaryMap = InvestmentEngine.computePortfolioSummary(this._investments);
    const curSummary = summaryMap[currency] || {
      totalInvestedMinor: 0,
      totalValuationMinor: 0,
      unrealizedGainMinor: 0,
      realizedGainMinor: 0,
      returnPercent: null
    };

    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('inv-total-invested', CurrencyUtil.format(curSummary.totalInvestedMinor / 100, currency));
    setEl('inv-total-value', CurrencyUtil.format(curSummary.totalValuationMinor / 100, currency));
    setEl('inv-unrealized-gain', CurrencyUtil.format(curSummary.unrealizedGainMinor / 100, currency));
    setEl('inv-realized-gain', CurrencyUtil.format(curSummary.realizedGainMinor / 100, currency));

    if (this._investments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-8">No investments recorded. Click "+ Add Investment" to begin.</td></tr>';
      return;
    }

    tbody.innerHTML = this._investments.map(inv => {
      const gainMinor = (inv.currentValuationMinor || 0) - (inv.investedAmountMinor || 0);
      return `
        <tr data-inv-id="${inv.id}">
          <td>
            <div class="font-medium text-primary">${FormatUtil.escapeHTML(inv.name)}</div>
            <div class="text-xs text-muted">${FormatUtil.escapeHTML(inv.institution || inv.category)}</div>
          </td>
          <td class="text-xs uppercase">${FormatUtil.escapeHTML(inv.category)}</td>
          <td class="tabular-nums">${inv.quantity}</td>
          <td class="tabular-nums">${CurrencyUtil.format(inv.investedAmountMinor / 100, inv.currency)}</td>
          <td class="font-bold tabular-nums">${CurrencyUtil.format(inv.currentValuationMinor / 100, inv.currency)}</td>
          <td class="tabular-nums ${gainMinor >= 0 ? 'text-success' : 'text-danger'}">${CurrencyUtil.format(gainMinor / 100, inv.currency)}</td>
          <td class="text-right">
            <div class="flex justify-end gap-1">
              ${inv.status === 'active' ? `<button class="btn btn-primary btn-xs" data-action="update-investment-valuation" data-id="${inv.id}">Value</button>` : ''}
              ${inv.status === 'active' ? `<button class="btn btn-ghost btn-xs" data-action="close-investment" data-id="${inv.id}">Close</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  static openAddModal() {
    Modal.openCustom('Add Investment', `
      <form id="add-inv-form">
        <div class="form-group mb-3">
          <label class="form-label">Investment Name</label>
          <input type="text" id="inv-name" class="form-control" required placeholder="e.g. Nifty 50 Index Fund">
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="inv-category" class="form-control form-select">
              <option value="stock">Stock</option>
              <option value="mutual_fund">Mutual Fund</option>
              <option value="etf">ETF</option>
              <option value="fixed_deposit">Fixed Deposit</option>
              <option value="bond">Bond</option>
              <option value="gold">Gold</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Quantity / Units</label>
            <input type="number" step="0.0001" min="0" id="inv-qty" class="form-control" value="1" required>
          </div>
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Total Invested</label>
            <input type="number" step="0.01" min="0" id="inv-invested" class="form-control" required>
          </div>
          <div class="form-group">
            <label class="form-label">Currency</label>
            <input type="text" id="inv-currency" class="form-control" value="${store.getState().settings?.currency || 'USD'}">
          </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Investment</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#add-inv-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await InvestmentEngine.createInvestment({
          name: modalEl.querySelector('#inv-name').value,
          category: modalEl.querySelector('#inv-category').value,
          quantity: modalEl.querySelector('#inv-qty').value,
          investedAmount: modalEl.querySelector('#inv-invested').value,
          currency: modalEl.querySelector('#inv-currency').value
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'Investment Saved', message: `${res.investment.name} added.` });
        } else {
          Toast.show({ type: 'error', title: 'Save Failed', message: res.error });
        }
      });
    });
  }

  static openValuationModal(investmentId) {
    const inv = this._investments.find(i => i.id === investmentId);
    if (!inv) return;
    Modal.openCustom(`Update Valuation: ${FormatUtil.escapeHTML(inv.name)}`, `
      <form id="val-inv-form">
        <div class="form-group mb-3">
          <label class="form-label">Current Recorded Value (${inv.currency})</label>
          <input type="number" step="0.01" min="0" id="inv-new-val" class="form-control" value="${(inv.currentValuationMinor / 100).toFixed(2)}" required>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Update Valuation</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#val-inv-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await InvestmentEngine.updateValuation(investmentId, { valuation: modalEl.querySelector('#inv-new-val').value });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'Valuation Updated', message: 'Manual valuation recorded.' });
        } else {
          Toast.show({ type: 'error', title: 'Update Failed', message: res.error });
        }
      });
    });
  }
}
