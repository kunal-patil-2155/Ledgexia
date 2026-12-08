/**
 * Ledgexia Savings Goal Planning & Milestone Analytics
 * Provides contribution planning, required monthly/weekly savings calculators,
 * milestone tracking (25%, 50%, 75%, 100%), and status evaluations.
 */

export class GoalCalculator {
  /**
   * Calculate contribution plan and timeline projections for a goal.
   *
   * @param {Object} goal
   * @param {Date} [referenceDate]
   * @returns {{
   *   targetAmount: number,
   *   currentAmount: number,
   *   remainingAmount: number,
   *   percentage: number,
   *   targetDate: string,
   *   monthsRemaining: number,
   *   weeksRemaining: number,
   *   suggestedMonthly: number,
   *   suggestedWeekly: number,
   *   isDeadlinePassed: boolean,
   *   isComplete: boolean,
   *   planSummary: string
   * }}
   */
  static calculatePlanning(goal, referenceDate = new Date()) {
    const targetAmount = Math.max(0, Number(goal?.targetAmount || 1000));
    const currentAmount = Math.max(0, Number(goal?.currentAmount || 0));
    const remainingAmount = Math.max(0, Math.round((targetAmount - currentAmount) * 100) / 100);
    const percentage = targetAmount > 0
      ? Math.min(100, Math.round((currentAmount / targetAmount) * 100))
      : 100;

    const refDate = referenceDate instanceof Date && !isNaN(referenceDate.getTime())
      ? referenceDate
      : (typeof referenceDate === 'string' && !isNaN(new Date(referenceDate).getTime())
          ? new Date(referenceDate.includes('T') ? referenceDate : referenceDate + 'T00:00:00Z')
          : new Date('2026-08-15T00:00:00Z'));

    const refDateStr = refDate.toISOString().split('T')[0];
    const targetDate = String(goal?.targetDate || '2026-12-31').slice(0, 10);

    const isDeadlinePassed = refDateStr > targetDate && remainingAmount > 0;
    const isComplete = currentAmount >= targetAmount;

    let monthsRemaining = 1;
    let weeksRemaining = 4;

    if (!isDeadlinePassed && !isComplete) {
      const targetTime = new Date(targetDate + 'T23:59:59Z').getTime();
      const refTime = new Date(refDateStr + 'T00:00:00Z').getTime();
      const diffMs = Math.max(0, targetTime - refTime);
      const diffDays = Math.max(1, Math.round(diffMs / 86400000));

      const targetYear = parseInt(targetDate.slice(0, 4), 10);
      const targetMonth = parseInt(targetDate.slice(5, 7), 10);
      const refYear = parseInt(refDateStr.slice(0, 4), 10);
      const refMonth = parseInt(refDateStr.slice(5, 7), 10);
      const rawMonthDiff = (targetYear - refYear) * 12 + (targetMonth - refMonth);

      monthsRemaining = Math.max(1, rawMonthDiff > 0 ? rawMonthDiff : Math.round(diffDays / 30.4375));
      weeksRemaining = Math.max(1, Math.round(diffDays / 7));
    }

    const suggestedMonthly = remainingAmount > 0 && !isDeadlinePassed
      ? Math.ceil(remainingAmount / monthsRemaining)
      : remainingAmount;

    const suggestedWeekly = remainingAmount > 0 && !isDeadlinePassed
      ? Math.round((remainingAmount / weeksRemaining) * 100) / 100
      : remainingAmount;

    let planSummary = '';
    if (isComplete) {
      planSummary = 'Goal target achieved!';
    } else if (isDeadlinePassed) {
      planSummary = `Deadline passed on ${targetDate}. $${remainingAmount} remaining.`;
    } else {
      planSummary = `Estimated Plan: $${suggestedMonthly}/mo (${monthsRemaining} mo remaining)`;
    }

    return {
      targetAmount,
      currentAmount,
      remainingAmount,
      percentage,
      targetDate,
      monthsRemaining,
      weeksRemaining,
      suggestedMonthly,
      suggestedWeekly,
      suggestedMonthlyContribution: suggestedMonthly,
      suggestedWeeklyContribution: suggestedWeekly,
      targetDate,
      monthsRemaining,
      weeksRemaining,
      suggestedMonthly,
      suggestedWeekly,
      isDeadlinePassed,
      isComplete,
      planSummary
    };
  }

  /**
   * Evaluate which milestone thresholds (25%, 50%, 75%, 100%) are achieved.
   *
   * @param {number} percentage
   * @returns {string[]} e.g. ['25%', '50%']
   */
  static getAchievedMilestones(percentage) {
    const milestones = [];
    const thresholds = [25, 50, 75, 100];
    for (const t of thresholds) {
      if (percentage >= t) {
        milestones.push(`${t}%`);
      }
    }
    return milestones;
  }
}
