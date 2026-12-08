import { EmiEngine } from '../emi/emi-engine.js';

export class RepaymentEngine {
  static filterEligibleDebts(liabilities = [], emiSchedules = [], currency = 'USD', strategy = 'avalanche') {
    const eligible = [];
    const excluded = [];
    const activeEmiByLiab = new Map();

    for (const s of emiSchedules) {
      if (s && s.status === 'active' && s.liabilityId) {
        activeEmiByLiab.set(s.liabilityId, s);
      }
    }

    for (const l of liabilities) {
      if (!l || l.status === 'settled' || l.status === 'archived') {
        if (l) excluded.push({ id: l.id, name: l.name, reason: `Status is ${l.status}` });
        continue;
      }
      if ((l.currency || 'USD') !== currency) {
        excluded.push({ id: l.id, name: l.name, reason: `Currency mismatch (${l.currency || 'USD'} !== ${currency})` });
        continue;
      }
      const principalMinor = Number(l.outstandingPrincipalMinor) || 0;
      if (principalMinor <= 0) {
        excluded.push({ id: l.id, name: l.name, reason: 'Zero outstanding principal' });
        continue;
      }
      const hasRate = l.interestRate !== null && l.interestRate !== undefined && Number.isFinite(Number(l.interestRate));
      if ((strategy === 'avalanche' || strategy === 'highest_interest_savings') && !hasRate) {
        excluded.push({ id: l.id, name: l.name, reason: 'Missing interest rate for interest-based ranking' });
        continue;
      }

      const emiSched = activeEmiByLiab.get(l.id);
      const scheduledPaymentMinor = emiSched
        ? (Number(emiSched.emiAmountMinor) || 0)
        : (Number(l.minimumPaymentMinor) || 0);

      eligible.push({
        id: l.id,
        name: l.name,
        type: l.type,
        currency,
        outstandingPrincipalMinor: principalMinor,
        interestRate: hasRate ? Number(l.interestRate) : 0,
        scheduledPaymentMinor,
        hasEmiSchedule: Boolean(emiSched)
      });
    }

    return { eligible, excluded };
  }

  static rankDebts(debts = [], strategy = 'avalanche', customOrderIds = []) {
    const copy = debts.map(d => ({ ...d }));
    if (strategy === 'avalanche' || strategy === 'highest_interest_savings') {
      return copy.sort((a, b) => (b.interestRate - a.interestRate) || (a.outstandingPrincipalMinor - b.outstandingPrincipalMinor));
    }
    if (strategy === 'snowball') {
      return copy.sort((a, b) => (a.outstandingPrincipalMinor - b.outstandingPrincipalMinor) || (b.interestRate - a.interestRate));
    }
    if (strategy === 'custom') {
      const orderMap = new Map(customOrderIds.map((id, idx) => [id, idx]));
      return copy.sort((a, b) => {
        const idxA = orderMap.has(a.id) ? orderMap.get(a.id) : Number.MAX_SAFE_INTEGER;
        const idxB = orderMap.has(b.id) ? orderMap.get(b.id) : Number.MAX_SAFE_INTEGER;
        return idxA - idxB;
      });
    }
    return copy;
  }

  static simulateRepayment({
    liabilities = [],
    emiSchedules = [],
    currency = 'USD',
    strategy = 'avalanche',
    monthlyExtraMinor = 0,
    oneTimeExtraMinor = 0,
    startDate = EmiEngine.formatLocalDate(new Date()),
    customOrderIds = [],
    maxMonths = 360
  }) {
    const mExtra = Number(monthlyExtraMinor) || 0;
    const oExtra = Number(oneTimeExtraMinor) || 0;
    if (!Number.isInteger(mExtra) || mExtra < 0) throw new Error('monthlyExtraMinor must be a non-negative integer');
    if (!Number.isInteger(oExtra) || oExtra < 0) throw new Error('oneTimeExtraMinor must be a non-negative integer');

    const { eligible, excluded } = this.filterEligibleDebts(liabilities, emiSchedules, currency, strategy);
    const ranked = this.rankDebts(eligible, strategy, customOrderIds);

    if (ranked.length === 0) {
      return {
        currency,
        strategy,
        eligibleCount: 0,
        excluded,
        months: 0,
        debtFreeDate: startDate,
        totalStartingDebtMinor: 0,
        totalInterestMinor: 0,
        totalExtraMinor: 0,
        totalRepaidMinor: 0,
        payoffOrder: [],
        timelines: []
      };
    }

    const state = ranked.map(d => ({
      ...d,
      remainingMinor: d.outstandingPrincipalMinor,
      interestPaidMinor: 0,
      principalPaidMinor: 0,
      extraPaidMinor: 0,
      paidOffMonth: null,
      paidOffDate: null
    }));

    const totalStartingDebtMinor = state.reduce((s, d) => s + d.outstandingPrincipalMinor, 0);
    let totalInterestMinor = 0;
    let totalExtraMinor = 0;
    let totalRepaidMinor = 0;
    let month = 0;
    const payoffOrder = [];

    while (month < maxMonths && state.some(d => d.remainingMinor > 0)) {
      month++;
      const currentDate = EmiEngine.computeDueDate(startDate, EmiEngine.parseLocalDate(startDate).getDate(), month - 1);

      // 1. Accrue monthly interest & apply scheduled payments
      let freedScheduledMinor = 0;
      for (const d of state) {
        if (d.remainingMinor <= 0) {
          freedScheduledMinor += d.scheduledPaymentMinor;
          continue;
        }
        const interestMinor = d.interestRate > 0 ? Math.round(d.remainingMinor * (d.interestRate / 1200)) : 0;
        const maxPayable = d.remainingMinor + interestMinor;
        const scheduledPay = Math.min(maxPayable, d.scheduledPaymentMinor);

        const interestPortion = Math.min(interestMinor, scheduledPay);
        const principalPortion = Math.max(0, scheduledPay - interestPortion);

        // Any unpaid interest capitalizes into remainingMinor
        d.remainingMinor = d.remainingMinor + interestMinor - scheduledPay;
        d.interestPaidMinor += interestPortion;
        d.principalPaidMinor += principalPortion;
        totalInterestMinor += interestMinor;
        totalRepaidMinor += scheduledPay;

        if (d.remainingMinor === 0 && d.paidOffMonth === null) {
          d.paidOffMonth = month;
          d.paidOffDate = currentDate;
          payoffOrder.push(d.id);
        }
      }

      // 2. Apply additional repayment budget + rolled-over freed scheduled payments
      let extraPool = mExtra + (month === 1 ? oExtra : 0) + freedScheduledMinor;
      for (const d of state) {
        if (extraPool <= 0) break;
        if (d.remainingMinor <= 0) continue;
        const applyExtra = Math.min(d.remainingMinor, extraPool);
        d.remainingMinor -= applyExtra;
        d.principalPaidMinor += applyExtra;
        d.extraPaidMinor += applyExtra;
        extraPool -= applyExtra;
        totalExtraMinor += applyExtra;
        totalRepaidMinor += applyExtra;

        if (d.remainingMinor === 0 && d.paidOffMonth === null) {
          d.paidOffMonth = month;
          d.paidOffDate = currentDate;
          payoffOrder.push(d.id);
        }
      }

      // Safety break if zero progress (e.g. 0 scheduled & 0 extra)
      if (mExtra === 0 && (month > 1 || oExtra === 0) && state.every(d => d.scheduledPaymentMinor === 0)) {
        break;
      }
    }

    const debtFreeDate = state.every(d => d.remainingMinor === 0)
      ? EmiEngine.computeDueDate(startDate, EmiEngine.parseLocalDate(startDate).getDate(), Math.max(0, month - 1))
      : null;

    return {
      currency,
      strategy,
      eligibleCount: state.length,
      excluded,
      months: month,
      debtFreeDate,
      totalStartingDebtMinor,
      totalInterestMinor,
      totalExtraMinor,
      totalRepaidMinor,
      payoffOrder,
      timelines: state
    };
  }

  static compareStrategies(params) {
    const baseline = this.simulateRepayment({ ...params, strategy: 'avalanche', monthlyExtraMinor: 0, oneTimeExtraMinor: 0 });
    const avalanche = this.simulateRepayment({ ...params, strategy: 'avalanche' });
    const snowball = this.simulateRepayment({ ...params, strategy: 'snowball' });
    const custom = this.simulateRepayment({ ...params, strategy: 'custom' });

    return {
      baseline,
      avalanche: { ...avalanche, interestSavedMinor: Math.max(0, baseline.totalInterestMinor - avalanche.totalInterestMinor) },
      snowball: { ...snowball, interestSavedMinor: Math.max(0, baseline.totalInterestMinor - snowball.totalInterestMinor) },
      custom: { ...custom, interestSavedMinor: Math.max(0, baseline.totalInterestMinor - custom.totalInterestMinor) }
    };
  }
}
