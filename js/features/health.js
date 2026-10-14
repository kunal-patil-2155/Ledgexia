/**
 * Ledgexia Financial Health Score Algorithm Engine
 * Computes deterministic 0-100 score based on savings rate, emergency reserve coverage, and budget adherence.
 */

export class FinancialHealthEngine {
  static calculate(state) {
    const transactions = state.transactions || [];
    const accounts = state.accounts || [];
    const budgets = state.budgets || [];

    // 1. Calculate Monthly Income vs Expense
    let income = 0;
    let expense = 0;
    transactions.forEach(tx => {
      if (tx.type === 'income') income += Number(tx.amount) || 0;
      else if (tx.type === 'expense') expense += Number(tx.amount) || 0;
    });

    const netCashflow = income - expense;
    const savingsRate = income > 0 ? Math.max(0, ((income - expense) / income) * 100) : 0;

    // 2. Savings Rate Score (0-35 pts)
    let savingsScore = Math.min(35, (savingsRate / 40) * 35);

    // 3. Emergency Coverage Score (0-35 pts)
    const liquidBalance = accounts.reduce((acc, a) => acc + (Number(a.balance) || 0), 0);
    const monthlyBurn = expense > 0 ? expense : 2500; // default benchmark
    const runwayMonths = liquidBalance / monthlyBurn;
    let runwayScore = Math.min(35, (runwayMonths / 6) * 35);

    // 4. Budget Adherence Score (0-30 pts)
    let budgetScore = 30;
    if (budgets.length > 0) {
      let passedBudgets = 0;
      budgets.forEach(b => {
        const spent = Number(b.spent) || 0;
        const allocated = Number(b.allocated || b.limit) || 1;
        if (spent <= allocated) passedBudgets++;
      });
      budgetScore = (passedBudgets / budgets.length) * 30;
    }

    const totalScore = Math.min(100, Math.round(savingsScore + runwayScore + budgetScore));

    let rating = 'Healthy';
    if (totalScore >= 85) rating = 'Excellent';
    else if (totalScore >= 70) rating = 'Healthy';
    else if (totalScore >= 55) rating = 'Good';
    else if (totalScore >= 40) rating = 'Needs Attention';
    else rating = 'Critical';

    return {
      score: totalScore,
      rating,
      savingsRate: parseFloat(savingsRate.toFixed(1)),
      runwayMonths: parseFloat(runwayMonths.toFixed(1)),
      netCashflow
    };
  }
}
