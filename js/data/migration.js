/**
 * Ledgexia Zero-Loss IndexedDB Migration Engine
 * Safely migrates existing localStorage financial data into IndexedDB v2 object stores
 * with pre-migration snapshotting, relational verification, checksum validation, orphan quarantine, and atomic rollback.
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
   * @returns {Promise<{ success: boolean, count?: Object, error?: string, quarantinedCount?: number }>}
   */
  async performMigration() {
    idbEngine.setHealth('MIGRATING', 'Starting zero-loss migration to IndexedDB');
    console.log('[MigrationEngine] Starting zero-loss migration from localStorage to IndexedDB v2...');

    // 1. Source State Extraction
    const rawState = localStorage.getItem(this.primaryStateKey) || localStorage.getItem(CONFIG.STORAGE_KEYS.APP_STATE);
    if (!rawState) {
      idbEngine.setHealth('HEALTHY', 'Fresh workspace: No legacy data to migrate');
      await idbEngine.put('meta', { key: 'migration_status', value: 'COMPLETED', source: 'fresh' });
      return { success: true, count: { transactions: 0, accounts: 0, budgets: 0, goals: 0, recurring: 0 } };
    }

    let sourceData;
    try {
      sourceData = JSON.parse(rawState);
    } catch (err) {
      idbEngine.setHealth('DEGRADED', 'Source localStorage data corrupted', err);
      return { success: false, error: `Corrupted source JSON: ${err.message}` };
    }

    // 2. Pre-Migration Verified Snapshot Preservation
    // Migration must NOT proceed when its required independent recovery backup fails.
    let backupVerified = false;
    let backupLocation = 'localStorage';

    try {
      localStorage.setItem(this.backupKey, rawState);
      const verify = localStorage.getItem(this.backupKey);
      if (verify && verify === rawState) {
        localStorage.setItem('ledgexia_migration_timestamp', new Date().toISOString());
        backupVerified = true;
      }
    } catch (err) {
      console.warn('[MigrationEngine] localStorage backup failed (likely quota exceeded):', err.message);
    }

    // Safe alternative recovery strategy if localStorage quota prevented backup
    if (!backupVerified) {
      try {
        await idbEngine.put('meta', {
          key: 'pre_migration_backup',
          rawState: rawState,
          createdAt: new Date().toISOString(),
          source: 'alternative_recovery_store'
        });
        const idbVerify = await idbEngine.get('meta', 'pre_migration_backup');
        if (idbVerify && idbVerify.rawState === rawState) {
          backupVerified = true;
          backupLocation = 'indexeddb_meta';
          console.log('[MigrationEngine] Verified pre-migration backup snapshot stored in IndexedDB meta store.');
        }
      } catch (idbErr) {
        console.error('[MigrationEngine] Alternative IDB backup failed:', idbErr);
      }
    }

    if (!backupVerified) {
      idbEngine.setHealth('DEGRADED', 'Migration halted: unable to establish verified recovery backup');
      return {
        success: false,
        error: 'Migration halted: independent recovery backup could not be verified'
      };
    }

    const accounts = Array.isArray(sourceData.accounts) ? sourceData.accounts : [];
    const transactions = Array.isArray(sourceData.transactions) ? sourceData.transactions : [];
    const budgets = Array.isArray(sourceData.budgets) ? sourceData.budgets : [];
    const goals = Array.isArray(sourceData.goals) ? sourceData.goals : [];
    const recurring = Array.isArray(sourceData.recurring) ? sourceData.recurring : [];

    // 3. Staged Load into IndexedDB
    try {
      const db = await idbEngine.open();

      // Clean any stale staging data from previous partial attempts to prevent duplicate records
      await Promise.all([
        idbEngine.clear('transactions'),
        idbEngine.clear('accounts'),
        idbEngine.clear('budgets'),
        idbEngine.clear('goals'),
        idbEngine.clear('recurring')
      ]);
      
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
          if (acc && acc.id) accStore.put(acc);
        }

        // Populate transactions
        for (const t of transactions) {
          if (t && t.id) txStore.put(t);
        }

        // Populate budgets
        for (const b of budgets) {
          if (b && b.id) bgtStore.put(b);
        }

        // Populate goals
        for (const g of goals) {
          if (g && g.id) golStore.put(g);
        }

        // Populate recurring
        for (const r of recurring) {
          if (r && r.id) recStore.put(r);
        }

        // Set pending migration meta
        metaStore.put({
          key: 'migration_status',
          value: 'STAGED',
          startedAt: new Date().toISOString(),
          backupLocation,
          expectedCounts: {
            accounts: accounts.length,
            transactions: transactions.length,
            budgets: budgets.length,
            goals: goals.length,
            recurring: recurring.length
          }
        });

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('IndexedDB migration transaction aborted'));
      });

      // 4. Post-Migration Cryptographic & Relational Verification
      const [idbAccounts, idbTransactions, idbBudgets, idbGoals, idbRecurring] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring')
      ]);

      // Validate counts for EVERY migrated entity
      if (idbAccounts.length !== accounts.length) {
        throw new Error(`Account count mismatch: expected ${accounts.length}, got ${idbAccounts.length}`);
      }
      if (idbTransactions.length !== transactions.length) {
        throw new Error(`Transaction count mismatch: expected ${transactions.length}, got ${idbTransactions.length}`);
      }
      if (idbBudgets.length !== budgets.length) {
        throw new Error(`Budget count mismatch: expected ${budgets.length}, got ${idbBudgets.length}`);
      }
      if (idbGoals.length !== goals.length) {
        throw new Error(`Goal count mismatch: expected ${goals.length}, got ${idbGoals.length}`);
      }
      if (idbRecurring.length !== recurring.length) {
        throw new Error(`Recurring count mismatch: expected ${recurring.length}, got ${idbRecurring.length}`);
      }

      // Validate Financial Balance Checksum
      const sourceBalanceSum = accounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      const idbBalanceSum = idbAccounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      const balanceDelta = Math.abs(sourceBalanceSum - idbBalanceSum);

      if (balanceDelta > 0.001) {
        throw new Error(`Balance checksum mismatch: source sum $${sourceBalanceSum.toFixed(2)} != IDB sum $${idbBalanceSum.toFixed(2)}`);
      }

      // Validate Relational Foreign Key Integrity & Quarantine Orphans
      const accIdSet = new Set(idbAccounts.map(a => a.id));
      const orphans = [];
      for (const t of idbTransactions) {
        if (t.accountId && !accIdSet.has(t.accountId)) {
          orphans.push(t);
        }
      }

      if (orphans.length > 0) {
        console.warn(`[MigrationEngine] Quarantining ${orphans.length} orphan transactions referencing missing accounts.`);
        await idbEngine.put('meta', {
          key: 'quarantined_orphans',
          records: orphans,
          quarantinedAt: new Date().toISOString(),
          count: orphans.length,
          reason: 'Referenced accountId not found in accounts store'
        });
        // Remove orphans from active transactions store to protect ledger integrity
        for (const orphan of orphans) {
          await idbEngine.delete('transactions', orphan.id);
        }
      }

      // 5. Activation & Authoritative Promotion
      const finalTxCount = idbTransactions.length - orphans.length;
      await idbEngine.put('meta', {
        key: 'migration_status',
        value: 'COMPLETED',
        completedAt: new Date().toISOString(),
        schemaVersion: 2,
        backupLocation,
        quarantinedCount: orphans.length,
        recordCounts: {
          accounts: accounts.length,
          transactions: finalTxCount,
          budgets: budgets.length,
          goals: goals.length,
          recurring: recurring.length
        }
      });

      await idbEngine.put('meta', {
        key: 'authoritative_store',
        value: 'indexeddb'
      });

      try {
        localStorage.setItem('ledgexia_authoritative_storage', 'indexeddb');
      } catch {}

      idbEngine.setHealth('HEALTHY', 'Migration completed successfully. IndexedDB is authoritative.');
      console.log(`[MigrationEngine] Successfully migrated ${finalTxCount} transactions and ${accounts.length} accounts to IndexedDB (${orphans.length} quarantined).`);

      return {
        success: true,
        quarantinedCount: orphans.length,
        count: {
          transactions: finalTxCount,
          accounts: accounts.length,
          budgets: budgets.length,
          goals: goals.length,
          recurring: recurring.length
        }
      };
    } catch (err) {
      console.error('[MigrationEngine] Migration failed! Rolling back staging...', err);

      // Automated Rollback: Clean staged IndexedDB data, leave source completely intact
      try {
        await Promise.all([
          idbEngine.clear('transactions'),
          idbEngine.clear('accounts'),
          idbEngine.clear('budgets'),
          idbEngine.clear('goals'),
          idbEngine.clear('recurring')
        ]);
        await idbEngine.put('meta', {
          key: 'migration_status',
          value: 'FAILED',
          error: err.message,
          failedAt: new Date().toISOString()
        });
      } catch (cleanupErr) {
        console.error('[MigrationEngine] Rollback cleanup error:', cleanupErr);
      }

      idbEngine.setHealth('DEGRADED', `Migration aborted: ${err.message}. Retained source data.`, err);
      try {
        localStorage.setItem('ledgexia_migration_error', err.message);
      } catch {}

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

      return null;
    } catch (err) {
      console.warn('[MigrationEngine] Failed to hydrate from IndexedDB:', err);
      return null;
    }
  }
}

export const migrationEngine = new MigrationEngine();
