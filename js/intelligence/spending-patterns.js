/**
 * Intelligence Engine: Behavioral Spending Patterns Analyzer
 * Computes deterministic temporal and structural distributions (fixed vs discretionary, weekend vs weekday, peak days).
 */

export class SpendingPatternsAnalyzer {
  /**
   * Analyze transaction spending habits
   * @param {Object} state 
   * @returns {Object} pattern metrics
   */
  static analyze(state = {}) {
    const transactions = state.transactions || [];
    const expenses = transactions.filter(t => t.type === 'expense');

    let fixedSpend = 0;
    let discSpend = 0;
    let weekdaySpend = 0;
    let weekendSpend = 0;
    let weekdayCount = 0;
    let weekendCount = 0;

    const dayTotals = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 };
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    expenses.forEach(t => {
      const amt = parseFloat(t.amount) || 0;
      const d = new Date(t.date);
      const dayIdx = d.getDay();
      const dayName = dayNames[dayIdx];

      dayTotals[dayName] = (dayTotals[dayName] || 0) + amt;

      if (dayIdx === 0 || dayIdx === 6) {
        weekendSpend += amt;
        weekendCount++;
      } else {
        weekdaySpend += amt;
        weekdayCount++;
      }

      const cat = (t.category || '').toLowerCase();
      // Housing, Utilities, Subscriptions, Insurance, Groceries as fixed
      if (cat.includes('hous') || cat.includes('rent') || cat.includes('util') || cat.includes('subscript') || cat.includes('grocer') || cat.includes('infrastruct')) {
        fixedSpend += amt;
      } else {
        discSpend += amt;
      }
    });

    const totalExpense = fixedSpend + discSpend;
    const fixedPct = totalExpense > 0 ? Math.round((fixedSpend / totalExpense) * 100) : 0;
    const discPct = totalExpense > 0 ? 100 - fixedPct : 0;

    // Daily averages
    const avgWeekday = weekdayCount > 0 ? weekdaySpend / 5 : 0;
    const avgWeekend = weekendCount > 0 ? weekendSpend / 2 : 0;
    const surgeRatio = avgWeekday > 0 ? ((avgWeekend - avgWeekday) / avgWeekday) * 100 : 0;

    // Peak day
    let peakDay = 'None';
    let maxDaySpend = 0;
    Object.entries(dayTotals).forEach(([day, sum]) => {
      if (sum > maxDaySpend) {
        maxDaySpend = sum;
        peakDay = day;
      }
    });

    const recurring = state.recurring || [];
    const recurringMonthly = recurring.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    const recurringPct = totalExpense > 0 ? Math.min(100, Math.round((recurringMonthly / totalExpense) * 100)) : 0;

    return {
      fixedVsDiscretionary: {
        fixedPct,
        discPct,
        fixedLabel: `${fixedPct}% Fixed`,
        discLabel: `${discPct}% Discretionary`
      },
      weekendSurgePct: Math.round(surgeRatio),
      surgeFormatted: `${surgeRatio >= 0 ? '+' : ''}${Math.round(surgeRatio)}% vs Weekdays`,
      peakDay,
      recurringRatioPct: recurringPct,
      recurringFormatted: `${recurringPct}% Automated`,
      metadata: {
        calculation: 'Deterministic distribution of fixed vs discretionary categories and weekend vs weekday volume',
        supportingData: { fixedSpend, discSpend, weekdaySpend, weekendSpend, recurringMonthly, totalExpense },
        timeWindow: 'Cleared expenses history',
        hasSufficientData: expenses.length >= 3,
        assumptions: ['Housing, Utilities, Subscriptions, Groceries classified as fixed baseline burn'],
        limitations: expenses.length < 3 ? ['Limited expense transactions to establish day-of-week variance'] : []
      }
    };
  }
}
