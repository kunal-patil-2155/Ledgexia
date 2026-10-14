/**
 * Ledgexia Data Importer & Parser Module
 * Handles JSON backup restore and CSV statement import parsing & validation.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';

export class Importer {
  /**
   * Import JSON system backup
   * @param {File} file 
   */
  static async importJSON(file) {
    try {
      const text = await file.text();
      const backup = JSON.parse(text);

      if (!backup.transactions && !backup.accounts && !backup.budgets) {
        throw new Error('Invalid backup file structure.');
      }

      Modal.openCustom('Restore System Backup', `
        <p class="text-sm mb-3">Found <strong>${backup.transactions?.length || 0}</strong> transactions, <strong>${backup.budgets?.length || 0}</strong> budgets, and <strong>${backup.goals?.length || 0}</strong> goals in backup file.</p>
        <p class="text-xs text-warning mb-4">Warning: Restoring will merge data into your active local workspace.</p>
        <div class="flex justify-end gap-2">
          <button class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button id="confirm-restore-btn" class="btn btn-primary btn-sm">Confirm Restore</button>
        </div>
      `, (modalEl) => {
        const confirmBtn = modalEl.querySelector('#confirm-restore-btn');
        if (confirmBtn) {
          confirmBtn.addEventListener('click', () => {
            store.setState({
              transactions: backup.transactions || store.getState().transactions,
              budgets: backup.budgets || store.getState().budgets,
              goals: backup.goals || store.getState().goals,
              accounts: backup.accounts || store.getState().accounts,
              settings: backup.settings || store.getState().settings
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
   * Import CSV statement file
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
        const cols = lines[i].split(',').map(c => c.trim().replace(/"/g, ''));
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

      Modal.openCustom('Confirm CSV Ledger Import', `
        <p class="text-sm mb-3">Parsed <strong>${parsedRecords.length}</strong> transaction entries from <em>${file.name}</em>.</p>
        <div style="max-height: 180px; overflow-y: auto; background: var(--bg-tertiary);" class="p-2 rounded mb-4 text-xs font-mono">
          ${parsedRecords.slice(0, 5).map(r => `<div>${r.date} | ${r.description} | $${r.amount} (${r.type})</div>`).join('')}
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
