import { idbEngine } from '../../data/indexeddb.js';
import { StorageEngine } from '../../data/storage.js';
import { validateAndCreateJournalEntry } from '../../accounting/journal-engine.js';
import { getNormalBalanceForClass } from '../../accounting/chart-of-accounts.js';

const storageEngine = new StorageEngine();

export const LIABILITY_TYPES = ['credit_card', 'personal_loan', 'borrowed_money', 'other'];
export const LIABILITY_STATUSES = ['active', 'partially_paid', 'overdue', 'settled', 'archived'];

export class LiabilityEngine {
  static toMinorUnits(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0) {
      throw new Error('Monetary amount must be a non-negative finite number');
    }
    return Math.round(num * 100);
  }

  static fromMinorUnits(minor) {
    return (Number(minor) || 0) / 100;
  }

  static isUpcoming(liability, days = 7, asOfDateStr = new Date().toISOString().split('T')[0]) {
    if (!liability || liability.status === 'archived' || !liability.dueDate) return false;
    if ((Number(liability.outstandingPrincipalMinor) || 0) <= 0) return false;
    if (liability.dueDate < asOfDateStr) return false;
    const asOf = new Date(asOfDateStr);
    const due = new Date(liability.dueDate);
    const diffDays = (due - asOf) / (1000 * 60 * 60 * 24);
    return diffDays >= 0 && diffDays <= days;
  }

  static deriveStatus(liability, asOfDateStr = new Date().toISOString().split('T')[0]) {
    if (!liability) return 'active';
    if (liability.status === 'archived') return 'archived';
    const outstanding = Number(liability.outstandingPrincipalMinor) || 0;
    const original = Number(liability.originalAmountMinor) || 0;
    if (outstanding <= 0) return 'settled';
    if (liability.dueDate && liability.dueDate < asOfDateStr) return 'overdue';
    if (outstanding < original) return 'partially_paid';
    return 'active';
  }

  static _ensureSystemCoaRecords(coaList, currency, needed = []) {
    const existingIds = new Set((coaList || []).map(c => c.id));
    const toCreate = [];
    for (const spec of needed) {
      if (!existingIds.has(spec.id)) {
        toCreate.push({
          id: spec.id,
          name: spec.name,
          type: spec.accountClass,
          normalBalance: getNormalBalanceForClass(spec.accountClass),
          currency,
          active: true,
          isSystem: true,
          createdAt: new Date().toISOString()
        });
        existingIds.add(spec.id);
      }
    }
    return toCreate;
  }

  static async createLiability(data, options = {}) {
    if (!data || !data.name || !String(data.name).trim()) {
      return { success: false, error: 'Liability name is required' };
    }
    const type = LIABILITY_TYPES.includes(data.type) ? data.type : 'other';
    const currency = String(data.currency || 'USD').toUpperCase();

    let originalAmountMinor;
    let outstandingPrincipalMinor;
    try {
      originalAmountMinor = data.originalAmountMinor !== undefined
        ? Number(data.originalAmountMinor)
        : this.toMinorUnits(data.originalAmount ?? data.outstandingAmount ?? 0);
      outstandingPrincipalMinor = data.outstandingPrincipalMinor !== undefined
        ? Number(data.outstandingPrincipalMinor)
        : (data.outstandingAmount !== undefined ? this.toMinorUnits(data.outstandingAmount) : originalAmountMinor);
      if (!Number.isInteger(originalAmountMinor) || originalAmountMinor < 0) throw new Error('Invalid original amount');
      if (!Number.isInteger(outstandingPrincipalMinor) || outstandingPrincipalMinor < 0) throw new Error('Invalid outstanding amount');
    } catch (err) {
      return { success: false, error: err.message };
    }

    const nowIso = new Date().toISOString();
    const id = data.id || `liab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const liability = {
      id,
      name: String(data.name).trim(),
      type,
      category: data.category ? String(data.category).trim() : null,
      creditor: String(data.creditor || data.lender || data.issuer || 'Creditor').trim(),
      currency,
      originalAmountMinor,
      outstandingPrincipalMinor,
      interestRate: Number(data.interestRate) || 0,
      interestType: data.interestType || 'none',
      startDate: data.startDate || nowIso.split('T')[0],
      dueDate: data.dueDate || null,
      statementDate: data.statementDate || null,
      minimumPaymentMinor: data.minimumPayment ? this.toMinorUnits(data.minimumPayment) : 0,
      creditLimitMinor: data.creditLimit ? this.toMinorUnits(data.creditLimit) : 0,
      notes: String(data.notes || '').trim(),
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    liability.status = this.deriveStatus(liability);

    const coaLiabId = `coa_liab_${id}`;
    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const newCoaRecords = this._ensureSystemCoaRecords(coaList, currency, [
      { id: coaLiabId, name: `${liability.name} (Liability)`, accountClass: 'liability' },
      { id: `coa_sys_expense_interest_${currency}`, name: `Interest Expense (${currency})`, accountClass: 'expense' },
      { id: `coa_sys_expense_borrowing_fees_${currency}`, name: `Borrowing Fees (${currency})`, accountClass: 'expense' },
      { id: `coa_sys_equity_opening_${currency}`, name: `Opening Balance Equity (${currency})`, accountClass: 'equity' }
    ]);

    let builtJe = null;
    let txRecord = null;
    let targetAccount = null;

    if (options.recordBorrowingDisbursement && options.targetAccountId && outstandingPrincipalMinor > 0) {
      targetAccount = await idbEngine.get('accounts', options.targetAccountId);
      if (!targetAccount) return { success: false, error: 'Target disbursement account not found' };
      const accCoaId = `coa_acc_${targetAccount.id}`;
      const extraCoa = this._ensureSystemCoaRecords([...coaList, ...newCoaRecords], currency, [
        { id: accCoaId, name: targetAccount.name, accountClass: 'asset' }
      ]);
      newCoaRecords.push(...extraCoa);

      const txId = `tx_liab_borrow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      txRecord = {
        id: txId,
        date: liability.startDate,
        description: `Borrowed: ${liability.name}`,
        amount: this.fromMinorUnits(outstandingPrincipalMinor),
        type: 'income',
        category: 'Borrowing',
        accountId: targetAccount.id,
        account: targetAccount.name,
        currency,
        status: 'cleared',
        liabilityId: id,
        createdAt: nowIso
      };

      builtJe = validateAndCreateJournalEntry({
        date: liability.startDate,
        description: `Initial borrowing: ${liability.name}`,
        referenceTransactionId: txId,
        entryType: 'LIABILITY_BORROWING',
        currency,
        postings: [
          { coaAccountId: accCoaId, accountClass: 'asset', currency, debitMinor: outstandingPrincipalMinor, creditMinor: 0 },
          { coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: 0, creditMinor: outstandingPrincipalMinor }
        ]
      }, existingEntries, [...coaList, ...newCoaRecords]);
    }

    const stores = ['liabilities', 'chart_of_accounts', 'meta'];
    if (builtJe) stores.push('transactions', 'accounts', 'journal_entries', 'journal_postings');

    const res = await storageEngine.persistEntityTransaction({
      stores,
      versionUpdate: true,
      operation: (ctx) => {
        ctx.add('liabilities', liability);
        for (const c of newCoaRecords) {
          ctx.put('chart_of_accounts', c);
        }
        if (builtJe && txRecord && targetAccount) {
          ctx.add('transactions', txRecord);
          ctx.add('journal_entries', builtJe.entry);
          for (const p of builtJe.postings) ctx.add('journal_postings', p);
          ctx.put('accounts', {
            ...targetAccount,
            balance: Math.round(((targetAccount.balance || 0) + this.fromMinorUnits(outstandingPrincipalMinor)) * 100) / 100
          });
        }
      }
    });

    return res.committed
      ? { success: true, liability, transaction: txRecord, journalEntry: builtJe?.entry || null, version: res.version }
      : { success: false, error: res.error || 'Failed to create liability' };
  }

  static async recordPayment(liabilityId, paymentData) {
    const liability = await idbEngine.get('liabilities', liabilityId);
    if (!liability) return { success: false, error: 'Liability not found' };
    if (liability.status === 'archived') return { success: false, error: 'Cannot record payment on archived liability' };

    let totalAmountMinor, principalMinor, interestMinor, feesMinor;
    try {
      principalMinor = paymentData.principalMinor !== undefined ? Number(paymentData.principalMinor) : this.toMinorUnits(paymentData.principal || 0);
      interestMinor = paymentData.interestMinor !== undefined ? Number(paymentData.interestMinor) : this.toMinorUnits(paymentData.interest || 0);
      feesMinor = paymentData.feesMinor !== undefined ? Number(paymentData.feesMinor) : this.toMinorUnits(paymentData.fees || 0);
      totalAmountMinor = paymentData.totalAmountMinor !== undefined
        ? Number(paymentData.totalAmountMinor)
        : (paymentData.totalAmount !== undefined ? this.toMinorUnits(paymentData.totalAmount) : (principalMinor + interestMinor + feesMinor));
    } catch (err) {
      return { success: false, error: err.message };
    }

    if (totalAmountMinor <= 0) return { success: false, error: 'Total payment must be greater than zero' };
    if (totalAmountMinor !== principalMinor + interestMinor + feesMinor) {
      return { success: false, error: 'Total payment must equal Principal + Interest + Fees' };
    }
    if (principalMinor > liability.outstandingPrincipalMinor) {
      return { success: false, error: 'Principal payment exceeds outstanding liability balance' };
    }

    const sourceAccount = await idbEngine.get('accounts', paymentData.sourceAccountId);
    if (!sourceAccount) return { success: false, error: 'Source payment account not found' };

    const idempotencyKey = paymentData.idempotencyKey || `lp_${liabilityId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const existingPayments = await idbEngine.getAll('liability_payments');
    if (existingPayments.some(p => p.idempotencyKey === idempotencyKey)) {
      return { success: false, error: 'Duplicate payment idempotencyKey rejected' };
    }

    const currency = liability.currency || 'USD';
    const paymentDate = paymentData.paymentDate || new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const txId = `tx_liab_pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const paymentId = `lpay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const coaLiabId = `coa_liab_${liabilityId}`;
    const coaInterestId = `coa_sys_expense_interest_${currency}`;
    const coaFeesId = `coa_sys_expense_borrowing_fees_${currency}`;
    const coaSrcId = `coa_acc_${sourceAccount.id}`;

    const newCoaRecords = this._ensureSystemCoaRecords(coaList, currency, [
      { id: coaLiabId, name: `${liability.name} (Liability)`, accountClass: 'liability' },
      { id: coaInterestId, name: `Interest Expense (${currency})`, accountClass: 'expense' },
      { id: coaFeesId, name: `Borrowing Fees (${currency})`, accountClass: 'expense' },
      { id: coaSrcId, name: sourceAccount.name, accountClass: sourceAccount.type === 'credit' ? 'liability' : 'asset' }
    ]);

    const postings = [];
    if (principalMinor > 0) {
      postings.push({ coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: principalMinor, creditMinor: 0 });
    }
    if (interestMinor > 0) {
      postings.push({ coaAccountId: coaInterestId, accountClass: 'expense', currency, debitMinor: interestMinor, creditMinor: 0 });
    }
    if (feesMinor > 0) {
      postings.push({ coaAccountId: coaFeesId, accountClass: 'expense', currency, debitMinor: feesMinor, creditMinor: 0 });
    }
    postings.push({
      coaAccountId: coaSrcId,
      accountClass: sourceAccount.type === 'credit' ? 'liability' : 'asset',
      currency,
      debitMinor: 0,
      creditMinor: totalAmountMinor
    });

    const builtJe = validateAndCreateJournalEntry({
      date: paymentDate,
      description: `Liability payment: ${liability.name}`,
      referenceTransactionId: txId,
      entryType: 'LIABILITY_PAYMENT',
      currency,
      idempotencyKey,
      postings
    }, existingEntries, [...coaList, ...newCoaRecords]);

    const txRecord = {
      id: txId,
      date: paymentDate,
      description: `Repayment: ${liability.name}`,
      amount: this.fromMinorUnits(totalAmountMinor),
      type: 'transfer',
      category: 'Debt Repayment',
      accountId: sourceAccount.id,
      account: sourceAccount.name,
      currency,
      status: 'cleared',
      liabilityId,
      principalMinor,
      interestMinor,
      feesMinor,
      createdAt: nowIso
    };

    const paymentRecord = {
      id: paymentId,
      idempotencyKey,
      liabilityId,
      transactionId: txId,
      journalEntryId: builtJe.entry.id,
      paymentDate,
      totalAmountMinor,
      principalMinor,
      interestMinor,
      feesMinor,
      sourceAccountId: sourceAccount.id,
      reference: String(paymentData.reference || '').trim(),
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'liability_payments', 'transactions', 'accounts', 'journal_entries', 'journal_postings', 'chart_of_accounts', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability missing'); return; }
          if (principalMinor > freshLiab.outstandingPrincipalMinor) {
            ctx.abort('Stale balance: principal exceeds outstanding');
            return;
          }
          ctx.get('accounts', sourceAccount.id, (accErr, freshAcc) => {
            if (accErr || !freshAcc) { ctx.abort('Source account missing'); return; }
            const nextOutstanding = freshLiab.outstandingPrincipalMinor - principalMinor;
            const updatedLiab = {
              ...freshLiab,
              outstandingPrincipalMinor: nextOutstanding,
              updatedAt: nowIso
            };
            updatedLiab.status = this.deriveStatus(updatedLiab);

            for (const c of newCoaRecords) ctx.put('chart_of_accounts', c);
            ctx.add('transactions', txRecord);
            ctx.add('journal_entries', builtJe.entry);
            for (const p of builtJe.postings) ctx.add('journal_postings', p);
            ctx.add('liability_payments', paymentRecord);
            ctx.put('liabilities', updatedLiab);
            ctx.put('accounts', {
              ...freshAcc,
              balance: Math.round(((freshAcc.balance || 0) - this.fromMinorUnits(totalAmountMinor)) * 100) / 100
            });
          });
        });
      }
    });

    return res.committed
      ? { success: true, payment: paymentRecord, transaction: txRecord, journalEntry: builtJe.entry, version: res.version }
      : { success: false, error: res.error || 'Payment commit failed' };
  }

  static async recordAdditionalBorrowing(liabilityId, borrowData) {
    const liability = await idbEngine.get('liabilities', liabilityId);
    if (!liability) return { success: false, error: 'Liability not found' };
    let amountMinor;
    try {
      amountMinor = borrowData.amountMinor !== undefined ? Number(borrowData.amountMinor) : this.toMinorUnits(borrowData.amount || 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    if (amountMinor <= 0) return { success: false, error: 'Borrowing amount must be positive' };

    const targetAccount = await idbEngine.get('accounts', borrowData.targetAccountId);
    if (!targetAccount) return { success: false, error: 'Target account not found' };

    const currency = liability.currency || 'USD';
    const date = borrowData.date || new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const txId = `tx_liab_add_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const coaLiabId = `coa_liab_${liabilityId}`;
    const accCoaId = `coa_acc_${targetAccount.id}`;
    const newCoaRecords = this._ensureSystemCoaRecords(coaList, currency, [
      { id: coaLiabId, name: `${liability.name} (Liability)`, accountClass: 'liability' },
      { id: accCoaId, name: targetAccount.name, accountClass: 'asset' }
    ]);

    const builtJe = validateAndCreateJournalEntry({
      date,
      description: `Additional borrowing: ${liability.name}`,
      referenceTransactionId: txId,
      entryType: 'LIABILITY_BORROWING',
      currency,
      postings: [
        { coaAccountId: accCoaId, accountClass: 'asset', currency, debitMinor: amountMinor, creditMinor: 0 },
        { coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: 0, creditMinor: amountMinor }
      ]
    }, existingEntries, [...coaList, ...newCoaRecords]);

    const txRecord = {
      id: txId,
      date,
      description: `Additional Borrowing: ${liability.name}`,
      amount: this.fromMinorUnits(amountMinor),
      type: 'income',
      category: 'Borrowing',
      accountId: targetAccount.id,
      account: targetAccount.name,
      currency,
      status: 'cleared',
      liabilityId,
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'transactions', 'accounts', 'journal_entries', 'journal_postings', 'chart_of_accounts', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability missing'); return; }
          ctx.get('accounts', targetAccount.id, (accErr, freshAcc) => {
            if (accErr || !freshAcc) { ctx.abort('Account missing'); return; }
            const updatedLiab = {
              ...freshLiab,
              originalAmountMinor: freshLiab.originalAmountMinor + amountMinor,
              outstandingPrincipalMinor: freshLiab.outstandingPrincipalMinor + amountMinor,
              updatedAt: nowIso
            };
            updatedLiab.status = this.deriveStatus(updatedLiab);
            for (const c of newCoaRecords) ctx.put('chart_of_accounts', c);
            ctx.add('transactions', txRecord);
            ctx.add('journal_entries', builtJe.entry);
            for (const p of builtJe.postings) ctx.add('journal_postings', p);
            ctx.put('liabilities', updatedLiab);
            ctx.put('accounts', {
              ...freshAcc,
              balance: Math.round(((freshAcc.balance || 0) + this.fromMinorUnits(amountMinor)) * 100) / 100
            });
          });
        });
      }
    });

    return res.committed
      ? { success: true, transaction: txRecord, journalEntry: builtJe.entry, version: res.version }
      : { success: false, error: res.error || 'Additional borrowing failed' };
  }

  static async adjustBalance(liabilityId, adjustData) {
    const liability = await idbEngine.get('liabilities', liabilityId);
    if (!liability) return { success: false, error: 'Liability not found' };
    if (!adjustData.reason || !String(adjustData.reason).trim()) {
      return { success: false, error: 'Adjustment reason is required' };
    }
    const deltaMinor = Number(adjustData.deltaMinor);
    if (!Number.isInteger(deltaMinor) || deltaMinor === 0) {
      return { success: false, error: 'Adjustment deltaMinor must be a non-zero integer' };
    }
    if (liability.outstandingPrincipalMinor + deltaMinor < 0) {
      return { success: false, error: 'Adjustment cannot make outstanding balance negative' };
    }

    const currency = liability.currency || 'USD';
    const date = adjustData.date || new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const absMinor = Math.abs(deltaMinor);
    const coaLiabId = `coa_liab_${liabilityId}`;
    const coaEquityId = `coa_sys_equity_opening_${currency}`;
    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const newCoaRecords = this._ensureSystemCoaRecords(coaList, currency, [
      { id: coaLiabId, name: `${liability.name} (Liability)`, accountClass: 'liability' },
      { id: coaEquityId, name: `Opening Balance Equity (${currency})`, accountClass: 'equity' }
    ]);

    const postings = deltaMinor > 0
      ? [
          { coaAccountId: coaEquityId, accountClass: 'equity', currency, debitMinor: absMinor, creditMinor: 0 },
          { coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: 0, creditMinor: absMinor }
        ]
      : [
          { coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: absMinor, creditMinor: 0 },
          { coaAccountId: coaEquityId, accountClass: 'equity', currency, debitMinor: 0, creditMinor: absMinor }
        ];

    const builtJe = validateAndCreateJournalEntry({
      date,
      description: `Liability adjustment (${adjustData.reason}): ${liability.name}`,
      entryType: 'ADJUSTMENT',
      currency,
      postings
    }, existingEntries, [...coaList, ...newCoaRecords]);

    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'journal_entries', 'journal_postings', 'chart_of_accounts', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability missing'); return; }
          const nextBal = freshLiab.outstandingPrincipalMinor + deltaMinor;
          if (nextBal < 0) { ctx.abort('Negative balance'); return; }
          const updated = { ...freshLiab, outstandingPrincipalMinor: nextBal, updatedAt: nowIso };
          updated.status = this.deriveStatus(updated);
          for (const c of newCoaRecords) ctx.put('chart_of_accounts', c);
          ctx.add('journal_entries', builtJe.entry);
          for (const p of builtJe.postings) ctx.add('journal_postings', p);
          ctx.put('liabilities', updated);
        });
      }
    });

    return res.committed
      ? { success: true, journalEntry: builtJe.entry, version: res.version }
      : { success: false, error: res.error || 'Adjustment failed' };
  }

  static async editLiability(liabilityId, updates = {}) {
    const allowedFields = ['name', 'creditor', 'dueDate', 'statementDate', 'interestRate', 'minimumPaymentMinor', 'creditLimitMinor', 'notes'];
    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability not found'); return; }
          const patched = { ...freshLiab, updatedAt: new Date().toISOString() };
          for (const key of allowedFields) {
            if (updates[key] !== undefined) patched[key] = updates[key];
          }
          if (typeof patched.name === 'string') patched.name = patched.name.trim();
          if (!patched.name) { ctx.abort('Liability name cannot be empty'); return; }
          patched.status = this.deriveStatus(patched);
          ctx.put('liabilities', patched);
        });
      }
    });
    return res.committed ? { success: true, version: res.version } : { success: false, error: res.error || 'Edit failed' };
  }

  static async recordCreditCardPurchase(liabilityId, purchaseData) {
    const liability = await idbEngine.get('liabilities', liabilityId);
    if (!liability) return { success: false, error: 'Liability not found' };
    if (liability.type !== 'credit_card') return { success: false, error: 'Credit card purchase only supported for credit_card liabilities' };
    if (liability.status === 'archived') return { success: false, error: 'Cannot record purchase on archived liability' };

    let amountMinor;
    try {
      amountMinor = purchaseData.amountMinor !== undefined ? Number(purchaseData.amountMinor) : this.toMinorUnits(purchaseData.amount || 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    if (amountMinor <= 0) return { success: false, error: 'Purchase amount must be positive' };

    const currency = liability.currency || 'USD';
    const category = String(purchaseData.category || 'General').trim();
    const date = purchaseData.date || new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const txId = `tx_cc_purch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const coaLiabId = `coa_liab_${liabilityId}`;
    const coaExpId = `coa_sys_expense_${category.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${currency}`;
    const newCoaRecords = this._ensureSystemCoaRecords(coaList, currency, [
      { id: coaLiabId, name: `${liability.name} (Liability)`, accountClass: 'liability' },
      { id: coaExpId, name: `${category} Expense (${currency})`, accountClass: 'expense' }
    ]);

    const builtJe = validateAndCreateJournalEntry({
      date,
      description: `CC Purchase: ${purchaseData.description || category}`,
      referenceTransactionId: txId,
      entryType: 'CREDIT_CARD_PURCHASE',
      currency,
      postings: [
        { coaAccountId: coaExpId, accountClass: 'expense', currency, debitMinor: amountMinor, creditMinor: 0 },
        { coaAccountId: coaLiabId, accountClass: 'liability', currency, debitMinor: 0, creditMinor: amountMinor }
      ]
    }, existingEntries, [...coaList, ...newCoaRecords]);

    const txRecord = {
      id: txId,
      date,
      description: String(purchaseData.description || category),
      amount: this.fromMinorUnits(amountMinor),
      type: 'expense',
      category,
      accountId: liabilityId,
      account: liability.name,
      currency,
      status: 'cleared',
      liabilityId,
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'transactions', 'journal_entries', 'journal_postings', 'chart_of_accounts', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability missing'); return; }
          const updated = {
            ...freshLiab,
            outstandingPrincipalMinor: freshLiab.outstandingPrincipalMinor + amountMinor,
            updatedAt: nowIso
          };
          updated.status = this.deriveStatus(updated);
          for (const c of newCoaRecords) ctx.put('chart_of_accounts', c);
          ctx.add('transactions', txRecord);
          ctx.add('journal_entries', builtJe.entry);
          for (const p of builtJe.postings) ctx.add('journal_postings', p);
          ctx.put('liabilities', updated);
        });
      }
    });

    return res.committed
      ? { success: true, transaction: txRecord, journalEntry: builtJe.entry, version: res.version }
      : { success: false, error: res.error || 'Credit card purchase failed' };
  }

  static async updateStatus(liabilityId, status) {
    if (!LIABILITY_STATUSES.includes(status)) return { success: false, error: 'Invalid status' };
    const res = await storageEngine.persistEntityTransaction({
      stores: ['liabilities', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('liabilities', liabilityId, (err, freshLiab) => {
          if (err || !freshLiab) { ctx.abort('Liability not found'); return; }
          const updated = { ...freshLiab, status, updatedAt: new Date().toISOString() };
          if (status === 'settled') updated.outstandingPrincipalMinor = 0;
          ctx.put('liabilities', updated);
        });
      }
    });
    return res.committed ? { success: true } : { success: false, error: res.error };
  }

  static computeSummary(liabilities = [], payments = []) {
    const byCurrency = {};
    const ensureCur = (cur) => {
      if (!byCurrency[cur]) {
        byCurrency[cur] = {
          currency: cur,
          totalOutstandingMinor: 0,
          totalOriginalMinor: 0,
          totalPrincipalRepaidMinor: 0,
          totalInterestPaidMinor: 0,
          totalFeesPaidMinor: 0,
          activeCount: 0,
          settledCount: 0,
          overdueCount: 0,
          upcomingCount: 0
        };
      }
      return byCurrency[cur];
    };

    for (const l of liabilities) {
      if (l.status === 'archived') continue;
      const cur = l.currency || 'USD';
      const bucket = ensureCur(cur);
      const derived = this.deriveStatus(l);
      bucket.totalOutstandingMinor += (Number(l.outstandingPrincipalMinor) || 0);
      bucket.totalOriginalMinor += (Number(l.originalAmountMinor) || 0);
      if (derived === 'settled') bucket.settledCount++;
      else bucket.activeCount++;
      if (derived === 'overdue') bucket.overdueCount++;
      if (this.isUpcoming(l)) bucket.upcomingCount++;
    }

    const liabCurMap = new Map(liabilities.map(l => [l.id, l.currency || 'USD']));
    for (const p of payments) {
      const cur = liabCurMap.get(p.liabilityId) || 'USD';
      const bucket = ensureCur(cur);
      bucket.totalPrincipalRepaidMinor += (Number(p.principalMinor) || 0);
      bucket.totalInterestPaidMinor += (Number(p.interestMinor) || 0);
      bucket.totalFeesPaidMinor += (Number(p.feesMinor) || 0);
    }

    return byCurrency;
  }
}
