/**
 * Ledgexia Data Importer & Parser Module
 * Handles JSON backup restore and CSV statement import parsing, relational validation,
 * atomic persistence, and commit-gated UI confirmations.
 */

import { store } from '../core/state.js';
import { storage } from './storage.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { FormatUtil } from '../utils/formatting.js';

export class Importer {
  /**
   * Validate parsed backup payload structure, types, numeric integrity, and foreign keys.
   * Never silently reassigns invalid foreign keys to unrelated accounts.
   * @param {Object} raw
   * @param {Array} existingAccounts
   * @returns {{ valid: boolean, payload?: Object, error?: string }}
   */
  static validateBackupPayload(raw, existingAccounts = []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { valid: false, error: 'Invalid backup file structure: root must be an object.' };
    }

    const backup = raw.state_v1 || raw.app_state || raw;
    if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
      return { valid: false, error: 'Invalid backup payload structure.' };
    }

    const hasAnyEntity =
      Array.isArray(backup.transactions) ||
      Array.isArray(backup.accounts) ||
      Array.isArray(backup.budgets) ||
      Array.isArray(backup.goals) ||
      Array.isArray(backup.recurring);

    if (!hasAnyEntity) {
      return { valid: false, error: 'Invalid backup file structure: No finance entities found.' };
    }

    const collections = ['accounts', 'transactions', 'budgets', 'goals', 'recurring'];
    for (const key of collections) {
      if (backup[key] !== undefined && !Array.isArray(backup[key])) {
        return { valid: false, error: `Invalid backup format: "${key}" must be an array.` };
      }
      if (Array.isArray(backup[key])) {
        for (const item of backup[key]) {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
            return { valid: false, error: `Corrupted record in "${key}": missing valid string id.` };
          }
        }
      }
    }

    const targetAccounts = Array.isArray(backup.accounts) ? backup.accounts : existingAccounts;
    const validAccountIds = new Set(targetAccounts.map(a => a.id).filter(Boolean));
    const validAccountNames = new Set(targetAccounts.map(a => a.name).filter(Boolean));

    for (const acc of (backup.accounts || [])) {
      const bal = Number(acc.balance);
      if (!Number.isFinite(bal)) {
        return { valid: false, error: `Account "${acc.name || acc.id}" has invalid non-numeric balance.` };
      }
    }

    if (Array.isArray(backup.transactions) && backup.transactions.length > 0 && validAccountIds.size === 0) {
      return { valid: false, error: 'Cannot import transactions when no valid accounts exist.' };
    }

    for (const tx of (backup.transactions || [])) {
      const amt = Number(tx.amount);
      if (!Number.isFinite(amt)) {
        return { valid: false, error: `Transaction "${tx.description || tx.id}" has invalid amount.` };
      }
      if (tx.accountId && !validAccountIds.has(tx.accountId)) {
        return { valid: false, error: `Transaction "${tx.id}" references missing accountId "${tx.accountId}".` };
      }
      if (tx.destinationAccountId && !validAccountIds.has(tx.destinationAccountId)) {
        return { valid: false, error: `Transfer "${tx.id}" references missing destinationAccountId "${tx.destinationAccountId}".` };
      }
      if (!tx.accountId && tx.account && !validAccountNames.has(tx.account) && !validAccountIds.has(tx.account)) {
        return { valid: false, error: `Transaction "${tx.id}" references unknown account "${tx.account}".` };
      }
    }

    for (const rec of (backup.recurring || [])) {
      const amt = Number(rec.amount);
      if (!Number.isFinite(amt)) {
        return { valid: false, error: `Recurring obligation "${rec.name || rec.id}" has invalid amount.` };
      }
      if (rec.accountId && !validAccountIds.has(rec.accountId)) {
        return { valid: false, error: `Recurring rule "${rec.id}" references missing accountId "${rec.accountId}".` };
      }
    }

    if (backup.recurring_executions !== undefined) {
      if (!Array.isArray(backup.recurring_executions)) {
        return { valid: false, error: 'recurring_executions must be an array.' };
      }
      const seenExecKeys = new Set();
      for (const exec of backup.recurring_executions) {
        if (!exec || typeof exec.idempotencyKey !== 'string' || !exec.recurringId) {
          return { valid: false, error: 'Recurring execution record missing idempotencyKey or recurringId.' };
        }
        if (seenExecKeys.has(exec.idempotencyKey)) {
          return { valid: false, error: `Duplicate recurring_executions idempotencyKey "${exec.idempotencyKey}".` };
        }
        seenExecKeys.add(exec.idempotencyKey);
      }
    }

    if (backup.liabilities !== undefined) {
      if (!Array.isArray(backup.liabilities)) return { valid: false, error: 'liabilities must be an array.' };
      const seenLiabIds = new Set();
      for (const l of backup.liabilities) {
        if (!l || typeof l.id !== 'string' || !l.name) return { valid: false, error: 'Liability record missing id or name.' };
        if (seenLiabIds.has(l.id)) return { valid: false, error: `Duplicate liability id "${l.id}".` };
        if (!Number.isInteger(l.outstandingPrincipalMinor) || l.outstandingPrincipalMinor < 0) {
          return { valid: false, error: `Liability "${l.id}" has invalid outstandingPrincipalMinor.` };
        }
        seenLiabIds.add(l.id);
      }
    }

    if (backup.liability_payments !== undefined) {
      if (!Array.isArray(backup.liability_payments)) return { valid: false, error: 'liability_payments must be an array.' };
      const seenPayIds = new Set();
      for (const p of backup.liability_payments) {
        if (!p || typeof p.id !== 'string' || !p.liabilityId) return { valid: false, error: 'Liability payment missing id or liabilityId.' };
        if (seenPayIds.has(p.id)) return { valid: false, error: `Duplicate liability_payment id "${p.id}".` };
        seenPayIds.add(p.id);
      }
    }

    for (const emiKey of ['emi_schedules', 'emi_installments', 'emi_payments']) {
      if (backup[emiKey] !== undefined) {
        if (!Array.isArray(backup[emiKey])) return { valid: false, error: `${emiKey} must be an array.` };
        const seen = new Set();
        for (const item of backup[emiKey]) {
          if (!item || typeof item.id !== 'string') return { valid: false, error: `${emiKey} record missing id.` };
          if (seen.has(item.id)) return { valid: false, error: `Duplicate ${emiKey} id "${item.id}".` };
          seen.add(item.id);
        }
      }
    }
    if (Array.isArray(backup.emi_schedules) && Array.isArray(backup.liabilities)) {
      const validLiabIds = new Set(backup.liabilities.map(l => l.id));
      for (const s of backup.emi_schedules) {
        if (!s.liabilityId || !validLiabIds.has(s.liabilityId)) {
          return { valid: false, error: `EMI schedule "${s.id}" references missing liabilityId "${s.liabilityId}".` };
        }
      }
    }
    if (Array.isArray(backup.emi_installments) && Array.isArray(backup.emi_schedules)) {
      const validSchedIds = new Set(backup.emi_schedules.map(s => s.id));
      for (const inst of backup.emi_installments) {
        if (!inst.scheduleId || !validSchedIds.has(inst.scheduleId)) {
          return { valid: false, error: `EMI installment "${inst.id}" references missing scheduleId "${inst.scheduleId}".` };
        }
      }
    }
    if (Array.isArray(backup.emi_payments)) {
      const seenEmiPayKeys = new Set();
      for (const p of backup.emi_payments) {
        if (p.idempotencyKey) {
          if (seenEmiPayKeys.has(p.idempotencyKey)) {
            return { valid: false, error: `Duplicate emi_payments idempotencyKey "${p.idempotencyKey}".` };
          }
          seenEmiPayKeys.add(p.idempotencyKey);
        }
      }
    }

    for (const e56Key of ['investments', 'investment_transactions', 'investment_valuations', 'other_assets', 'other_asset_valuations', 'net_worth_snapshots']) {
      if (backup[e56Key] !== undefined) {
        if (!Array.isArray(backup[e56Key])) return { valid: false, error: `${e56Key} must be an array.` };
        const seen = new Set();
        for (const item of backup[e56Key]) {
          if (!item || typeof item.id !== 'string') return { valid: false, error: `${e56Key} record missing id.` };
          if (seen.has(item.id)) return { valid: false, error: `Duplicate ${e56Key} id "${item.id}".` };
          seen.add(item.id);
        }
      }
    }

    for (const bgt of (backup.budgets || [])) {
      const lim = Number(bgt.limit ?? bgt.allocated);
      if (!Number.isFinite(lim)) {
        return { valid: false, error: `Budget "${bgt.category || bgt.id}" has invalid limit.` };
      }
    }

    for (const gol of (backup.goals || [])) {
      if (!Number.isFinite(Number(gol.targetAmount)) || !Number.isFinite(Number(gol.currentAmount ?? 0))) {
        return { valid: false, error: `Goal "${gol.title || gol.id}" has invalid target/current amount.` };
      }
    }

    if (backup.rules !== undefined) {
      if (!Array.isArray(backup.rules)) {
        return { valid: false, error: 'Invalid backup format: "rules" must be an array.' };
      }
      for (const rul of backup.rules) {
        if (!rul || typeof rul !== 'object' || typeof rul.id !== 'string' || !rul.id.trim()) {
          return { valid: false, error: 'Corrupted record in "rules": missing valid string id.' };
        }
      }
    }

    const validCoaIds = new Set();
    if (backup.chartOfAccounts !== undefined) {
      if (!Array.isArray(backup.chartOfAccounts)) {
        return { valid: false, error: 'Invalid backup format: "chartOfAccounts" must be an array.' };
      }
      for (const coa of backup.chartOfAccounts) {
        if (!coa || typeof coa !== 'object' || typeof coa.id !== 'string' || !coa.id.trim()) {
          return { valid: false, error: 'Corrupted record in "chartOfAccounts": missing valid string id.' };
        }
        if (validCoaIds.has(coa.id)) {
          return { valid: false, error: `Duplicate chartOfAccounts id "${coa.id}" in backup.` };
        }
        validCoaIds.add(coa.id);
      }
    }

    if (backup.journalEntries !== undefined) {
      if (!Array.isArray(backup.journalEntries)) {
        return { valid: false, error: 'Invalid backup format: "journalEntries" must be an array.' };
      }
      if (backup.journalEntries.length > 0 && !Array.isArray(backup.chartOfAccounts)) {
        return { valid: false, error: 'Invalid backup format: "chartOfAccounts" is required when "journalEntries" are present.' };
      }

      const seenJeIds = new Set();
      for (const je of backup.journalEntries) {
        if (!je || typeof je !== 'object' || typeof je.id !== 'string' || !je.id.trim()) {
          return { valid: false, error: 'Corrupted record in "journalEntries": missing valid string id.' };
        }
        if (seenJeIds.has(je.id)) {
          return { valid: false, error: `Duplicate journal entry id "${je.id}" in backup.` };
        }
        seenJeIds.add(je.id);
      }

      const seenPostingIds = new Set();
      const seenReversalTargets = new Set();
      for (const je of backup.journalEntries) {
        if (je.entryType === 'REVERSAL' && (typeof je.reversalOf !== 'string' || !je.reversalOf.trim())) {
          return { valid: false, error: `Reversal journal entry "${je.id}" is missing a valid "reversalOf" reference.` };
        }
        if (je.reversalOf !== undefined && je.reversalOf !== null) {
          if (typeof je.reversalOf !== 'string' || !je.reversalOf.trim()) {
            return { valid: false, error: `Journal entry "${je.id}" has invalid "reversalOf" reference.` };
          }
          if (je.reversalOf === je.id || !seenJeIds.has(je.reversalOf)) {
            return { valid: false, error: `Journal entry "${je.id}" references missing or orphaned reversalOf "${je.reversalOf}".` };
          }
          if (seenReversalTargets.has(je.reversalOf)) {
            return { valid: false, error: `Duplicate reversal reference for journal entry "${je.reversalOf}".` };
          }
          seenReversalTargets.add(je.reversalOf);
        }
        if (je.replacesEntryId !== undefined && je.replacesEntryId !== null) {
          if (typeof je.replacesEntryId !== 'string' || !je.replacesEntryId.trim()) {
            return { valid: false, error: `Journal entry "${je.id}" has invalid "replacesEntryId" reference.` };
          }
          if (je.replacesEntryId === je.id || !seenJeIds.has(je.replacesEntryId)) {
            return { valid: false, error: `Journal entry "${je.id}" references missing or orphaned replacesEntryId "${je.replacesEntryId}".` };
          }
        }

        const lines = Array.isArray(je.postings) ? je.postings : je.lines;
        if (!Array.isArray(lines) || lines.length < 2) {
          return { valid: false, error: `Journal entry "${je.id}" must contain at least 2 postings.` };
        }
        const byCur = new Map();
        for (const l of lines) {
          if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !l.id.trim()) {
            return { valid: false, error: `Posting in journal entry "${je.id}" is missing a valid string id.` };
          }
          if (seenPostingIds.has(l.id)) {
            return { valid: false, error: `Duplicate posting id "${l.id}" in backup.` };
          }
          seenPostingIds.add(l.id);

          if (typeof l.coaAccountId !== 'string' || !l.coaAccountId.trim() || !validCoaIds.has(l.coaAccountId)) {
            return { valid: false, error: `Posting "${l.id}" in journal entry "${je.id}" references unknown COA account "${l.coaAccountId}".` };
          }

          const d = Number(l.debitMinor ?? 0);
          const c = Number(l.creditMinor ?? 0);
          if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0 || ((d > 0) === (c > 0))) {
            return { valid: false, error: `Invalid posting minor amounts in journal entry "${je.id}".` };
          }
          const cur = String(l.currency || je.currency || 'USD').toUpperCase();
          const prev = byCur.get(cur) || { d: 0, c: 0 };
          prev.d += d;
          prev.c += c;
          byCur.set(cur, prev);
        }
        for (const [cur, tot] of byCur.entries()) {
          if (tot.d <= 0 || tot.d !== tot.c) {
            return { valid: false, error: `Unbalanced journal entry "${je.id}" in backup (${cur}: ${tot.d} != ${tot.c}).` };
          }
        }
      }
    }

    return { valid: true, payload: backup };
  }

  /**
   * Validate and persist a parsed JSON backup object directly into Store/IndexedDB.
   * @param {Object} raw
   * @returns {Promise<{success: boolean, error?: string}>}
   */
  static async restoreBackupObject(raw) {
    const currentState = store.getState();
    const validation = this.validateBackupPayload(raw, currentState.accounts || []);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    const backup = validation.payload;
    const restorePayload = {
      transactions: backup.transactions || currentState.transactions,
      accounts: backup.accounts || currentState.accounts,
      budgets: backup.budgets || currentState.budgets,
      goals: backup.goals || currentState.goals,
      recurring: backup.recurring || currentState.recurring || [],
      rules: backup.rules || currentState.rules || [],
      settings: backup.settings || currentState.settings
    };

    if (Array.isArray(backup.journalEntries)) {
      restorePayload.journalEntries = backup.journalEntries;
      restorePayload.chartOfAccounts = Array.isArray(backup.chartOfAccounts)
        ? backup.chartOfAccounts
        : [];
    } else if (Array.isArray(backup.chartOfAccounts)) {
      restorePayload.chartOfAccounts = backup.chartOfAccounts;
    }

    const setRes = await store.setState(restorePayload, true);
    if (setRes && setRes.success && Array.isArray(backup.recurring_executions) && backup.recurring_executions.length > 0) {
      await storage.persistEntityTransaction({
        stores: ['recurring_executions'],
        operation: (ctx) => {
          for (const exec of backup.recurring_executions) {
            ctx.put('recurring_executions', exec);
          }
        }
      });
    }
    if (setRes && setRes.success && (Array.isArray(backup.liabilities) || Array.isArray(backup.liability_payments))) {
      const liabStores = [];
      if (Array.isArray(backup.liabilities) && backup.liabilities.length > 0) liabStores.push('liabilities');
      if (Array.isArray(backup.liability_payments) && backup.liability_payments.length > 0) liabStores.push('liability_payments');
      if (liabStores.length > 0) {
        await storage.persistEntityTransaction({
          stores: liabStores,
          operation: (ctx) => {
            if (liabStores.includes('liabilities')) {
              for (const l of backup.liabilities) ctx.put('liabilities', l);
            }
            if (liabStores.includes('liability_payments')) {
              for (const p of backup.liability_payments) ctx.put('liability_payments', p);
            }
          }
        });
      }
    }
    if (setRes && setRes.success && (Array.isArray(backup.emi_schedules) || Array.isArray(backup.emi_installments) || Array.isArray(backup.emi_payments))) {
      const emiStores = ['emi_schedules', 'emi_installments', 'emi_payments'].filter(k => Array.isArray(backup[k]) && backup[k].length > 0);
      if (emiStores.length > 0) {
        await storage.persistEntityTransaction({
          stores: emiStores,
          operation: (ctx) => {
            for (const k of emiStores) {
              for (const item of backup[k]) ctx.put(k, item);
            }
          }
        });
      }
    }
    if (setRes && setRes.success) {
      const e56Stores = ['investments', 'investment_transactions', 'investment_valuations', 'other_assets', 'other_asset_valuations', 'net_worth_snapshots']
        .filter(k => Array.isArray(backup[k]) && backup[k].length > 0);
      if (e56Stores.length > 0) {
        await storage.persistEntityTransaction({
          stores: e56Stores,
          operation: (ctx) => {
            for (const k of e56Stores) {
              for (const item of backup[k]) ctx.put(k, item);
            }
          }
        });
      }
    }
    return setRes;
  }

  /**
   * Parse and validate CSV text without mutating state.
   * @param {string} text
   * @param {Array} existingAccounts
   * @returns {{ valid: boolean, records?: Array, error?: string }}
   */
  static parseCSVText(text, existingAccounts = []) {
    const lines = String(text || '').split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) {
      return { valid: false, error: 'CSV file is empty or missing headers.' };
    }

    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
    const accountColIdx = headers.findIndex(h => h === 'account' || h === 'accountid');
    const validAccountIds = new Set(existingAccounts.map(a => a.id));
    const validAccountNames = new Set(existingAccounts.map(a => a.name));
    const parsedRecords = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map(c => c.trim().replace(/^["']|["']$/g, ''));
      if (cols.length < 4) {
        return { valid: false, error: `Malformed CSV row at line ${i + 1}: expected at least 4 columns.` };
      }

      const date = cols[0] || new Date().toISOString().split('T')[0];
      const description = cols[1] || 'Imported Entry';
      const category = cols[2] || 'General';
      const rawType = (cols[3] || 'expense').toLowerCase();
      const type = rawType.includes('inc') ? 'income' : (rawType.includes('ref') ? 'refund' : 'expense');
      const rawAmt = cols[4] !== undefined && cols[4] !== '' ? cols[4] : cols[3];
      const amount = parseFloat(rawAmt);

      if (!Number.isFinite(amount) || amount <= 0) {
        return { valid: false, error: `Invalid numeric amount at CSV line ${i + 1}.` };
      }

      const record = { date, description, category, type, amount };

      if (accountColIdx !== -1 && cols[accountColIdx]) {
        const ref = cols[accountColIdx];
        const matched = existingAccounts.find(a => a.id === ref || a.name === ref);
        if (!matched && !validAccountIds.has(ref) && !validAccountNames.has(ref)) {
          return {
            valid: false,
            error: `CSV line ${i + 1} references unknown account "${ref}". Import aborted without reassigning.`
          };
        }
        record.accountId = matched.id;
        record.account = matched.name;
      }

      parsedRecords.push(record);
    }

    if (parsedRecords.length === 0) {
      return { valid: false, error: 'No valid records parsed from CSV.' };
    }

    return { valid: true, records: parsedRecords };
  }

  /**
   * Import JSON system backup
   * Supports root schema or nested state_v1 / app_state schemas.
   * @param {File} file
   */
  static async importJSON(file) {
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const validation = this.validateBackupPayload(raw, store.getState().accounts || []);
      if (!validation.valid) {
        throw new Error(validation.error);
      }

      const backup = validation.payload;
      const txCount = backup.transactions?.length || 0;
      const accCount = backup.accounts?.length || 0;
      const bgtCount = backup.budgets?.length || 0;
      const golCount = backup.goals?.length || 0;
      const recCount = backup.recurring?.length || 0;

      Modal.openCustom('Restore System Backup', `
        <p class="text-sm mb-3">Found <strong>${txCount}</strong> transactions, <strong>${accCount}</strong> accounts, <strong>${bgtCount}</strong> budgets, <strong>${golCount}</strong> goals, and <strong>${recCount}</strong> recurring rules.</p>
        <p class="text-xs text-warning mb-4">Warning: Restoring will replace your active local workspace entities in IndexedDB.</p>
        <div id="import-json-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button id="confirm-restore-btn" class="btn btn-primary btn-sm">Confirm Restore</button>
        </div>
      `, (modalEl) => {
        const confirmBtn = modalEl.querySelector('#confirm-restore-btn');
        const errEl = modalEl.querySelector('#import-json-error');
        if (confirmBtn) {
          confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            if (errEl) errEl.style.display = 'none';
            const result = await this.restoreBackupObject(raw);
            if (result && result.success) {
              Modal.closeCustom();
              Toast.show({
                type: 'success',
                title: 'Backup Restored',
                message: 'Successfully restored and committed workspace snapshot to IndexedDB.'
              });
            } else {
              confirmBtn.disabled = false;
              const msg = result?.error || 'Failed to persist restored backup.';
              if (errEl) {
                errEl.textContent = msg;
                errEl.style.display = 'block';
              }
              Toast.show({
                type: 'error',
                title: 'Restore Failed',
                message: msg
              });
            }
          });
        }
      });
    } catch (err) {
      Toast.show({
        type: 'error',
        title: 'Restore Failed',
        message: err.message || 'Malformed JSON backup file.'
      });
    }
  }

  /**
   * Import CSV statement file with XSS sanitization, FK validation, and atomic commit.
   * @param {File} file
   */
  static async importCSV(file) {
    try {
      const text = await file.text();
      const parsed = this.parseCSVText(text, store.getState().accounts || []);
      if (!parsed.valid) {
        throw new Error(parsed.error);
      }
      const parsedRecords = parsed.records;

      const previewRows = parsedRecords.slice(0, 5).map(r => {
        const safeDesc = FormatUtil.escapeHTML(r.description);
        const safeDate = FormatUtil.escapeHTML(r.date);
        return `<div>${safeDate} | ${safeDesc} | $${r.amount.toFixed(2)} (${r.type})</div>`;
      }).join('');

      Modal.openCustom('Confirm CSV Ledger Import', `
        <p class="text-sm mb-3">Parsed <strong>${parsedRecords.length}</strong> transaction entries from <em>${FormatUtil.escapeHTML(file.name)}</em>.</p>
        <div style="max-height: 180px; overflow-y: auto; background: var(--bg-surface-elevated);" class="p-2 rounded mb-4 text-xs font-mono">
          ${previewRows}
          ${parsedRecords.length > 5 ? `<div class="text-muted mt-1">...and ${parsedRecords.length - 5} more entries</div>` : ''}
        </div>
        <div id="import-csv-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button id="confirm-csv-btn" class="btn btn-primary btn-sm">Import Records</button>
        </div>
      `, (modalEl) => {
        const confirmBtn = modalEl.querySelector('#confirm-csv-btn');
        const errEl = modalEl.querySelector('#import-csv-error');
        if (confirmBtn) {
          confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            if (errEl) errEl.style.display = 'none';
            const res = await store.importTransactionsBatchAsync(parsedRecords);
            if (res && res.success) {
              Modal.closeCustom();
              Toast.show({
                type: 'success',
                title: 'CSV Import Complete',
                message: `Committed ${res.count} transactions to IndexedDB.`
              });
            } else {
              confirmBtn.disabled = false;
              const msg = res?.error || 'Failed to commit imported CSV records.';
              if (errEl) {
                errEl.textContent = msg;
                errEl.style.display = 'block';
              }
              Toast.show({
                type: 'error',
                title: 'Import Failed',
                message: msg
              });
            }
          });
        }
      });
    } catch (err) {
      Toast.show({
        type: 'error',
        title: 'Import Failed',
        message: err.message || 'Could not parse CSV file.'
      });
    }
  }
}
