/**
 * Ledgexia Data Importer & Parser Module
 * Handles JSON backup restore and CSV statement import parsing, relational validation,
 * atomic persistence, and commit-gated UI confirmations.
 */

import { store } from '../core/state.js';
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
    return await store.setState({
      transactions: backup.transactions || currentState.transactions,
      accounts: backup.accounts || currentState.accounts,
      budgets: backup.budgets || currentState.budgets,
      goals: backup.goals || currentState.goals,
      recurring: backup.recurring || currentState.recurring || [],
      settings: backup.settings || currentState.settings
    }, true);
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
