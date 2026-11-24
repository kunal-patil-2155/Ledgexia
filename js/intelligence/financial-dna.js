/**
 * Intelligence Engine: Deterministic Financial DNA Persona Profiler
 * Analyzes cashflow velocity, savings consistency, and risk exposure to classify fiscal archetype.
 */

export class FinancialDNA {
  /**
   * Determine persona profile from active state
   * @param {Object} state 
   * @returns {Object} DNA profile
   */
  static getProfile(state = {}) {
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];

    let income = 0;
    let expense = 0;
    transactions.forEach(t => {
      const amt = parseFloat(t.amount) || 0;
      if (t.type === 'income') income += amt;
      if (t.type === 'expense') expense += amt;
    });

    const savingsRate = income > 0 ? Math.max(0, (income - expense) / income) : 0;

    let totalAssets = 0;
    let totalLiabilities = 0;
    let liquidCash = 0;
    accounts.forEach(a => {
      const b = parseFloat(a.balance) || 0;
      if (a.type === 'credit' || a.type === 'loan') totalLiabilities += b;
      else {
        totalAssets += b;
        if (a.type === 'checking' || a.type === 'savings' || a.type === 'cash') liquidCash += b;
      }
    });

    const debtRatio = totalAssets > 0 ? totalLiabilities / totalAssets : (totalLiabilities > 0 ? 1.0 : 0.0);
    const runwayMonths = expense > 0 ? +(liquidCash / expense).toFixed(1) : (liquidCash > 0 ? 12.0 : 0.0);

    const metadata = {
      calculation: 'Classification into 4 fiscal archetypes based on savings rate, debt ratio, and liquid runway buffer',
      supportingData: { income, expense, savingsRate, debtRatio, runwayMonths, totalAssets, liquidCash },
      timeWindow: 'Cumulative ledger records',
      hasSufficientData: transactions.length >= 3,
      assumptions: ['Behavioral classification reflects cleared historical spending vs income'],
      limitations: transactions.length < 3 ? ['Insufficient transaction history; default profile may adjust as more records clear'] : []
    };

    if (savingsRate >= 0.28 && debtRatio <= 0.15) {
      return {
        archetype: 'Disciplined Accumulator',
        traitTitle: 'Systematic Capital Growth',
        description: 'You consistently convert a significant percentage of gross earnings into liquid savings and capital reserves. Your debt footprint is exceptionally low.',
        riskTolerance: 'Prudent Wealth Preservation',
        primaryStrength: 'High compounding potential and systematic expenditure discipline.',
        keyVulnerability: 'Potential under-allocation to higher-yield growth assets due to cash conservatism.',
        metadata
      };
    } else if (totalAssets > 80000 && debtRatio <= 0.35) {
      return {
        archetype: 'Strategic Optimizer',
        traitTitle: 'Balanced Capital Efficiency',
        description: 'You maintain diversified asset allocations across liquid accounts and investment holdings while managing calculated credit leverage.',
        riskTolerance: 'Moderate Long-Term Growth',
        primaryStrength: 'Broad portfolio coverage and high liquidity agility.',
        keyVulnerability: 'Susceptibility to cashflow drag from multiple concurrent recurring obligations.',
        metadata
      };
    } else if (runwayMonths >= 8) {
      return {
        archetype: 'Fortified Conservative',
        traitTitle: 'High Liquidity Security',
        description: 'You maintain an ironclad emergency reserve covering many months of baseline burn. Peace of mind and capital safety dominate your decisions.',
        riskTolerance: 'Capital Preservation',
        primaryStrength: 'Total immunity to unexpected economic or career disruptions.',
        keyVulnerability: 'Inflation decay on oversized non-invested cash balances.',
        metadata
      };
    } else {
      return {
        archetype: 'Agile Explorer',
        traitTitle: 'Active Flow Velocity',
        description: 'You prioritize current operational lifestyle investments and flexible spending over structured recurring savings.',
        riskTolerance: 'Adaptive Opportunity Seeking',
        primaryStrength: 'High lifestyle adaptability and tactical spending freedom.',
        keyVulnerability: 'Limited liquidity buffer during unforeseen financial headwinds.',
        metadata
      };
    }
  }
}
