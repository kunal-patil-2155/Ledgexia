/**
 * Ledgexia Zero-Loss IndexedDB Migration Engine
 * Safely migrates existing localStorage financial data into IndexedDB v2 object stores
 * with pre-migration snapshotting, input/relational verification, checksum validation,
 * orphan quarantine, atomic promotion, and rollback.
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
   * Determine if migration from localStorage to IndexedDB is required.
   * Never marks an already-initialized IndexedDB database for overwrite by stale localStorage.
   * @returns {Promise<boolean>}
   */
  async isMigrationNeeded() {
    try {
      if (!idbEngine.isAvailable()) return false;

      const [migrationMeta, authMeta] = await Promise.all([
        idbEngine.get('meta', 'migration_status'),
        idbEngine.get('meta', 'authoritative_store')
      ]);

      if (migrationMeta && migrationMeta.value === 'COMPLETED') {
        return false;
      }

      // Check whether IndexedDB already holds authoritative records
      const [existingAccounts, existingTransactions] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions')
      ]);

      const hasExistingIDB = existingAccounts.length > 0 || existingTransactions.length > 0;
      const lsAuthFlag = typeof localStorage !== 'undefined' &&
        localStorage.getItem('ledgexia_authoritative_storage') === 'indexeddb';

      if (hasExistingIDB && ((authMeta && authMeta.value === 'indexeddb') || lsAuthFlag)) {
        return false;
      }

      // Check if legacy localStorage contains data
      const raw = typeof localStorage !== 'undefined'
        ? (localStorage.getItem(this.primaryStateKey) || localStorage.getItem(CONFIG.STORAGE_KEYS.APP_STATE))
        : null;
      if (!raw) return false;

      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return false;
        const hasData = (Array.isArray(parsed.transactions) && parsed.transactions.length > 0) ||
                        (Array.isArray(parsed.accounts) && parsed.accounts.length > 0);
        return Boolean(hasData);
      } catch {
        // Corrupted legacy payload: let performMigration() detect & report cleanly without mutating IDB
        return !hasExistingIDB;
      }
    } catch (err) {
      console.warn('[MigrationEngine] isMigrationNeeded check error:', err);
      return false;
    }
  }

  /**
   * Mark a freshly seeded IndexedDB workspace as initialized so ordinary reloads
   * do not re-trigger migration from cached localStorage.
   * @param {string} source
   * @returns {Promise<boolean>}
   */
  async markInitialized(source = 'fresh_install') {
    if (!idbEngine.isAvailable()) {
      throw new Error('Cannot mark workspace initialized: IndexedDB unavailable');
    }

    await idbEngine.executeAtomicMutation(['meta'], (stores, tx) => {
      const metaStore = stores.meta;
      const r1 = metaStore.put({
        key: 'migration_status',
        value: 'COMPLETED',
        source,
        completedAt: new Date().toISOString(),
        schemaVersion: 2
      });
      const r2 = metaStore.put({
        key: 'authoritative_store',
        value: 'indexeddb',
        initializedAt: new Date().toISOString()
      });
      r1.onerror = () => { try { tx.abort(); } catch {} };
      r2.onerror = () => { try { tx.abort(); } catch {} };
    });

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ledgexia_authoritative_storage', 'indexeddb');
      }
    } catch {}

    return true;
  }

  /**
   * Execute the 5-stage zero-loss migration protocol.
   * @returns {Promise<{ success: boolean, count?: Object, error?: string, quarantinedCount?: number, rolledBack?: boolean }>}
   */
  async performMigration() {
    idbEngine.setHealth('MIGRATING', 'Starting zero-loss migration to IndexedDB');
    console.log('[MigrationEngine] Starting zero-loss migration from localStorage to IndexedDB v2...');

    if (!idbEngine.isAvailable()) {
      const err = new Error('IndexedDB is unavailable');
      idbEngine.setHealth('FAILED', err.message, err);
      return { success: false, error: err.message };
    }

    // 1. Source State Extraction & Validation
    const rawState = typeof localStorage !== 'undefined'
      ? (localStorage.getItem(this.primaryStateKey) || localStorage.getItem(CONFIG.STORAGE_KEYS.APP_STATE))
      : null;

    if (!rawState) {
      try {
        await this.markInitialized('fresh');
        idbEngine.setHealth('HEALTHY', 'Fresh workspace: No legacy data to migrate');
        return { success: true, count: { transactions: 0, accounts: 0, budgets: 0, goals: 0, recurring: 0 } };
      } catch (err) {
        idbEngine.setHealth('DEGRADED', 'Failed to mark fresh workspace initialized', err);
        return { success: false, error: err.message };
      }
    }

    let sourceData;
    try {
      sourceData = JSON.parse(rawState);
    } catch (err) {
      idbEngine.setHealth('DEGRADED', 'Source localStorage data corrupted', err);
      return { success: false, error: `Corrupted source JSON: ${err.message}` };
    }

    if (!sourceData || typeof sourceData !== 'object' || Array.isArray(sourceData)) {
      const err = new Error('Corrupted source payload: root state must be a JSON object');
      idbEngine.setHealth('DEGRADED', err.message, err);
      return { success: false, error: err.message };
    }

    const collectionNames = ['accounts', 'transactions', 'budgets', 'goals', 'recurring'];
    for (const name of collectionNames) {
      if (sourceData[name] !== undefined && !Array.isArray(sourceData[name])) {
        const err = new Error(`Corrupted source payload: "${name}" must be an array`);
        idbEngine.setHealth('DEGRADED', err.message, err);
        return { success: false, error: err.message };
      }
      if (Array.isArray(sourceData[name])) {
        for (const item of sourceData[name]) {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
            const err = new Error(`Corrupted record in "${name}": missing valid string id`);
            idbEngine.setHealth('DEGRADED', err.message, err);
            return { success: false, error: err.message };
          }
        }
      }
    }

    // 2. Pre-Migration Verified Snapshot Preservation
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

    if (!backupVerified) {
      try {
        await idbEngine.put('meta', {
          key: 'pre_migration_backup',
          rawState,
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

    // 3. Staged Atomic Load into IndexedDB (clear + put inside one transaction)
    try {
      await idbEngine.executeAtomicMutation(
        ['transactions', 'accounts', 'budgets', 'goals', 'recurring', 'meta'],
        (stores, tx) => {
          const failReq = (req) => {
            req.onerror = () => { try { tx.abort(); } catch {} };
          };

          failReq(stores.transactions.clear());
          failReq(stores.accounts.clear());
          failReq(stores.budgets.clear());
          failReq(stores.goals.clear());
          failReq(stores.recurring.clear());

          for (const acc of accounts) failReq(stores.accounts.put(acc));
          for (const t of transactions) failReq(stores.transactions.put(t));
          for (const b of budgets) failReq(stores.budgets.put(b));
          for (const g of goals) failReq(stores.goals.put(g));
          for (const r of recurring) failReq(stores.recurring.put(r));

          failReq(stores.meta.put({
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
          }));
        }
      );

      // 4. Post-Migration Multi-Store Count & Checksum Verification
      const [idbAccounts, idbTransactions, idbBudgets, idbGoals, idbRecurring] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring')
      ]);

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

      const sourceBalanceSum = accounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      const idbBalanceSum = idbAccounts.reduce((sum, a) => sum + (parseFloat(a.balance) || 0), 0);
      if (Math.abs(sourceBalanceSum - idbBalanceSum) > 0.001) {
        throw new Error(`Balance checksum mismatch: source sum $${sourceBalanceSum.toFixed(2)} != IDB sum $${idbBalanceSum.toFixed(2)}`);
      }

      // Scan relational FK integrity (both source accountId and transfer destinationAccountId)
      const accIdSet = new Set(idbAccounts.map(a => a.id));
      const orphans = [];
      for (const t of idbTransactions) {
        const badSource = Boolean(t.accountId && !accIdSet.has(t.accountId));
        const badDest = Boolean(t.destinationAccountId && !accIdSet.has(t.destinationAccountId));
        if (badSource || badDest) {
          orphans.push(t);
        }
      }

      // 5. Atomic Orphan Quarantine & Activation Promotion
      // Execute orphan deletion, quarantine logging, and COMPLETED status in one atomic transaction
      const finalTxCount = idbTransactions.length - orphans.length;
      if (orphans.length > 0) {
        console.warn(`[MigrationEngine] Quarantining ${orphans.length} orphan transactions referencing missing accounts.`);
      }

      await idbEngine.executeAtomicMutation(['transactions', 'meta'], (stores, tx) => {
        const failReq = (req) => {
          req.onerror = () => { try { tx.abort(); } catch {} };
        };

        if (orphans.length > 0) {
          failReq(stores.meta.put({
            key: 'quarantined_orphans',
            records: orphans,
            quarantinedAt: new Date().toISOString(),
            count: orphans.length,
            reason: 'Referenced accountId or destinationAccountId not found in accounts store'
          }));
          for (const orphan of orphans) {
            failReq(stores.transactions.delete(orphan.id));
          }
        }

        failReq(stores.meta.put({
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
        }));

        failReq(stores.meta.put({
          key: 'authoritative_store',
          value: 'indexeddb'
        }));
      });

      // Verify post-quarantine count when orphans were removed
      if (orphans.length > 0) {
        const postQuarantineTxs = await idbEngine.getAll('transactions');
        if (postQuarantineTxs.length !== finalTxCount) {
          throw new Error(`Post-quarantine transaction count mismatch: expected ${finalTxCount}, got ${postQuarantineTxs.length}`);
        }
      }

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

      // Automated Rollback: Clean staged IndexedDB data, leave source & backup intact
      try {
        await idbEngine.executeAtomicMutation(
          ['transactions', 'accounts', 'budgets', 'goals', 'recurring', 'meta'],
          (stores) => {
            stores.transactions.clear();
            stores.accounts.clear();
            stores.budgets.clear();
            stores.goals.clear();
            stores.recurring.clear();
            stores.meta.put({
              key: 'migration_status',
              value: 'FAILED',
              error: err.message,
              failedAt: new Date().toISOString()
            });
          }
        );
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
   * @returns {Promise<Object|null>} Complete state payload
   */
  async hydrateState() {
    try {
      if (!idbEngine.isAvailable()) {
        return null;
      }

      const [accounts, transactions, budgets, goals, recurring] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring')
      ]);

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
