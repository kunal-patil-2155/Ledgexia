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

    if (monthlyIncome === 0) monthlyIncome = 5000;
    if (monthlyExpense === 0) monthlyExpense = 3200;
    if (diningSpend === 0) diningSpend = 650;

    const baselineMonthlySavings = monthlyIncome - monthlyExpense;

    // Apply adjustments
    const monthlyDiningSavings = diningSpend * (diningCutPct / 100);
    const adjustedMonthlyExpense = Math.max(500, monthlyExpense - monthlyDiningSavings + newMonthlyDebt);
    const adjustedMonthlyIncome = monthlyIncome + incomeIncrease;
    const adjustedMonthlySavings = adjustedMonthlyIncome - adjustedMonthlyExpense;

    const monthlyDelta = adjustedMonthlySavings - baselineMonthlySavings;
    const annualDifference = monthlyDelta * 12;
    const threeYearDifference = monthlyDelta * 36;

    // Runway impact
    let liquidCash = accounts.reduce((sum, a) => {
      return (a.type === 'checking' || a.type === 'savings' || a.type === 'cash') ? sum + a.balance : sum;
    }, 0);
    if (liquidCash === 0) liquidCash = 25000;

    const baselineRunway = +(liquidCash / monthlyExpense).toFixed(1);
    const simulatedRunway = +(liquidCash / adjustedMonthlyExpense).toFixed(1);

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
        : `This scenario increases monthly obligation load, reducing annual wealth accumulation by $${Math.abs(annualDifference).toFixed(2)}.`
    };
  }
}
