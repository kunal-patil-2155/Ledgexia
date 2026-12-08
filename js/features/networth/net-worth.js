import { store } from '../../core/state.js';
import { idbEngine } from '../../data/indexeddb.js';
import { Modal } from '../../components/modal.js';
import { Toast } from '../../components/toast.js';
import { CurrencyUtil } from '../../utils/currency.js';
import { FormatUtil } from '../../utils/formatting.js';
import { NetWorthEngine } from './net-worth-engine.js';

export class NetWorthFeature {
  static async init() {
    this._investments = [];
    this._otherAssets = [];
    this._liabilities = [];
    this._snapshots = [];
    await this.refresh();
    store.subscribe(() => this.refresh());
  }

  static async refresh() {
    try {
      if (idbEngine.isAvailable()) {
        const [invs, oas, liabs, snaps] = await Promise.all([
          idbEngine.getAll('investments'),
          idbEngine.getAll('other_assets'),
          idbEngine.getAll('liabilities'),
          idbEngine.getAll('net_worth_snapshots')
        ]);
        this._investments = invs || [];
        this._otherAssets = oas || [];
        this._liabilities = liabs || [];
        this._snapshots = snaps || [];
      }
    } catch {}
    this.render();
  }

  static render() {
    const snapTbody = document.getElementById('nw-snapshots-tbody');
    if (!snapTbody) return;

    const state = store.getState();
    const currency = state.settings?.currency || 'USD';
    const nw = NetWorthEngine.computeNetWorth({
      accounts: state.accounts || [],
      investments: this._investments,
      otherAssets: this._otherAssets,
      liabilities: this._liabilities,
      currency
    });

    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('nw-total-assets', CurrencyUtil.format(nw.totalAssetsMinor / 100, currency));
    setEl('nw-total-liabilities', CurrencyUtil.format(nw.totalLiabilitiesMinor / 100, currency));
    setEl('nw-net-worth', CurrencyUtil.format(nw.netWorthMinor / 100, currency));
    setEl('nw-debt-ratio', nw.debtToAssetRatio !== null ? `${nw.debtToAssetRatio}%` : 'N/A');

    const snaps = this._snapshots.filter(s => s.currency === currency).sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate));
    if (snaps.length === 0) {
      snapTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-6">No historical snapshots yet. Click "+ Capture Snapshot" to record one.</td></tr>';
      return;
    }

    snapTbody.innerHTML = snaps.map(s => `
      <tr>
        <td class="font-medium">${FormatUtil.escapeHTML(s.snapshotDate)}</td>
        <td>${CurrencyUtil.format(s.cashBankAssetsMinor / 100, s.currency)}</td>
        <td>${CurrencyUtil.format((s.investmentAssetsMinor + s.otherAssetsMinor) / 100, s.currency)}</td>
        <td class="text-danger">${CurrencyUtil.format(s.totalLiabilitiesMinor / 100, s.currency)}</td>
        <td class="font-bold">${CurrencyUtil.format(s.netWorthMinor / 100, s.currency)}</td>
      </tr>
    `).join('');
  }

  static openAddAssetModal() {
    Modal.openCustom('Add Other Asset', `
      <form id="add-oa-form">
        <div class="form-group mb-3">
          <label class="form-label">Asset Name</label>
          <input type="text" id="oa-name" class="form-control" required placeholder="e.g. Primary Residence / Vehicle">
        </div>
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="oa-category" class="form-control form-select">
              <option value="property">Property</option>
              <option value="vehicle">Vehicle</option>
              <option value="gold">Physical Gold</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Current Value</label>
            <input type="number" step="0.01" min="0" id="oa-value" class="form-control" required>
          </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Save Asset</button>
        </div>
      </form>
    `, (modalEl) => {
      modalEl.querySelector('#add-oa-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const res = await NetWorthEngine.createOtherAsset({
          name: modalEl.querySelector('#oa-name').value,
          category: modalEl.querySelector('#oa-category').value,
          currentValuation: modalEl.querySelector('#oa-value').value,
          currency: store.getState().settings?.currency || 'USD'
        });
        if (res.success) {
          Modal.closeCustom();
          await this.refresh();
          Toast.show({ type: 'success', title: 'Asset Saved', message: `${res.asset.name} recorded.` });
        } else {
          Toast.show({ type: 'error', title: 'Save Failed', message: res.error });
        }
      });
    });
  }
}
