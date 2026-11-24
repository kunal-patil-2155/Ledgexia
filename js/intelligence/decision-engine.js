/**
 * Intelligence Engine: Financial Decision Sandbox Engine
 * Simulates "What-If" fiscal scenarios (spending cuts, income increases, new debt) with multi-horizon impact analysis.
 */

export class DecisionEngine {
  /**
   * Evaluate a "What-If" scenario against active baseline state
   * @param {Object} state - current app state
   * @param {Object} scenario - { diningCutPct, incomeIncrease, newMonthlyDebt }
   * @returns {Object} simulation results
   */
  static evaluateScenario(state = {}, scenario = {}) {
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];

    const diningCutPct = parseFloat(scenario.diningCutPct || 0);
    const incomeIncrease = parseFloat(scenario.incomeIncrease || 0);
    const newMonthlyDebt = parseFloat(scenario.newMonthlyDebt || 0);

    // Compute baseline monthly averages
    let monthlyIncome = 0;
    let monthlyExpense = 0;
    let diningSpend = 0;

    transactions.forEach(t => {
      const amt = parseFloat(t.amount) || 0;
      if (t.type === 'income') monthlyIncome += amt;
      if (t.type === 'expense') {
        monthlyExpense += amt;
        const cat = (t.category || '').toLowerCase();
        if (cat.includes('din') || cat.includes('social') || cat.includes('food') || cat.includes('entert')) {
          diningSpend += amt;
        }
      }
    });

    const baselineMonthlySavings = monthlyIncome - monthlyExpense;

    // Apply adjustments
    const monthlyDiningSavings = diningSpend * (diningCutPct / 100);
    const adjustedMonthlyExpense = Math.max(0, monthlyExpense - monthlyDiningSavings + newMonthlyDebt);
    const adjustedMonthlyIncome = monthlyIncome + incomeIncrease;
    const adjustedMonthlySavings = adjustedMonthlyIncome - adjustedMonthlyExpense;

    const monthlyDelta = adjustedMonthlySavings - baselineMonthlySavings;
    const annualDifference = monthlyDelta * 12;
    const threeYearDifference = monthlyDelta * 36;

    // Runway impact
    const liquidCash = accounts.reduce((sum, a) => {
      return (a.type === 'checking' || a.type === 'savings' || a.type === 'cash') ? sum + a.balance : sum;
    }, 0);

    const baselineRunway = monthlyExpense > 0 ? +(liquidCash / monthlyExpense).toFixed(1) : (liquidCash > 0 ? 12.0 : 0.0);
    const simulatedRunway = adjustedMonthlyExpense > 0 ? +(liquidCash / adjustedMonthlyExpense).toFixed(1) : (liquidCash > 0 ? 12.0 : 0.0);

    return {
      monthlyDelta,
      annualDifference,
      threeYearDifference,
      baselineMonthlySavings,
      adjustedMonthlySavings,
      baselineRunway,
      simulatedRunway,
      runwayDelta: +(simulatedRunway - baselineRunway).toFixed(1),
      summaryText: annualDifference >= 0 
        ? `This scenario increases your annual wealth generation by $${annualDifference.toFixed(2)} with a runway of ${simulatedRunway} months.`
        : `This scenario increases monthly obligation load, reducing annual wealth accumulation by $${Math.abs(annualDifference).toFixed(2)}.`,
      metadata: {
        calculation: 'Deterministic scenario simulation: Adjusts baseline income, dining spend cut, and recurring debt load',
        supportingData: { monthlyIncome, monthlyExpense, diningSpend, liquidCash, diningCutPct, incomeIncrease, newMonthlyDebt },
        timeWindow: '12-month and 36-month horizon extrapolation',
        hasSufficientData: transactions.length >= 3,
        assumptions: ['Scenario changes hold constant over 12-36 months', 'Non-dining expenses remain constant'],
        limitations: transactions.length < 3 ? ['Baseline averages derived from limited transaction history'] : []
      }
    };
  }
}
