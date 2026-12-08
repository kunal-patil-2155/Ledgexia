import { store } from '../../core/state.js';
import { idbEngine } from '../../data/indexeddb.js';
import { CurrencyUtil } from '../../utils/currency.js';
import { FormatUtil } from '../../utils/formatting.js';
import { RepaymentEngine } from './repayment-engine.js';
import { EmiEngine } from '../emi/emi-engine.js';

const SCENARIO_STORAGE_KEY = 'ledgexia_repayment_scenarios_v1';

export class RepaymentFeature {
  static async init() {
    this._liabilities = [];
    this._emiSchedules = [];
    this._strategy = 'avalanche';
    this._monthlyExtraMinor = 0;
    this._oneTimeExtraMinor = 0;
    this._startDate = EmiEngine.formatLocalDate(new Date());
    this._customOrderIds = [];
    this._scenarios = this.loadScenarios();

    await this.refresh();
    this.bindControls();
    store.subscribe(() => this.refresh());
  }

  static loadScenarios() {
    try {
      const raw = localStorage.getItem(SCENARIO_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  static saveScenarios() {
    try { localStorage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(this._scenarios)); } catch {}
  }

  static async refresh() {
    try {
      if (idbEngine.isAvailable()) {
        this._liabilities = await idbEngine.getAll('liabilities');
        this._emiSchedules = await idbEngine.getAll('emi_schedules');
      }
    } catch {}
    this.render();
  }

  static bindControls() {
    const stratEl = document.getElementById('rep-strategy');
    const monthlyEl = document.getElementById('rep-monthly-extra');
    const oneTimeEl = document.getElementById('rep-onetime-extra');
    const startEl = document.getElementById('rep-start-date');
    if (startEl && !startEl.value) startEl.value = this._startDate;

    const onChange = () => {
      this._strategy = stratEl?.value || 'avalanche';
      this._monthlyExtraMinor = Math.max(0, Math.round((parseFloat(monthlyEl?.value) || 0) * 100));
      this._oneTimeExtraMinor = Math.max(0, Math.round((parseFloat(oneTimeEl?.value) || 0) * 100));
      this._startDate = startEl?.value || EmiEngine.formatLocalDate(new Date());
      this.render();
    };

    [stratEl, monthlyEl, oneTimeEl, startEl].forEach(el => {
      if (el) el.addEventListener('change', onChange);
    });
  }

  static render() {
    const compareTbody = document.getElementById('rep-comparison-tbody');
    const timelineTbody = document.getElementById('rep-timeline-tbody');
    if (!compareTbody || !timelineTbody) return;

    const currency = document.getElementById('rep-currency')?.value || store.getState().settings?.currency || 'USD';
    const comparison = RepaymentEngine.compareStrategies({
      liabilities: this._liabilities,
      emiSchedules: this._emiSchedules,
      currency,
      monthlyExtraMinor: this._monthlyExtraMinor,
      oneTimeExtraMinor: this._oneTimeExtraMinor,
      startDate: this._startDate,
      customOrderIds: this._customOrderIds
    });

    const activeSim = comparison[this._strategy] || comparison.avalanche;
    const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setEl('rep-total-debt', CurrencyUtil.format(activeSim.totalStartingDebtMinor / 100, currency));
    setEl('rep-debt-free-date', activeSim.debtFreeDate || 'N/A');
    setEl('rep-est-interest', CurrencyUtil.format(activeSim.totalInterestMinor / 100, currency));
    setEl('rep-interest-saved', CurrencyUtil.format((activeSim.interestSavedMinor || 0) / 100, currency));

    const rows = [
      { label: 'Baseline (No Extra)', sim: comparison.baseline, saved: 0 },
      { label: 'Debt Avalanche', sim: comparison.avalanche, saved: comparison.avalanche.interestSavedMinor },
      { label: 'Debt Snowball', sim: comparison.snowball, saved: comparison.snowball.interestSavedMinor },
      { label: 'Custom Priority', sim: comparison.custom, saved: comparison.custom.interestSavedMinor }
    ];

    compareTbody.innerHTML = rows.map(r => `
      <tr>
        <td class="font-medium">${r.label}</td>
        <td>${r.sim.months} mo</td>
        <td>${FormatUtil.escapeHTML(r.sim.debtFreeDate || 'N/A')}</td>
        <td>${CurrencyUtil.format(r.sim.totalInterestMinor / 100, currency)}</td>
        <td class="text-success font-semibold">${CurrencyUtil.format((r.saved || 0) / 100, currency)}</td>
      </tr>
    `).join('');

    if (activeSim.timelines.length === 0) {
      timelineTbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-6">No eligible liabilities for selected currency/strategy.</td></tr>';
      return;
    }

    timelineTbody.innerHTML = activeSim.timelines.map((d, idx) => `
      <tr>
        <td>#${idx + 1}</td>
        <td class="font-medium">${FormatUtil.escapeHTML(d.name)} <span class="text-xs text-muted">(${d.interestRate}%)</span></td>
        <td>${CurrencyUtil.format(d.outstandingPrincipalMinor / 100, currency)}</td>
        <td>${CurrencyUtil.format(d.interestPaidMinor / 100, currency)}</td>
        <td>${FormatUtil.escapeHTML(d.paidOffDate || 'Unpaid in horizon')}</td>
      </tr>
    `).join('');
  }
}
