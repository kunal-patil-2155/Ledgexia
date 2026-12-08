/**
 * Ledgexia Budget Engine & Calculation Utilities
 * Provides period parsing, cross-period transaction isolation, deterministic rollover policies,
 * daily spending pace forecasting, and multi-currency budgeting calculations.
 */

export class BudgetCalculator {
  static getPeriodDateRange(periodType = 'monthly', period = '2026-08', customStart = null, customEnd = null) {
    return this.parsePeriod(period, periodType, customStart, customEnd);
  }

  static parsePeriodRange(period = '2026-08', periodType = 'monthly') {
    let customStart = null;
    let customEnd = null;
    if (typeof period === 'string' && period.includes(':')) {
      const parts = period.split(':');
      customStart = parts[0];
      customEnd = parts[1];
      periodType = 'custom';
    }
    const range = this.parsePeriod(period, periodType, customStart, customEnd);
    return {
      start: range.startDate,
      end: range.endDate,
      startDate: range.startDate,
      endDate: range.endDate,
      totalDays: range.totalDays,
      label: range.label
    };
  }

  static getDaysInPeriod(period = '2026-08', periodType = 'monthly') {
    return this.parsePeriod(period, periodType).totalDays;
  }

  static calculateBudget(budget, transactions = [], allBudgets = [], accounts = [], defaultCurrency = 'USD') {
    const metrics = this.computeBudgetMetrics(budget, allBudgets, transactions, accounts, defaultCurrency);
    return {
      ...metrics,
      daysInPeriod: metrics.range.totalDays,
      periodRange: { start: metrics.range.startDate, end: metrics.range.endDate }
    };
  }

  static calculatePeriodSpend(budget, transactions = [], accounts = [], defaultCurrency = 'USD') {
    return this.calculateSpent(budget, transactions, accounts, defaultCurrency);
  }

  static calculatePace(budget, spent, totalDays = 31, elapsedDays = 1) {
    const allocated = Number(budget.allocated || budget.limit || 0);
    const safeElapsed = Math.max(1, elapsedDays);
    const velocity = Math.round((spent / safeElapsed) * 100) / 100;
    const projectedSpend = Math.round(velocity * totalDays * 100) / 100;
    const projectedOverspend = Math.max(0, Math.round((projectedSpend - allocated) * 100) / 100);
    const isOnTrack = projectedSpend <= allocated;
    return {
      velocity,
      projectedSpend,
      projectedOverspend,
      isOnTrack
    };
  }

  static calculatePaceVelocity(budget, referenceDate = new Date(), transactions = [], allBudgets = []) {
    return this.computeBudgetMetrics(budget, allBudgets, transactions, [], 'USD', referenceDate);
  }

  /**
   * Parse period identifier or explicit range into comprehensive date metrics.
   * Handles leap years, month end boundaries, weekly ISO intervals, and quarterly boundaries.
   *
   * @param {string} period e.g. "2026-08", "2026-Q3", "2026-W34", "custom"
   * @param {string} periodType "monthly" | "weekly" | "quarterly" | "custom"
   * @param {string} [customStart] YYYY-MM-DD
   * @param {string} [customEnd] YYYY-MM-DD
   * @param {Date} [referenceDate] defaults to current date
   * @returns {{
   *   period: string,
   *   periodType: string,
   *   startDate: string,
   *   endDate: string,
   *   totalDays: number,
   *   elapsedDays: number,
   *   daysRemaining: number,
   *   isCurrent: boolean,
   *   isPast: boolean,
   *   isFuture: boolean,
   *   label: string
   * }}
   */
  static parsePeriod(period = '2026-08', periodType = 'monthly', customStart = null, customEnd = null, referenceDate = new Date()) {
    let startDate = '';
    let endDate = '';
    let label = '';
    let resolvedType = periodType;

    const refDateStr = referenceDate instanceof Date && !isNaN(referenceDate.getTime())
      ? referenceDate.toISOString().split('T')[0]
      : '2026-08-15';

    // Auto-detect period type from string format if not explicitly custom
    if (customStart && customEnd) {
      resolvedType = 'custom';
      startDate = customStart;
      endDate = customEnd;
      label = `${customStart} to ${customEnd}`;
    } else if (typeof period === 'string' && /^\d{4}-Q[1-4]$/i.test(period.trim())) {
      resolvedType = 'quarterly';
      const [yearStr, qStr] = period.trim().toUpperCase().split('-');
      const year = parseInt(yearStr, 10);
      const q = parseInt(qStr.replace('Q', ''), 10);

      const quarterRanges = {
        1: { startMonth: '01', endMonth: '03', endDay: '31', name: 'Q1 (Jan - Mar)' },
        2: { startMonth: '04', endMonth: '06', endDay: '30', name: 'Q2 (Apr - Jun)' },
        3: { startMonth: '07', endMonth: '09', endDay: '30', name: 'Q3 (Jul - Sep)' },
        4: { startMonth: '10', endMonth: '12', endDay: '31', name: 'Q4 (Oct - Dec)' }
      };

      const qInfo = quarterRanges[q] || quarterRanges[3];
      startDate = `${year}-${qInfo.startMonth}-01`;
      endDate = `${year}-${qInfo.endMonth}-${qInfo.endDay}`;
      label = `${year} ${qInfo.name}`;
    } else if (typeof period === 'string' && /^\d{4}-W\d{1,2}$/i.test(period.trim())) {
      resolvedType = 'weekly';
      const parts = period.trim().toUpperCase().split('-W');
      const year = parseInt(parts[0], 10);
      const week = parseInt(parts[1], 10);

      // Simple ISO week boundary calculation
      const jan4 = new Date(Date.UTC(year, 0, 4));
      const dayOfWeek = jan4.getUTCDay() || 7; // Monday is 1, Sunday is 7
      const firstMonday = new Date(jan4.getTime() - (dayOfWeek - 1) * 86400000);
      const weekStart = new Date(firstMonday.getTime() + (week - 1) * 7 * 86400000);
      const weekEnd = new Date(weekStart.getTime() + 6 * 86400000);

      startDate = weekStart.toISOString().split('T')[0];
      endDate = weekEnd.toISOString().split('T')[0];
      label = `Week ${week}, ${year} (${startDate} – ${endDate})`;
    } else {
      // Default to Monthly YYYY-MM
      resolvedType = 'monthly';
      const cleanPeriod = (typeof period === 'string' && /^\d{4}-\d{2}$/.test(period.trim()))
        ? period.trim()
        : '2026-08';

      const [yearStr, monthStr] = cleanPeriod.split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10);

      startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      // Calculate last day using Date UTC to properly respect leap years (e.g. Feb in 2024=29, 2025=28)
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      label = `${monthNames[month - 1] || 'Month'} ${year}`;
    }

    // Days math
    const startMs = new Date(startDate + 'T00:00:00Z').getTime();
    const endMs = new Date(endDate + 'T23:59:59Z').getTime();
    const totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000));

    let elapsedDays = totalDays;
    let isCurrent = false;
    let isPast = false;
    let isFuture = false;

    if (refDateStr < startDate) {
      isFuture = true;
      elapsedDays = 0;
    } else if (refDateStr > endDate) {
      isPast = true;
      elapsedDays = totalDays;
    } else {
      isCurrent = true;
      const refMs = new Date(refDateStr + 'T23:59:59Z').getTime();
      elapsedDays = Math.max(1, Math.min(totalDays, Math.round((refMs - startMs) / 86400000)));
    }

    const daysRemaining = Math.max(0, totalDays - elapsedDays);

    return {
      period: period || '2026-08',
      periodType: resolvedType,
      startDate,
      endDate,
      totalDays,
      elapsedDays,
      daysRemaining,
      isCurrent,
      isPast,
      isFuture,
      label
    };
  }

  /**
   * Determine the immediately preceding period identifier for rollover calculations.
   *
   * @param {string} period
   * @param {string} periodType
   * @returns {string|null}
   */
  static getPreviousPeriod(period = '2026-08', periodType = 'monthly') {
    if (!period || typeof period !== 'string') return null;

    if (/^\d{4}-Q[1-4]$/i.test(period.trim())) {
      const [yearStr, qStr] = period.trim().toUpperCase().split('-');
      const year = parseInt(yearStr, 10);
      const q = parseInt(qStr.replace('Q', ''), 10);
      if (q === 1) return `${year - 1}-Q4`;
      return `${year}-Q${q - 1}`;
    }

    if (/^\d{4}-W\d{1,2}$/i.test(period.trim())) {
      const parts = period.trim().toUpperCase().split('-W');
      const year = parseInt(parts[0], 10);
      const week = parseInt(parts[1], 10);
      if (week === 1) return `${year - 1}-W52`;
      return `${year}-W${String(week - 1).padStart(2, '0')}`;
    }

    if (/^\d{4}-\d{2}$/.test(period.trim())) {
      const [yearStr, monthStr] = period.trim().split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10);
      if (month === 1) return `${year - 1}-12`;
      return `${year}-${String(month - 1).padStart(2, '0')}`;
    }

    return null;
  }

  /**
   * Calculate net spending for a category within a strictly bounded period range.
   * Excludes void/deleted transactions, transfers, and income.
   * Subtracts valid category refunds. Enforces currency matching.
   *
   * @param {Object} budget
   * @param {Array} transactions
   * @param {Array} [accounts]
   * @param {string} [defaultCurrency]
   * @param {Object} [periodRange]
   * @returns {number}
   */
  static calculateSpent(budget, transactions = [], accounts = [], defaultCurrency = 'USD', periodRange = null) {
    if (!budget || !Array.isArray(transactions)) return 0;

    const range = periodRange || this.parsePeriod(
      budget.period,
      budget.periodType || 'monthly',
      budget.startDate,
      budget.endDate
    );

    const bgtCategory = String(budget.category || '').trim();
    const bgtPrefix = bgtCategory.split(' ')[0].toLowerCase();
    const bgtCurrency = (budget.currency || defaultCurrency || 'USD').toUpperCase();

    const accountMap = new Map();
    if (Array.isArray(accounts)) {
      accounts.forEach(a => {
        if (a && a.id) accountMap.set(a.id, a);
        if (a && a.name) accountMap.set(a.name, a);
      });
    }

    let expenseTotal = 0;
    let refundTotal = 0;

    for (const tx of transactions) {
      if (!tx || typeof tx !== 'object') continue;

      // Status check: exclude void, deleted, or rejected
      const status = (tx.status || 'cleared').toLowerCase();
      if (status === 'void' || status === 'deleted' || status === 'rejected') continue;

      // Type check: only expense and refund count toward budget spending
      const txType = (tx.type || 'expense').toLowerCase();
      if (txType !== 'expense' && txType !== 'refund') continue;

      // Category check: exact match or prefix match
      const txCat = String(tx.category || '').trim();
      const catMatches = txCat === bgtCategory || txCat.toLowerCase().startsWith(bgtPrefix);
      if (!catMatches) continue;

      // Date check: strictly bounded within period start and end date (YYYY-MM-DD)
      const txDate = String(tx.date || '').slice(0, 10);
      if (!txDate || txDate < range.startDate || txDate > range.endDate) continue;

      // Currency check: isolate to target currency
      const linkedAcc = accountMap.get(tx.accountId) || accountMap.get(tx.account);
      const txCurrency = (tx.currency || linkedAcc?.currency || defaultCurrency || 'USD').toUpperCase();
      if (txCurrency !== bgtCurrency) continue;

      const amt = Number(tx.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;

      if (txType === 'expense') {
        expenseTotal += amt;
      } else if (txType === 'refund') {
        refundTotal += amt;
      }
    }

    const net = Math.max(0, expenseTotal - refundTotal);
    return Math.round(net * 100) / 100;
  }

  /**
   * Deterministically calculate rollover adjustment from the immediately preceding period.
   *
   * @param {Object} budget
   * @param {Array} allBudgets
   * @param {Array} transactions
   * @param {Array} [accounts]
   * @param {string} [defaultCurrency]
   * @returns {number} positive for surplus added, negative for deficit penalty
   */
  static calculateRollover(budget, allBudgets = [], transactions = [], accounts = [], defaultCurrency = 'USD') {
    const policy = (budget?.rolloverPolicy || 'none').toLowerCase();
    if (policy === 'none' || !policy) return 0;

    // Direct mock object support: { limit, spent } or { allocated, spent }
    if (allBudgets && typeof allBudgets === 'object' && !Array.isArray(allBudgets)) {
      const prevAlloc = Number(allBudgets.allocated || allBudgets.limit || 0);
      const prevSpent = Number(allBudgets.spent || 0);
      const netDiff = Math.round((prevAlloc - prevSpent) * 100) / 100;
      if (policy === 'surplus') return netDiff > 0 ? netDiff : 0;
      if (policy === 'deficit') return netDiff < 0 ? netDiff : 0;
      if (policy === 'both') return netDiff;
      return 0;
    }

    const prevPeriodStr = this.getPreviousPeriod(budget.period, budget.periodType || 'monthly');
    if (!prevPeriodStr) return 0;

    // Look for previous budget in same category and currency
    const bgtCategory = String(budget.category || '').trim();
    const bgtCurrency = (budget.currency || defaultCurrency || 'USD').toUpperCase();

    const prevBudget = allBudgets.find(b =>
      b &&
      b.id !== budget.id &&
      String(b.category || '').trim() === bgtCategory &&
      (b.period ? String(b.period || '').trim() === prevPeriodStr : true) &&
      (b.currency ? (b.currency || defaultCurrency).toUpperCase() === bgtCurrency : true)
    );

    let prevAllocated = 0;
    let prevSpent = 0;

    if (prevBudget) {
      prevAllocated = Number(prevBudget.allocated || prevBudget.limit || 0);
      prevSpent = prevBudget.spent !== undefined
        ? Number(prevBudget.spent)
        : this.calculateSpent(prevBudget, transactions, accounts, defaultCurrency);
    } else {
      // If no explicit budget was created in the previous period, use current budget's base limit as baseline
      const prevRange = this.parsePeriod(prevPeriodStr, budget.periodType || 'monthly');
      prevAllocated = Number(budget.allocated || budget.limit || 0);
      prevSpent = this.calculateSpent(
        { category: budget.category, currency: budget.currency, period: prevPeriodStr, periodType: budget.periodType },
        transactions,
        accounts,
        defaultCurrency,
        prevRange
      );
    }

    const netDiff = Math.round((prevAllocated - prevSpent) * 100) / 100;
    let rolloverAmount = 0;

    if (policy === 'surplus' && netDiff > 0) {
      rolloverAmount = netDiff;
    } else if (policy === 'deficit' && netDiff < 0) {
      rolloverAmount = netDiff;
    } else if (policy === 'both') {
      rolloverAmount = netDiff;
    }

    return rolloverAmount;
  }

  /**
   * Compute comprehensive metrics, pace forecasting, rollover, and health indicators for a budget.
   *
   * @param {Object} budget
   * @param {Array} allBudgets
   * @param {Array} transactions
   * @param {Array} [accounts]
   * @param {string} [defaultCurrency]
   * @param {Date} [referenceDate]
   * @returns {Object}
   */
  static computeBudgetMetrics(budget, allBudgets = [], transactions = [], accounts = [], defaultCurrency = 'USD', referenceDate = new Date()) {
    const range = this.parsePeriod(
      budget.period,
      budget.periodType || 'monthly',
      budget.startDate,
      budget.endDate,
      referenceDate
    );

    const baseAllocated = Math.max(0, Number(budget.allocated || budget.limit || 500));
    const rollRes = this.calculateRollover(budget, allBudgets, transactions, accounts, defaultCurrency);
    const rolloverAmount = typeof rollRes === 'object' && rollRes !== null ? rollRes.rolloverAmount : Number(rollRes || 0);
    const effectiveAllocated = Math.max(0, Math.round((baseAllocated + rolloverAmount) * 100) / 100);

    const spent = this.calculateSpent(budget, transactions, accounts, defaultCurrency, range);
    const remaining = Math.round((effectiveAllocated - spent) * 100) / 100;
    const percentage = effectiveAllocated > 0
      ? Math.round((spent / effectiveAllocated) * 100)
      : (spent > 0 ? 100 : 0);

    // Spending pace & velocity analytics
    const calendarPace = range.totalDays > 0
      ? Math.round((range.elapsedDays / range.totalDays) * 100)
      : 100;

    const averageDaily = range.elapsedDays > 0
      ? Math.round((spent / range.elapsedDays) * 100) / 100
      : spent;

    const projectedEndSpend = range.elapsedDays > 0
      ? Math.round(averageDaily * range.totalDays * 100) / 100
      : spent;

    const isOverPace = range.isCurrent && percentage > (calendarPace + 15) && percentage < 100;
    const isExceeded = spent > effectiveAllocated;
    const isWarning = !isExceeded && (percentage >= 80 || (range.isCurrent && projectedEndSpend > effectiveAllocated));

    let status = 'normal';
    let statusLabel = 'Normal';
    let badgeClass = 'badge-success';
    let progressClass = 'progress-bar-success';

    if (isExceeded) {
      status = 'exceeded';
      statusLabel = 'Exceeded';
      badgeClass = 'badge-danger';
      progressClass = 'progress-bar-danger';
    } else if (isWarning) {
      status = 'warning';
      statusLabel = isOverPace ? 'Pacing Fast' : 'Warning';
      badgeClass = 'badge-warning';
      progressClass = 'progress-bar-warning';
    }

    return {
      id: budget.id,
      category: budget.category,
      currency: (budget.currency || defaultCurrency || 'USD').toUpperCase(),
      period: budget.period,
      periodType: range.periodType,
      range,
      baseAllocated,
      rolloverAmount,
      rolloverPolicy: budget.rolloverPolicy || 'none',
      effectiveAllocated,
      spent,
      remaining: Math.max(0, remaining),
      overspendAmount: Math.max(0, -remaining),
      percentage: Math.min(100, percentage),
      rawPercentage: percentage,
      calendarPace,
      averageDaily,
      projectedEndSpend,
      projectedSpend: projectedEndSpend,
      velocity: calendarPace > 0 ? Math.round((percentage / calendarPace) * 100) / 100 : 1.0,
      isOverPace,
      status,
      statusLabel,
      badgeClass,
      progressClass,
      goalId: budget.goalId || null
    };
  }
}
