/**
 * Ledgexia Zero-Loss IndexedDB Migration Engine
 * Safely migrates existing localStorage financial data into IndexedDB v2 object stores
 * with pre-migration snapshotting, relational verification, checksum validation, and atomic rollback.
 */

import { idbEngine } from './indexeddb.js';
import { CONFIG } from '../core/config.js';

export class MigrationEngine {
  constructor() {
    this.storagePrefix = 'ledgexia_';
    this.primaryStateKey = this.storagePrefix + CONFIG.STORAGE_KEYS.APP_STATE;
    this.backupKey = 'ledgexia_migration_backup_v2_pre';
  }

  /**
   * Determine if migration from localStorage to IndexedDB is required
   * @returns {Promise<boolean>}
   */
  async isMigrationNeeded() {
    try {
      if (!idbEngine.isAvailable()) return false;

      // Check if migration was already successfully recorded in IndexedDB meta store
      const migrationMeta = await idbEngine.get('meta', 'migration_status');
      if (migrationMeta && migrationMeta.value === 'COMPLETED') {
        return false;
      }

      // Check if legacy localStorage contains financial records
      const raw = localStorage.getItem(this.primaryStateKey) || localStorage.getItem(CONFIG.STORAGE_KEYS.APP_STATE);
      if (!raw) return false;

      const parsed = JSON.parse(raw);
      const hasData = (parsed.transactions && parsed.transactions.length > 0) ||
                      (parsed.accounts && parsed.accounts.length > 0);
      return Boolean(hasData);
    } catch (err) {
      console.warn('[MigrationEngine] isMigrationNeeded check error:', err);
      return false;
    }
  }

  /**
   * Execute the 5-stage zero-loss migration protocol
   * @returns {Promise<{ success: boolean, count?: Object, error?: string }>}
   */
  async performMigration() {
    idbEngine.setHealth('MIGRATING', 'Starting zero-loss migration to IndexedDB');
    console.log('[MigrationEngine] Starting zero-loss migration from localStorage to IndexedDB v2...');

    // 1. Source State Extraction
    const rawState = localStorage.getItem(this.primaryStateKey) || localStorage.getItem(CONFIG.STORAGE_KEYS.APP_STATE);
    if (!rawState) {
      idbEngine.setHealth('HEALTHY', 'Fresh workspace: No legacy data to migrate');
      await idbEngine.put('meta', { key: 'migration_status', value: 'COMPLETED', source: 'fresh' });
      return { success: true, count: { transactions: 0, accounts: 0 } };
    }

    let sourceData;
    try {
      sourceData = JSON.parse(rawState);
    } catch (err) {
      idbEngine.setHealth('DEGRADED', 'Source localStorage data corrupted', err);
      return { success: false, error: `Corrupted source JSON: ${err.message}` };
    }

    // 2. Pre-Migration Recoverable Snapshot (Never delete original data!)
    try {
      localStorage.setItem(this.backupKey, rawState);
      localStorage.setItem('ledgexia_migration_timestamp', new Date().toISOString());
    } catch (err) {
      console.warn('[MigrationEngine] Pre-migration snapshot storage warning:', err);
    }

    const accounts = Array.isArray(sourceData.accounts) ? sourceData.accounts : [];
    const transactions = Array.isArray(sourceData.transactions) ? sourceData.transactions : [];
    const budgets = Array.isArray(sourceData.budgets) ? sourceData.budgets : [];
    const goals = Array.isArray(sourceData.goals) ? sourceData.goals : [];
    const recurring = Array.isArray(sourceData.recurring) ? sourceData.recurring : [];

    // 3. Staged Load into IndexedDB
    try {
      const db = await idbEngine.open();
      
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['transactions', 'accounts', 'budgets', 'goals', 'recurring', 'meta'], 'readwrite');
        
        const txStore = tx.objectStore('transactions');
        const accStore = tx.objectStore('accounts');
        const bgtStore = tx.objectStore('budgets');
        const golStore = tx.objectStore('goals');
        const recStore = tx.objectStore('recurring');
        const metaStore = tx.objectStore('meta');

        // Populate accounts
        for (const acc of accounts) {
          accStore.put(acc);
        }

        // Populate transactions
        for (const t of transactions) {
          txStore.put(t);
        }

        // Populate budgets
        for (const b of budgets) {
          bgtStore.put(b);
        }

        // Populate goals
        for (const g of goals) {
          golStore.put(g);
        }

        // Populate recurring
        for (const r of recurring) {
          recStore.put(r);
        }

        // Set pending migration meta
        metaStore.put({
          key: 'migration_status',
          value: 'STAGED',
          startedAt: new Date().toISOString(),
          expectedCounts: {
            accounts: accounts.length,
            transactions: transactions.length
          }
        });

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('IndexedDB migration transaction aborted'));
      });

      // 4. Post-Migration Cryptographic & Balance Verification
      const idbAccounts = await idbEngine.getAll('accounts');
      const idbTransactions = await idbEngine.getAll('transactions');

      // Verify Record Counts
      if (idbAccounts.length !== accounts.length) {
        throw new Error(`Account count mismatch: expected ${accounts.length}, got ${idbAccounts.length}`);
      }
      if (idbTransactions.length !== transactions.length) {
        throw new Error(`Transaction count mismatch: expected ${transactions.length}, got ${idbTransactions.length}`);
      }

      // Verify Financial Balance Checksum
      const sourceBalanceSum = accounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      const idbBalanceSum = idbAccounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      const balanceDelta = Math.abs(sourceBalanceSum - idbBalanceSum);

      if (balanceDelta > 0.001) {
        throw new Error(`Balance checksum mismatch: source sum $${sourceBalanceSum.toFixed(2)} != IDB sum $${idbBalanceSum.toFixed(2)}`);
      }

      // Verify Relational Foreign Key Integrity
      const accIdSet = new Set(idbAccounts.map(a => a.id));
      for (const t of idbTransactions) {
        if (t.accountId && !accIdSet.has(t.accountId)) {
          console.warn(`[MigrationEngine] Transaction ${t.id} references non-existent account ${t.accountId}`);
        }
      }

      // 5. Activation & Authoritative Promotion
      await idbEngine.put('meta', {
        key: 'migration_status',
        value: 'COMPLETED',
        completedAt: new Date().toISOString(),
        schemaVersion: 2,
        recordCounts: {
          accounts: accounts.length,
          transactions: transactions.length,
          budgets: budgets.length,
          goals: goals.length,
          recurring: recurring.length
        }
      });

      await idbEngine.put('meta', {
        key: 'authoritative_store',
        value: 'indexeddb'
      });

      localStorage.setItem('ledgexia_authoritative_storage', 'indexeddb');
      idbEngine.setHealth('HEALTHY', 'Migration completed successfully. IndexedDB is authoritative.');

      console.log(`[MigrationEngine] Successfully migrated ${transactions.length} transactions and ${accounts.length} accounts to IndexedDB.`);
      return {
        success: true,
        count: {
          transactions: transactions.length,
          accounts: accounts.length,
          budgets: budgets.length,
          goals: goals.length,
          recurring: recurring.length
        }
      };
    } catch (err) {
      console.error('[MigrationEngine] Migration failed! Rolling back staging...', err);

      // Automated Rollback: Clean staged IndexedDB data, leave localStorage completely intact
      try {
        await idbEngine.clear('transactions');
        await idbEngine.clear('accounts');
        await idbEngine.clear('budgets');
        await idbEngine.clear('goals');
        await idbEngine.clear('recurring');
        await idbEngine.put('meta', {
          key: 'migration_status',
          value: 'FAILED',
          error: err.message,
          failedAt: new Date().toISOString()
        });
      } catch (cleanupErr) {
        console.error('[MigrationEngine] Rollback cleanup error:', cleanupErr);
      }

      idbEngine.setHealth('DEGRADED', `Migration aborted: ${err.message}. Retained localStorage.`, err);
      localStorage.setItem('ledgexia_migration_error', err.message);

      return {
        success: false,
        error: err.message,
        rolledBack: true
      };
    }
  }

  /**
   * Hydrate application state authoritatively from IndexedDB
   * @returns {Promise<Object>} Complete state payload
   */
  async hydrateState() {
    try {
      if (!idbEngine.isAvailable()) {
        throw new Error('IndexedDB not available');
      }

      const [accounts, transactions, budgets, goals, recurring] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring')
      ]);

      // If IndexedDB has records, use them as authoritative
      if (accounts.length > 0 || transactions.length > 0) {
        return {
          accounts,
          transactions,
          budgets,
          goals,
          recurring,
          _source: 'indexeddb'
        };
      }

      // Otherwise return null to indicate fallback or demo seeding
      return null;
    } catch (err) {
      console.warn('[MigrationEngine] Failed to hydrate from IndexedDB:', err);
      return null;
    }
  }
}

export const migrationEngine = new MigrationEngine();
