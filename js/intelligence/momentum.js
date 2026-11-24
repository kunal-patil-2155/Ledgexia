/**
 * Intelligence Engine: Wealth Momentum Velocity Index
 * Measures month-over-month acceleration and trajectory of capital accumulation.
 */

export class FinancialMomentum {
  /**
   * Compute wealth momentum index
   * @param {Object} state 
   * @returns {Object} momentum metrics
   */
  static compute(state = {}) {
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];

    // Calculate trailing 30-day savings vs previous period
    const now = new Date();
    let currentPeriodSavings = 0;
    let priorPeriodSavings = 0;

    transactions.forEach(t => {
      const d = new Date(t.date);
      const daysAgo = (now - d) / (1000 * 60 * 60 * 24);
      const amt = parseFloat(t.amount) || 0;
      const delta = t.type === 'income' ? amt : -amt;

      if (daysAgo <= 30) {
        currentPeriodSavings += delta;
      } else if (daysAgo <= 60) {
        priorPeriodSavings += delta;
      }
    });

    let percentageGrowth = 0;
    let trend = 'steady';
    let score = 5.0;

    if (priorPeriodSavings !== 0) {
      percentageGrowth = +(((currentPeriodSavings - priorPeriodSavings) / Math.abs(priorPeriodSavings)) * 100).toFixed(1);
    } else if (currentPeriodSavings > 0) {
      percentageGrowth = 100.0;
    } else {
      percentageGrowth = 0.0;
    }

    if (percentageGrowth > 5) {
      trend = 'accelerating';
      score = Math.min(10, 7.5 + (percentageGrowth / 20));
    } else if (percentageGrowth >= -5) {
      trend = 'steady';
      score = 7.0;
    } else {
      trend = 'decelerating';
      score = Math.max(1.0, 6.0 + (percentageGrowth / 20));
    }

    return {
      score: +score.toFixed(1),
      trend,
      percentageChange: percentageGrowth,
      currentMonthlySavings: currentPeriodSavings,
      priorMonthlySavings: priorPeriodSavings,
      monthlyVelocityFormatted: `${percentageGrowth >= 0 ? '+' : ''}${percentageGrowth}% / mo`,
      statusSummary: trend === 'accelerating'
        ? 'Capital velocity is compounding ahead of historical benchmarks.'
        : trend === 'steady'
        ? 'Wealth accumulation is tracking in lockstep with expected baseline targets.'
        : 'Outflow velocity increased relative to prior period inflows.',
      metadata: {
        calculation: 'Velocity of savings comparing trailing 30-day net cashflow against prior 31-60 day net cashflow',
        supportingData: { currentPeriodSavings, priorPeriodSavings, percentageGrowth },
        timeWindow: 'Trailing 60 days (current 30d vs prior 30d)',
        hasSufficientData: (currentPeriodSavings !== 0 || priorPeriodSavings !== 0),
        assumptions: ['30-day cycles capture typical monthly billing cadence'],
        limitations: (currentPeriodSavings === 0 && priorPeriodSavings === 0) ? ['No cashflow activity in trailing 60-day window'] : []
      }
    };
  }
}
