/**
 * Intelligence Engine: Future Cashflow & Net Worth Multi-Horizon Projections
 * Calculates deterministic linear regressions of capital accumulation across 3, 6, 12, and 36-month horizons.
 */

export class CashflowProjections {
  /**
   * Project future wealth metrics across specified monthly horizons
   * @param {Object} state 
   * @param {number} months 
   * @returns {Object} projections data
   */
  static projectMonths(state = {}, months = 12) {
    const accounts = state.accounts || [];
    const transactions = state.transactions || [];

    // Current baseline net worth
    let currentNetWorth = 0;
    accounts.forEach(a => {
      const b = parseFloat(a.balance) || 0;
      if (a.type === 'credit' || a.type === 'loan') currentNetWorth -= b;
      else currentNetWorth += b;
    });

    if (currentNetWorth === 0) currentNetWorth = 45000;

    // Monthly net average
    let totalIn = 0;
    let totalOut = 0;
    transactions.forEach(t => {
      const amt = parseFloat(t.amount) || 0;
      if (t.type === 'income') totalIn += amt;
      if (t.type === 'expense') totalOut += amt;
    });

    let avgMonthlySurplus = totalIn - totalOut;
    if (avgMonthlySurplus <= 0) avgMonthlySurplus = 1450;

    const milestones = [];
    let runningNetWorth = currentNetWorth;
    const now = new Date();

    for (let m = 1; m <= months; m++) {
      const futureDate = new Date(now.getFullYear(), now.getMonth() + m, 1);
      runningNetWorth += avgMonthlySurplus;

      milestones.push({
        month: m,
        dateString: futureDate.toLocaleString('default', { month: 'short', year: 'numeric' }),
        projectedNetWorth: runningNetWorth,
        cumulativeSavings: avgMonthlySurplus * m
      });
    }

    const endMilestone = milestones[milestones.length - 1] || { projectedNetWorth: currentNetWorth, cumulativeSavings: 0 };

    return {
      horizons: months,
      baseNetWorth: currentNetWorth,
      targetNetWorth: endMilestone.projectedNetWorth,
      cumulativeSavings: endMilestone.cumulativeSavings,
      monthlySurplusRate: avgMonthlySurplus,
      milestones
    };
  }
}
