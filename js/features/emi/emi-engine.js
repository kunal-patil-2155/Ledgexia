import { idbEngine } from '../../data/indexeddb.js';
import { StorageEngine } from '../../data/storage.js';
import { validateAndCreateJournalEntry } from '../../accounting/journal-engine.js';
import { getNormalBalanceForClass } from '../../accounting/chart-of-accounts.js';
import { LiabilityEngine } from '../liabilities/liability-engine.js';

const storageEngine = new StorageEngine();

export class EmiEngine {
  static formatLocalDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  static parseLocalDate(dateStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  static computeDueDate(startDateStr, dueDay, monthOffset) {
    const base = this.parseLocalDate(startDateStr);
    const targetYear = base.getFullYear();
    const targetMonth = base.getMonth() + monthOffset;
    const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
    const clampedDay = Math.min(Math.max(1, Number(dueDay) || base.getDate()), lastDay);
    return this.formatLocalDate(new Date(targetYear, targetMonth, clampedDay));
  }

  static calculateEMI(principalMinor, annualRatePercent, tenureMonths) {
    const P = Number(principalMinor) / 100;
    const n = Number(tenureMonths);
    const annualRate = Number(annualRatePercent) || 0;
    if (!Number.isFinite(P) || P <= 0) throw new Error('Principal must be positive');
    if (!Number.isInteger(n) || n <= 0) throw new Error('Tenure must be a positive integer');
    if (!Number.isFinite(annualRate) || annualRate < 0) throw new Error('Interest rate cannot be negative');

    if (annualRate === 0) {
      const emiMinor = Math.round(Number(principalMinor) / n);
      return { emiMinor, monthlyRate: 0 };
    }

    const r = annualRate / 1200;
    const factor = Math.pow(1 + r, n);
    const emiMajor = (P * r * factor) / (factor - 1);
    return { emiMinor: Math.round(emiMajor * 100), monthlyRate: r };
  }

  static generateAmortizationSchedule(scheduleId, principalMinor, annualRatePercent, tenureMonths, startDateStr, dueDay) {
    const { emiMinor, monthlyRate } = this.calculateEMI(principalMinor, annualRatePercent, tenureMonths);
    const installments = [];
    let openingMinor = Number(principalMinor);
    const nowIso = new Date().toISOString();

    for (let k = 1; k <= tenureMonths; k++) {
      const interestMinor = monthlyRate === 0 ? 0 : Math.round(openingMinor * monthlyRate);
      let principalComponentMinor;
      let scheduledEmiMinor;

      if (k === tenureMonths) {
        principalComponentMinor = openingMinor;
        scheduledEmiMinor = principalComponentMinor + interestMinor;
      } else {
        principalComponentMinor = Math.min(openingMinor, Math.max(0, emiMinor - interestMinor));
        scheduledEmiMinor = principalComponentMinor + interestMinor;
      }

      const closingMinor = openingMinor - principalComponentMinor;
      const dueDate = this.computeDueDate(startDateStr, dueDay, k - 1);

      installments.push({
        id: `inst_${scheduleId}_${k}`,
        scheduleId,
        installmentNumber: k,
        dueDate,
        openingPrincipalMinor: openingMinor,
        scheduledEmiMinor,
        principalMinor: principalComponentMinor,
        interestMinor,
        closingPrincipalMinor: closingMinor,
        paidAmountMinor: 0,
        status: 'upcoming',
        paymentTransactionId: null,
        createdAt: nowIso,
        updatedAt: nowIso
      });

      openingMinor = closingMinor;
    }

    return { emiMinor, installments };
  }

  static deriveInstallmentStatus(inst, asOfDateStr = this.formatLocalDate(new Date())) {
    if (!inst) return 'upcoming';
    if (inst.status === 'skipped') return 'skipped';
    const paid = Number(inst.paidAmountMinor) || 0;
    const scheduled = Number(inst.scheduledEmiMinor) || 0;
    if (paid >= scheduled && scheduled > 0) return 'paid';
    if (paid > 0) return 'partially_paid';
    if (inst.dueDate < asOfDateStr) return 'overdue';
    if (inst.dueDate === asOfDateStr) return 'due';
    return 'upcoming';
  }

  static async createSchedule(data) {
    if (!data || !data.liabilityId) return { success: false, error: 'liabilityId is required' };
    const liability = await idbEngine.get('liabilities', data.liabilityId);
    if (!liability) return { success: false, error: 'Linked liability not found' };
    if (liability.status === 'settled' || liability.status === 'archived') {
      return { success: false, error: `Cannot attach EMI schedule to ${liability.status} liability` };
    }
    if (liability.type === 'credit_card' && !data.allowCreditCardAgreement) {
      return { success: false, error: 'Credit cards cannot automatically receive standard EMI schedules' };
    }

    const principalMinor = data.principalMinor !== undefined
      ? Number(data.principalMinor)
      : LiabilityEngine.toMinorUnits(data.principal ?? (liability.outstandingPrincipalMinor / 100));
    const tenureMonths = Number(data.tenureMonths);
    const annualRate = Number(data.annualInterestRate ?? liability.interestRate ?? 0);
    const startDate = data.startDate || this.formatLocalDate(new Date());
    const dueDay = Number(data.dueDay || this.parseLocalDate(startDate).getDate());

    const scheduleId = data.id || `emi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let generated;
    try {
      generated = this.generateAmortizationSchedule(scheduleId, principalMinor, annualRate, tenureMonths, startDate, dueDay);
    } catch (err) {
      return { success: false, error: err.message };
    }

    const nowIso = new Date().toISOString();
    const schedule = {
      id: scheduleId,
      liabilityId: liability.id,
      liabilityName: liability.name,
      currency: liability.currency || 'USD',
      principalMinor,
      annualInterestRate: annualRate,
      interestMethod: 'reducing_balance',
      tenureMonths,
      emiAmountMinor: generated.emiMinor,
      startDate,
      dueDay,
      endDate: generated.installments[generated.installments.length - 1]?.dueDate || startDate,
      status: 'active',
      needsReview: false,
      notes: String(data.notes || '').trim(),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['emi_schedules', 'emi_installments', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.add('emi_schedules', schedule);
        for (const inst of generated.installments) {
          ctx.add('emi_installments', inst);
        }
      }
    });

    return res.committed
      ? { success: true, schedule, installments: generated.installments, version: res.version }
      : { success: false, error: res.error || 'Failed to create EMI schedule' };
  }

  static async recordInstallmentPayment(installmentId, paymentData) {
    const inst = await idbEngine.get('emi_installments', installmentId);
    if (!inst) return { success: false, error: 'Installment not found' };
    if (inst.status === 'paid') return { success: false, error: 'Installment is already paid' };

    const schedule = await idbEngine.get('emi_schedules', inst.scheduleId);
    if (!schedule) return { success: false, error: 'EMI schedule not found' };
    if (schedule.status !== 'active') return { success: false, error: `EMI schedule is ${schedule.status}` };

    const liability = await idbEngine.get('liabilities', schedule.liabilityId);
    if (!liability) return { success: false, error: 'Linked liability not found' };

    const sourceAccount = await idbEngine.get('accounts', paymentData.sourceAccountId);
    if (!sourceAccount) return { success: false, error: 'Source payment account not found' };

    const remainingInstMinor = inst.scheduledEmiMinor - (inst.paidAmountMinor || 0);
    const totalAmountMinor = paymentData.totalAmountMinor !== undefined
      ? Number(paymentData.totalAmountMinor)
      : (paymentData.amount !== undefined ? LiabilityEngine.toMinorUnits(paymentData.amount) : remainingInstMinor);

    if (!Number.isInteger(totalAmountMinor) || totalAmountMinor <= 0) {
      return { success: false, error: 'Payment amount must be a positive integer in minor units' };
    }
    if (totalAmountMinor > remainingInstMinor && !paymentData.allowEarlyPayment) {
      return { success: false, error: 'Payment exceeds remaining instalment amount' };
    }

    let principalMinor;
    let interestMinor;
    if (paymentData.principalMinor !== undefined && paymentData.interestMinor !== undefined) {
      principalMinor = Number(paymentData.principalMinor);
      interestMinor = Number(paymentData.interestMinor);
      if (principalMinor + interestMinor !== totalAmountMinor) {
        return { success: false, error: 'Principal + Interest must equal Total Payment' };
      }
    } else if (totalAmountMinor === remainingInstMinor && (inst.paidAmountMinor || 0) === 0) {
      principalMinor = inst.principalMinor;
      interestMinor = inst.interestMinor;
    } else {
      const ratio = inst.scheduledEmiMinor > 0 ? (inst.interestMinor / inst.scheduledEmiMinor) : 0;
      interestMinor = Math.min(totalAmountMinor, Math.round(totalAmountMinor * ratio));
      principalMinor = totalAmountMinor - interestMinor;
    }

    if (principalMinor > liability.outstandingPrincipalMinor) {
      return { success: false, error: 'Principal component exceeds outstanding liability balance' };
    }

    const idempotencyKey = paymentData.idempotencyKey || `emi_pay_${installmentId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existingEmiPays = await idbEngine.getAll('emi_payments');
    if (existingEmiPays.some(p => p.idempotencyKey === idempotencyKey)) {
      return { success: false, error: 'Duplicate EMI payment idempotencyKey rejected' };
    }

    const currency = schedule.currency || 'USD';
    const paymentDate = paymentData.paymentDate || this.formatLocalDate(new Date());
    const nowIso = new Date().toISOString();
    const txId = `tx_emi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const emiPayId = `epay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const liabPayId = `lpay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const coaLiabId = `coa_liab_${liability.id}`;
    const coaInterestId = `coa_sys_expense_interest_${currency}`;
    const coaSrcId = `coa_acc_${sourceAccount.id}`;

    const newCoa = [];
    const existingCoaIds = new Set(coaList.map(c => c.id));
    for (const spec of [
      { id: coaLiabId, name: `${liability.name} (Liability)`, type: 'liability' },
      { id: coaInterestId, name: `Interest Expense (${currency})`, type: 'expense' },
      { id: coaSrcId, name: sourceAccount.name, type: sourceAccount.type === 'credit' ? 'liability' : 'asset' }
    ]) {
      if (!existingCoaIds.has(spec.id)) {
        newCoa.push({
          id: spec.id,
          name: spec.name,
          type: spec.type,
          normalBalance: getNormalBalanceForClass(spec.type),
          currency,
          active: true,
          isSystem: true,
          createdAt: nowIso
        });
      }
    }

    const postings = [];
    if (principalMinor > 0) postings.push({ coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: principalMinor, creditMinor: 0 });
    if (interestMinor > 0) postings.push({ coaAccountId: coaInterestId, accountClass: 'expense', currency, debitMinor: interestMinor, creditMinor: 0 });
    postings.push({
      coaAccountId: coaSrcId,
      accountClass: sourceAccount.type === 'credit' ? 'liability' : 'asset',
      currency,
      debitMinor: 0,
      creditMinor: totalAmountMinor
    });

    const builtJe = validateAndCreateJournalEntry({
      date: paymentDate,
      description: `EMI #${inst.installmentNumber}: ${liability.name}`,
      referenceTransactionId: txId,
      entryType: 'EMI_PAYMENT',
      currency,
      idempotencyKey,
      postings
    }, existingEntries, [...coaList, ...newCoa]);

    const txRecord = {
      id: txId,
      date: paymentDate,
      description: `EMI #${inst.installmentNumber} - ${liability.name}`,
      amount: totalAmountMinor / 100,
      type: 'transfer',
      category: 'EMI Payment',
      accountId: sourceAccount.id,
      account: sourceAccount.name,
      currency,
      status: 'cleared',
      liabilityId: liability.id,
      emiScheduleId: schedule.id,
      emiInstallmentId: inst.id,
      createdAt: nowIso
    };

    const emiPaymentRecord = {
      id: emiPayId,
      idempotencyKey,
      scheduleId: schedule.id,
      installmentId: inst.id,
      liabilityId: liability.id,
      transactionId: txId,
      journalEntryId: builtJe.entry.id,
      paymentDate,
      totalAmountMinor,
      principalMinor,
      interestMinor,
      sourceAccountId: sourceAccount.id,
      reference: String(paymentData.reference || '').trim(),
      createdAt: nowIso
    };

    const liabPaymentRecord = {
      id: liabPayId,
      idempotencyKey,
      liabilityId: liability.id,
      transactionId: txId,
      journalEntryId: builtJe.entry.id,
      paymentDate,
      totalAmountMinor,
      principalMinor,
      interestMinor,
      feesMinor: 0,
      sourceAccountId: sourceAccount.id,
      reference: `EMI #${inst.installmentNumber}`,
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['emi_schedules', 'emi_installments', 'emi_payments', 'liabilities', 'liability_payments', 'transactions', 'accounts', 'journal_entries', 'journal_postings', 'chart_of_accounts', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('emi_installments', installmentId, (err, freshInst) => {
          if (err || !freshInst) { ctx.abort('Installment missing'); return; }
          if (freshInst.status === 'paid') { ctx.abort('Installment already paid'); return; }
          ctx.get('liabilities', liability.id, (lErr, freshLiab) => {
            if (lErr || !freshLiab) { ctx.abort('Liability missing'); return; }
            if (principalMinor > freshLiab.outstandingPrincipalMinor) { ctx.abort('Stale liability balance'); return; }
            ctx.get('accounts', sourceAccount.id, (aErr, freshAcc) => {
              if (aErr || !freshAcc) { ctx.abort('Source account missing'); return; }

              const newPaid = (freshInst.paidAmountMinor || 0) + totalAmountMinor;
              const updatedInst = {
                ...freshInst,
                paidAmountMinor: newPaid,
                status: newPaid >= freshInst.scheduledEmiMinor ? 'paid' : 'partially_paid',
                paymentTransactionId: txId,
                updatedAt: nowIso
              };

              const updatedLiab = {
                ...freshLiab,
                outstandingPrincipalMinor: freshLiab.outstandingPrincipalMinor - principalMinor,
                updatedAt: nowIso
              };
              updatedLiab.status = LiabilityEngine.deriveStatus(updatedLiab);

              for (const c of newCoa) ctx.put('chart_of_accounts', c);
              ctx.add('transactions', txRecord);
              ctx.add('journal_entries', builtJe.entry);
              for (const p of builtJe.postings) ctx.add('journal_postings', p);
              ctx.add('emi_payments', emiPaymentRecord);
              ctx.add('liability_payments', liabPaymentRecord);
              ctx.put('emi_installments', updatedInst);
              ctx.put('liabilities', updatedLiab);
              ctx.put('accounts', {
                ...freshAcc,
                balance: Math.round(((freshAcc.balance || 0) - (totalAmountMinor / 100)) * 100) / 100
              });
            });
          });
        });
      }
    });

    return res.committed
      ? { success: true, emiPayment: emiPaymentRecord, transaction: txRecord, journalEntry: builtJe.entry, version: res.version }
      : { success: false, error: res.error || 'EMI payment failed' };
  }

  static async updateScheduleStatus(scheduleId, status) {
    if (!['active', 'paused', 'cancelled'].includes(status)) return { success: false, error: 'Invalid schedule status' };
    const res = await storageEngine.persistEntityTransaction({
      stores: ['emi_schedules', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('emi_schedules', scheduleId, (err, sched) => {
          if (err || !sched) { ctx.abort('Schedule not found'); return; }
          ctx.put('emi_schedules', { ...sched, status, updatedAt: new Date().toISOString() });
        });
      }
    });
    return res.committed ? { success: true } : { success: false, error: res.error };
  }

  static async recordEarlyPrincipalPayment(scheduleId, paymentData) {
    const schedule = await idbEngine.get('emi_schedules', scheduleId);
    if (!schedule) return { success: false, error: 'EMI schedule not found' };
    const payRes = await LiabilityEngine.recordPayment(schedule.liabilityId, {
      ...paymentData,
      interest: 0,
      fees: 0,
      reference: paymentData.reference || `Early principal payment (${scheduleId})`
    });
    if (!payRes.success) return payRes;
    await storageEngine.persistEntityTransaction({
      stores: ['emi_schedules', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('emi_schedules', scheduleId, (err, fresh) => {
          if (!err && fresh) {
            ctx.put('emi_schedules', { ...fresh, needsReview: true, updatedAt: new Date().toISOString() });
          }
        });
      }
    });
    return { ...payRes, scheduleFlaggedForReview: true };
  }

  static computeSummary(schedules = [], installments = []) {
    const byCurrency = {};
    const ensureCur = (cur) => {
      if (!byCurrency[cur]) {
        byCurrency[cur] = {
          currency: cur,
          totalScheduledEmiMinor: 0,
          upcomingCount: 0,
          dueCount: 0,
          overdueCount: 0,
          paidCount: 0,
          remainingPrincipalMinor: 0
        };
      }
      return byCurrency[cur];
    };

    const schedMap = new Map(schedules.map(s => [s.id, s]));
    for (const s of schedules) {
      if (s.status === 'active') {
        ensureCur(s.currency || 'USD').totalScheduledEmiMinor += (Number(s.emiAmountMinor) || 0);
      }
    }

    for (const inst of installments) {
      const sched = schedMap.get(inst.scheduleId);
      if (!sched || sched.status === 'cancelled') continue;
      const bucket = ensureCur(sched.currency || 'USD');
      const st = this.deriveInstallmentStatus(inst);
      if (st === 'paid') bucket.paidCount++;
      else if (st === 'overdue') bucket.overdueCount++;
      else if (st === 'due') bucket.dueCount++;
      else if (st === 'upcoming' || st === 'partially_paid') bucket.upcomingCount++;

      if (st !== 'paid' && st !== 'skipped') {
        const unpaidRatio = inst.scheduledEmiMinor > 0
          ? Math.max(0, inst.scheduledEmiMinor - (inst.paidAmountMinor || 0)) / inst.scheduledEmiMinor
          : 1;
        bucket.remainingPrincipalMinor += Math.round((inst.principalMinor || 0) * unpaidRatio);
      }
    }

    return byCurrency;
  }
}
