/**
 * Ledgexia Intelligence Center Feature Controller
 * Coordinates deterministic intelligence models, anomaly lists, DNA profiling, and what-if scenario simulations.
 */

import { store } from '../core/state.js';
import { HealthScoreEngine } from '../intelligence/health-score.js';
import { AnomalyDetector } from '../intelligence/anomaly-detection.js';
import { FinancialDNA } from '../intelligence/financial-dna.js';
import { DecisionEngine } from '../intelligence/decision-engine.js';
import { FinancialMomentum } from '../intelligence/momentum.js';
import { CashflowProjections } from '../intelligence/projections.js';
import { SpendingPatternsAnalyzer } from '../intelligence/spending-patterns.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';
import { ChartComponent } from '../components/chart.js';

export class IntelligenceFeature {
  static init() {
    this.forecastHorizon = 6;

    this.render();
    this.bindSimulator();

    store.subscribe(() => {
      this.render();
    });
  }

  static render() {
    const container = document.getElementById('intelligence-page-container');
    if (!container) return;

    const state = store.getState();
    const currency = state.settings?.currency || 'USD';
    const privacy = Boolean(state.settings?.privacyMode);

    // 1. Health Score Evaluation
    const health = HealthScoreEngine.calculate(state);

    const scoreValEl = document.getElementById('intel-health-score-value');
    if (scoreValEl) scoreValEl.textContent = health.score;

    const ratingEl = document.getElementById('intel-health-score-rating');
    if (ratingEl) ratingEl.textContent = `${health.rating} Status`;

    const badgeEl = document.getElementById('intel-health-badge');
    if (badgeEl) badgeEl.textContent = health.grade;

    const summaryEl = document.getElementById('intel-health-summary');
    if (summaryEl) {
      summaryEl.textContent = health.recommendations[0] || 'System telemetry indicates balanced fiscal dynamics.';
    }

    // Health Score Ring SVG dashoffset
    const ringEl = document.getElementById('intel-score-ring');
    if (ringEl) {
      const circumference = 364.4;
      const offset = circumference - (health.score / 100) * circumference;
      ringEl.style.strokeDashoffset = offset;
    }

    // Sub-metric breakdowns
    const savRateEl = document.getElementById('sub-metric-savings-rate');
    if (savRateEl) savRateEl.textContent = `${health.savingsRate}%`;

    const savScoreEl = document.getElementById('sub-metric-savings-score');
    if (savScoreEl) savScoreEl.textContent = `${health.breakdown.savings.score} / 30`;

    const runwayEl = document.getElementById('sub-metric-runway-months');
    if (runwayEl) runwayEl.textContent = `${health.runwayMonths} Months`;

    const runwayScoreEl = document.getElementById('sub-metric-runway-score');
    if (runwayScoreEl) runwayScoreEl.textContent = `${health.breakdown.runway.score} / 25`;

    const debtEl = document.getElementById('sub-metric-debt-ratio');
    if (debtEl) debtEl.textContent = `${health.debtRatio}%`;

    const debtScoreEl = document.getElementById('sub-metric-debt-score');
    if (debtScoreEl) debtScoreEl.textContent = `${health.breakdown.debt.score} / 25`;

    const adhEl = document.getElementById('sub-metric-adherence-rate');
    if (adhEl) adhEl.textContent = `${health.adherenceRate}%`;

    const adhScoreEl = document.getElementById('sub-metric-adherence-score');
    if (adhScoreEl) adhScoreEl.textContent = `${health.breakdown.adherence.score} / 20`;

    // 2. Financial DNA
    const dna = FinancialDNA.getProfile(state);
    const dnaEl = document.getElementById('intel-dna-archetype');
    if (dnaEl) dnaEl.textContent = dna.archetype;

    // 3. Momentum
    const momentum = FinancialMomentum.compute(state);
    const momEl = document.getElementById('intel-momentum-index');
    if (momEl) momEl.textContent = momentum.monthlyVelocityFormatted;

    // 4. Anomaly Detection List
    const anomalies = AnomalyDetector.scan(state.transactions || []);
    const anomBadgeEl = document.getElementById('anomalies-count-badge');
    if (anomBadgeEl) anomBadgeEl.textContent = `${anomalies.length} Flagged`;

    const anomListEl = document.getElementById('anomalies-list-container');
    if (anomListEl) {
      if (anomalies.length === 0) {
        anomListEl.innerHTML = `
          <div class="p-4 text-center text-muted text-sm">
            <svg width="24" height="24" class="mx-auto mb-1 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
            <span>No abnormal charges or variance spikes detected across active ledger records.</span>
          </div>
        `;
      } else {
        anomListEl.innerHTML = anomalies.map(anom => `
          <div class="p-3 border-b border-subtle flex items-start gap-3">
            <span class="badge ${anom.severity === 'high' ? 'badge-danger' : 'badge-warning'} mt-0.5">${FormatUtil.capitalize(anom.type)}</span>
            <div class="flex-1">
              <div class="flex justify-between items-center">
                <span class="font-medium text-sm text-primary">${FormatUtil.escapeHTML(anom.description)}</span>
                <span class="font-bold tabular-nums text-sm text-danger">${CurrencyUtil.format(anom.amount, currency)}</span>
              </div>
              <p class="text-xs text-secondary mt-1">${FormatUtil.escapeHTML(anom.reason)}</p>
              <span class="text-xs text-muted mt-1 block">${anom.date}</span>
            </div>
          </div>
        `).join('');
      }
    }

    // 5. Spending Patterns
    const patterns = SpendingPatternsAnalyzer.analyze(state);
    const ratioLabelEl = document.getElementById('pattern-ratio-label');
    if (ratioLabelEl) {
      ratioLabelEl.textContent = `${patterns.fixedVsDiscretionary.fixedLabel} / ${patterns.fixedVsDiscretionary.discLabel}`;
    }
    const fixedBarEl = document.getElementById('pattern-bar-fixed');
    if (fixedBarEl) fixedBarEl.style.width = `${patterns.fixedVsDiscretionary.fixedPct}%`;
    const discBarEl = document.getElementById('pattern-bar-disc');
    if (discBarEl) discBarEl.style.width = `${patterns.fixedVsDiscretionary.discPct}%`;

    const surgeEl = document.getElementById('pattern-weekend-surge');
    if (surgeEl) surgeEl.textContent = patterns.surgeFormatted;

    const recRatioEl = document.getElementById('pattern-recurring-ratio');
    if (recRatioEl) recRatioEl.textContent = patterns.recurringFormatted;

    // 6. Projections Forecast
    const projections = CashflowProjections.projectMonths(state, this.forecastHorizon);
    const projNwEl = document.getElementById('forecast-target-networth');
    if (projNwEl) projNwEl.textContent = privacy ? '••••••' : CurrencyUtil.format(projections.targetNetWorth, currency);

    const projSavEl = document.getElementById('forecast-cumulative-savings');
    if (projSavEl) projSavEl.textContent = privacy ? '••••••' : CurrencyUtil.format(projections.cumulativeSavings, currency);

    ChartComponent.renderForecastTrend('forecast-chart-container', this.forecastHorizon);
  }

  static setForecastHorizon(months) {
    this.forecastHorizon = months;
    this.render();
  }

  static bindSimulator() {
    const diningCutSlider = document.getElementById('sim-dining-cut');
    const incomeBoostSlider = document.getElementById('sim-income-boost');
    const newDebtSlider = document.getElementById('sim-new-debt');

    const updateSim = () => {
      const diningCutPct = parseFloat(diningCutSlider?.value || 0);
      const incomeIncrease = parseFloat(incomeBoostSlider?.value || 0);
      const newMonthlyDebt = parseFloat(newDebtSlider?.value || 0);

      const diningValEl = document.getElementById('sim-dining-val');
      if (diningValEl) diningValEl.textContent = `${diningCutPct}%`;

      const incomeValEl = document.getElementById('sim-income-val');
      if (incomeValEl) incomeValEl.textContent = `+$${incomeIncrease}/mo`;

      const debtValEl = document.getElementById('sim-debt-val');
      if (debtValEl) debtValEl.textContent = `+$${newMonthlyDebt}/mo`;

      const results = DecisionEngine.evaluateScenario(store.getState(), {
        diningCutPct,
        incomeIncrease,
        newMonthlyDebt
      });

      const diffEl = document.getElementById('sim-result-diff');
      if (diffEl) {
        diffEl.textContent = `${results.annualDifference >= 0 ? '+' : '-'}$${Math.abs(results.annualDifference).toFixed(2)}`;
        diffEl.className = `text-2xl font-bold mt-1 ${results.annualDifference >= 0 ? 'text-success' : 'text-danger'}`;
      }

      const simRunwayEl = document.getElementById('sim-result-runway');
      if (simRunwayEl) {
        simRunwayEl.textContent = `${results.simulatedRunway} Months`;
      }
    };

    diningCutSlider?.addEventListener('input', updateSim);
    incomeBoostSlider?.addEventListener('input', updateSim);
    newDebtSlider?.addEventListener('input', updateSim);

    // Initial evaluation
    updateSim();
  }

  static openSimulatorModal() {
    const modal = document.getElementById('simulator-modal');
    if (modal && typeof modal.showModal === 'function') {
      modal.showModal();
    }
  }

  static resetSimulation() {
    const diningCutSlider = document.getElementById('sim-dining-cut');
    const incomeBoostSlider = document.getElementById('sim-income-boost');
    const newDebtSlider = document.getElementById('sim-new-debt');

    if (diningCutSlider) diningCutSlider.value = 0;
    if (incomeBoostSlider) incomeBoostSlider.value = 0;
    if (newDebtSlider) newDebtSlider.value = 0;

    const event = new Event('input', { bubbles: true });
    diningCutSlider?.dispatchEvent(event);
  }
}
