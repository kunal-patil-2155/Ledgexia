/**
 * Ledgexia Data Importer & Parser Module
 * Handles JSON backup restore and CSV statement import parsing & validation.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { FormatUtil } from '../utils/formatting.js';

export class Importer {
  /**
   * Import JSON system backup
   * Supports root schema or nested state_v1 / app_state schemas.
   * @param {File} file 
   */
  static async importJSON(file) {
    try {
      const text = await file.text();
      const raw = JSON.parse(text);

      // Unpack nested state if present (e.g. from storage dump or BackupManager)
      const backup = raw.state_v1 || raw.app_state || raw;

      if (!backup.transactions && !backup.accounts && !backup.budgets && !backup.goals && !backup.recurring) {
        throw new Error('Invalid backup file structure: No finance entities found.');
      }

      const txCount = backup.transactions?.length || 0;
      const accCount = backup.accounts?.length || 0;
      const bgtCount = backup.budgets?.length || 0;
      const golCount = backup.goals?.length || 0;
      const recCount = backup.recurring?.length || 0;

      Modal.openCustom('Restore System Backup', `
        <p class="text-sm mb-3">Found <strong>${txCount}</strong> transactions, <strong>${accCount}</strong> accounts, <strong>${bgtCount}</strong> budgets, <strong>${golCount}</strong> goals, and <strong>${recCount}</strong> recurring rules.</p>
        <p class="text-xs text-warning mb-4">Warning: Restoring will merge data into your active local workspace.</p>
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button id="confirm-restore-btn" class="btn btn-primary btn-sm">Confirm Restore</button>
        </div>
      `, (modalEl) => {
        const confirmBtn = modalEl.querySelector('#confirm-restore-btn');
        if (confirmBtn) {
          confirmBtn.addEventListener('click', () => {
            const currentState = store.getState();
            store.setState({
              transactions: backup.transactions || currentState.transactions,
              accounts: backup.accounts || currentState.accounts,
              budgets: backup.budgets || currentState.budgets,
              goals: backup.goals || currentState.goals,
              recurring: backup.recurring || currentState.recurring || [],
              settings: backup.settings || currentState.settings
            });
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Backup Restored',
              message: 'Successfully restored workspace data snapshot.'
            });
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
   * Import CSV statement file with XSS sanitization
   * @param {File} file 
   */
  static async importCSV(file) {
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);

      if (lines.length < 2) throw new Error('CSV file is empty or missing headers.');

      const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
      const parsedRecords = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map(c => c.trim().replace(/^["']|["']$/g, ''));
        if (cols.length >= 4) {
          const date = cols[0] || new Date().toISOString().split('T')[0];
          const description = cols[1] || 'Imported Entry';
          const category = cols[2] || 'General';
          const type = (cols[3] || 'expense').toLowerCase().includes('inc') ? 'income' : 'expense';
          const amount = parseFloat(cols[4] || cols[3] || 0) || 0;

          parsedRecords.push({ date, description, category, type, amount });
        }
      }

      if (parsedRecords.length === 0) throw new Error('No valid records parsed from CSV.');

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
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button id="confirm-csv-btn" class="btn btn-primary btn-sm">Import Records</button>
        </div>
      `, (modalEl) => {
        const confirmBtn = modalEl.querySelector('#confirm-csv-btn');
        if (confirmBtn) {
          confirmBtn.addEventListener('click', () => {
            parsedRecords.forEach(rec => {
              store.addTransaction(rec);
            });
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'CSV Import Complete',
              message: `Added ${parsedRecords.length} transactions to your ledger.`
            });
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
        if (confirmBtn) {
          confirmBtn.addEventListener('click', () => {
            parsedRecords.forEach(rec => store.addTransaction(rec));
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'CSV Import Completed',
              message: `Imported ${parsedRecords.length} transaction entries.`
            });
          });
        }
      });

    } catch (err) {
      Toast.show({
        type: 'error',
        title: 'CSV Import Failed',
        message: err.message || 'Invalid CSV statement format.'
      });
    }
  }
}
