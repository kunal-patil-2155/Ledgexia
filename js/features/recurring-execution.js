import { idbEngine } from '../data/indexeddb.js';
import { StorageEngine } from '../data/storage.js';
import { createEntryForTransaction } from '../accounting/journal-engine.js';

const storageEngine = new StorageEngine();
const DEFAULT_LEASE_MS = 30000;
const MAX_CATCHUP_OCCURRENCES = 12;

export class RecurringExecutionEngine {
  static occurrenceKey(recurringId, occurrenceDate) {
    return `${recurringId}:${occurrenceDate}`;
  }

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

  static advanceDate(dateStr, frequency) {
    const dt = this.parseLocalDate(dateStr);
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const d = dt.getDate();

    switch (frequency) {
      case 'daily':
        return this.formatLocalDate(new Date(y, m, d + 1));
      case 'weekly':
        return this.formatLocalDate(new Date(y, m, d + 7));
      case 'biweekly':
        return this.formatLocalDate(new Date(y, m, d + 14));
      case 'monthly': {
        const targetMonth = m + 1;
        const lastDay = new Date(y, targetMonth + 1, 0).getDate();
        return this.formatLocalDate(new Date(y, targetMonth, Math.min(d, lastDay)));
      }
      case 'quarterly': {
        const targetMonth = m + 3;
        const lastDay = new Date(y, targetMonth + 1, 0).getDate();
        return this.formatLocalDate(new Date(y, targetMonth, Math.min(d, lastDay)));
      }
      case 'yearly': {
        const targetYear = y + 1;
        const lastDay = new Date(targetYear, m + 1, 0).getDate();
        return this.formatLocalDate(new Date(targetYear, m, Math.min(d, lastDay)));
      }
      default:
        return this.formatLocalDate(new Date(y, m + 1, d));
    }
  }

  static getDueOccurrences(schedule, asOfDateStr = this.formatLocalDate(new Date())) {
    if (!schedule || schedule.status !== 'active' || !schedule.nextDate) return [];
    const due = [];
    let cursor = schedule.nextDate;
    if (schedule.startDate && cursor < schedule.startDate) {
      cursor = schedule.startDate;
    }
    while (cursor <= asOfDateStr && due.length < MAX_CATCHUP_OCCURRENCES) {
      if (schedule.endDate && cursor > schedule.endDate) break;
      due.push(cursor);
      const next = this.advanceDate(cursor, schedule.frequency || 'monthly');
      if (next <= cursor) break;
      cursor = next;
    }
    return due;
  }

  static async claimExecution(recurringId, occurrenceDate, tabId, leaseMs = DEFAULT_LEASE_MS) {
    const key = this.occurrenceKey(recurringId, occurrenceDate);
    const existing = await idbEngine.get('recurring_executions', key);
    const now = Date.now();
    if (existing && existing.status === 'completed') {
      return { success: false, error: 'already completed', record: existing };
    }
    if (
      existing &&
      existing.status === 'processing' &&
      existing.leaseExpiresAt &&
      new Date(existing.leaseExpiresAt).getTime() > now &&
      existing.ownerTabId &&
      existing.ownerTabId !== tabId
    ) {
      return { success: false, error: 'lease held by another tab', record: existing };
    }
    const leaseExpires = new Date(now + leaseMs).toISOString();
    const record = {
      idempotencyKey: key,
      recurringId,
      scheduledDate: occurrenceDate,
      status: 'processing',
      ownerTabId: tabId,
      attemptId: `${tabId}_${now}_${Math.random().toString(36).slice(2, 7)}`,
      leaseExpiresAt: leaseExpires,
      lastAttemptAt: new Date(now).toISOString(),
      retryCount: existing ? (existing.retryCount || 0) + 1 : 0,
      createdAt: existing ? existing.createdAt : new Date(now).toISOString()
    };
    const res = await storageEngine.persistEntityMutation('recurring_executions', record, [], []);
    return res.success ? { success: true, record } : { success: false, error: res.error };
  }

  static async completeExecution(key, transactionId, journalEntryId) {
    const rec = await idbEngine.get('recurring_executions', key);
    if (!rec) return { success: false, error: 'execution not found' };
    rec.status = 'completed';
    rec.transactionId = transactionId;
    rec.journalEntryId = journalEntryId;
    rec.completedAt = new Date().toISOString();
    rec.ownerTabId = null;
    rec.leaseExpiresAt = null;
    return await storageEngine.persistEntityMutation('recurring_executions', rec, [], []);
  }

  static async failExecution(key, reason) {
    const rec = await idbEngine.get('recurring_executions', key);
    if (!rec) return { success: false, error: 'execution not found' };
    rec.status = 'failed';
    rec.failureReason = reason;
    rec.ownerTabId = null;
    rec.leaseExpiresAt = null;
    return await storageEngine.persistEntityMutation('recurring_executions', rec, [], []);
  }

  static async executeOccurrence(recurringId, occurrenceDate, options = {}) {
    const tabId = options.tabId || (typeof window !== 'undefined' && window.crossTabCoordinator?.tabId) || 'local_tab';
    const key = this.occurrenceKey(recurringId, occurrenceDate);

    const schedule = await idbEngine.get('recurring', recurringId);
    if (!schedule) return { success: false, error: 'Recurring schedule not found' };
    if (schedule.status !== 'active') return { success: false, error: `Schedule is ${schedule.status}` };
    if (schedule.endDate && occurrenceDate > schedule.endDate) {
      return { success: false, error: 'Occurrence is past schedule endDate' };
    }

    const claim = await this.claimExecution(recurringId, occurrenceDate, tabId, options.leaseMs || DEFAULT_LEASE_MS);
    if (!claim.success) return { success: false, error: claim.error };
    const attemptId = claim.record.attemptId;

    const account = await idbEngine.get('accounts', schedule.accountId);
    if (!account) {
      await this.failExecution(key, 'Linked account not found');
      return { success: false, error: 'Linked account not found' };
    }

    const coaList = await idbEngine.getAll('chart_of_accounts');
    const existingEntries = await idbEngine.getAll('journal_entries');
    const txType = schedule.type === 'income' ? 'income' : 'expense';
    const txId = `tx_rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const txRecord = {
      id: txId,
      date: occurrenceDate,
      description: schedule.name || 'Recurring Obligation',
      amount: parseFloat(schedule.amount) || 0,
      type: txType,
      category: schedule.category || (txType === 'income' ? 'Income' : 'Bills & Utilities'),
      accountId: account.id,
      account: account.name,
      currency: schedule.currency || account.currency || 'USD',
      status: 'cleared',
      recurringId: schedule.id,
      occurrenceKey: key,
      createdAt: new Date().toISOString()
    };

    let built;
    try {
      built = createEntryForTransaction(
        txRecord,
        [account],
        { idempotencyKey: `je_${key}` },
        existingEntries,
        coaList
      );
    } catch (err) {
      await this.failExecution(key, err.message || 'Journal validation failed');
      return { success: false, error: err.message || 'Journal validation failed' };
    }

    const nextDate = this.advanceDate(occurrenceDate, schedule.frequency || 'monthly');
    const isLiability = account.type === 'credit' || account.type === 'loan' || account.isAsset === false;
    const delta = txType === 'income'
      ? (isLiability ? -txRecord.amount : txRecord.amount)
      : (isLiability ? txRecord.amount : -txRecord.amount);

    const commitRes = await storageEngine.persistEntityTransaction({
      stores: ['recurring', 'recurring_executions', 'transactions', 'accounts', 'journal_entries', 'journal_postings', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('recurring_executions', key, (err, execRec) => {
          if (err || !execRec || execRec.status === 'completed' || execRec.ownerTabId !== tabId || execRec.attemptId !== attemptId) {
            ctx.abort('Lease ownership or idempotency check failed at commit boundary');
            return;
          }
          ctx.get('accounts', account.id, (accErr, freshAcc) => {
            if (accErr || !freshAcc) {
              ctx.abort('Account missing at commit boundary');
              return;
            }
            ctx.add('transactions', txRecord);
            ctx.add('journal_entries', built.entry);
            for (const p of built.postings) {
              ctx.add('journal_postings', p);
            }
            ctx.put('accounts', { ...freshAcc, balance: Math.round(((freshAcc.balance || 0) + delta) * 100) / 100 });
            ctx.put('recurring_executions', {
              ...execRec,
              status: 'completed',
              transactionId: txId,
              journalEntryId: built.entry.id,
              completedAt: new Date().toISOString(),
              ownerTabId: null,
              leaseExpiresAt: null
            });
            ctx.put('recurring', {
              ...schedule,
              nextDate,
              lastExecutedDate: occurrenceDate
            });
          });
        });
      }
    });

    if (!commitRes.committed) {
      await this.failExecution(key, commitRes.error || 'Atomic commit aborted');
      return { success: false, error: commitRes.error || 'Atomic commit aborted' };
    }

    return {
      success: true,
      transaction: txRecord,
      journalEntry: built.entry,
      postings: built.postings,
      nextDate,
      version: commitRes.version
    };
  }
}
