/**
 * Ledgexia Financial Math & Percentage Formula Utilities
 */

export class FinanceMath {
  static percentageChange(previous, current) {
    if (!previous || previous === 0) return 0;
    return ((current - previous) / Math.abs(previous)) * 100;
  }

  static calculateBudgetRatio(spent, allocated) {
    if (!allocated || allocated === 0) return 0;
    return Math.min(spent / allocated, 1);
  }
}
