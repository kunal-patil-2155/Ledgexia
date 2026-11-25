/**
 * Ledgexia Unified Storage Abstraction Engine
 * Implements IndexedDB-authoritative persistence with serialized ACID transactions,
 * deletion synchronization, discrete entity mutations, authoritative export, and non-fatal cache sync.
 */

import { idbEngine, indexedDBWrapper } from './indexeddb.js';
import { CONFIG } from '../core/config.js';

function sanitizeForIDB(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return (typeof value === 'function' || typeof value === 'symbol') ? undefined : value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (seen.has(value)) return undefined;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map(item => sanitizeForIDB(item, seen)).filter(v => v !== undefined);
  }

  const clone = {};
  for (const [key, prop] of Object.entries(value)) {
    if (key === 'savePromise' || typeof prop === 'function' || typeof prop === 'symbol') {
      continue;
    }
    const sanitizedProp = sanitizeForIDB(prop, seen);
    if (sanitizedProp !== undefined) {
      clone[key] = sanitizedProp;
    }
  }
  return clone;
}

export class StorageEngine {
  constructor() {
    this.prefix = 'ledgexia_';
    this.isIDBAuthoritative = false;
    this._writeQueue = Promise.resolve();
    this.checkAuthoritativeStatus();
  }

  /**
   * Serialize write operations within this tab so discrete and full-state writes
   * cannot interleave or overwrite each other out of order.
   */
  _enqueueWrite(taskFn) {
    const run = this._writeQueue.then(() => taskFn(), () => taskFn());
    this._writeQueue = run.catch(() => {});
    return run;
  }

  /**
   * Check whether IndexedDB is designated as the authoritative storage layer
   */
  checkAuthoritativeStatus() {
    try {
      if (typeof localStorage !== 'undefined') {
        const mode = localStorage.getItem('ledgexia_authoritative_storage');
        this.isIDBAuthoritative = (mode === 'indexeddb');
      }
    } catch {
      this.isIDBAuthoritative = false;
    }
  }

  /**
   * Current persistence health status
   */
  getPersistenceHealth() {
    return idbEngine.getHealth();
  }

  /**
   * Synchronous retrieval from local cache store
   * @param {string} key
   * @returns {any}
   */
  getData(key) {
    try {
      const raw = localStorage.getItem(this.prefix + key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      console.error(`[StorageEngine] Failed to read key "${key}":`, err);
      return null;
    }
  }

  /**
   * Best-effort synchronization of non-authoritative localStorage cache.
   * QuotaExceededError is non-fatal when IndexedDB is authoritative.
   */
  syncLocalCache(statePayload) {
    try {
      if (typeof localStorage === 'undefined') return false;
      const sanitized = sanitizeForIDB({
        user: statePayload.user,
        accounts: statePayload.accounts,
        transactions: statePayload.transactions,
        budgets: statePayload.budgets,
        goals: statePayload.goals,
        recurring: statePayload.recurring,
        notifications: statePayload.notifications,
        settings: statePayload.settings
      });
      const serialized = JSON.stringify(sanitized);
      localStorage.setItem(this.prefix + CONFIG.STORAGE_KEYS.APP_STATE, serialized);
      return true;
    } catch (lsErr) {
      console.warn('[StorageEngine] localStorage cache update failed (quota exceeded). IndexedDB is authoritative:', lsErr.message);
      return false;
    }
  }

  /**
   * Synchronously set non-app-state keys or trigger asynchronous state persistence
   * @param {string} key
   * @param {any} value
   * @returns {boolean|Promise<{success: boolean, error?: string}>}
   */
  setData(key, value) {
    if (key === CONFIG.STORAGE_KEYS.APP_STATE && typeof value === 'object' && value !== null) {
      return this.persistState(value);
    }

    let localSuccess = false;
    try {
      localStorage.setItem(this.prefix + key, JSON.stringify(value));
      localSuccess = true;
    } catch (err) {
      console.warn(`[StorageEngine] localStorage write failed for "${key}":`, err.message);
    }

    if (idbEngine.isAvailable()) {
      idbEngine.put('app_cache', { key, data: sanitizeForIDB(value) }).catch((err) => {
        console.warn(`[StorageEngine] app_cache mirror failed for "${key}":`, err?.message || err);
      });
    }

    return localSuccess;
  }

  /**
   * Durably persist full application state payload to authoritative IndexedDB
   * Includes cursor-based deletion synchronization across all five primary stores.
   * @param {Object} statePayload
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  persistState(statePayload) {
    return this._enqueueWrite(async () => {
      if (!idbEngine.isAvailable()) {
        const err = new Error('IndexedDB is unavailable');
        idbEngine.setHealth('FAILED', err.message, err);
        return { success: false, error: err.message };
      }

      try {
        await this.persistStateToIndexedDB(statePayload);
        this.syncLocalCache(statePayload);
        idbEngine.setHealth('HEALTHY', 'Authoritative state synchronized to IndexedDB');
        return { success: true };
      } catch (err) {
        idbEngine.setHealth('DEGRADED', 'State persistence error', err);
        return { success: false, error: err.message };
      }
    });
  }

  /**
   * Asynchronously synchronize structured state payload to discrete IndexedDB object stores.
   * Uses cursor-based deletion reconciliation to guarantee deleted entities are physically removed.
   * Rejects on any database or transaction error.
   * @param {Object} statePayload
   * @returns {Promise<boolean>}
   */
  async persistStateToIndexedDB(statePayload) {
    const db = await idbEngine.open();
    const storeConfigs = [
      { name: 'accounts', items: statePayload.accounts },
      { name: 'transactions', items: statePayload.transactions },
      { name: 'budgets', items: statePayload.budgets },
      { name: 'goals', items: statePayload.goals },
      { name: 'recurring', items: statePayload.recurring }
    ];

    const storesToLock = storeConfigs
      .filter(c => Array.isArray(c.items))
      .map(c => c.name);

    if (storesToLock.length === 0) return true;

    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error('IndexedDB state write failed');
        idbEngine.setHealth('DEGRADED', 'IndexedDB write transaction failed', resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction(storesToLock, 'readwrite');

        for (const config of storeConfigs) {
          if (!Array.isArray(config.items)) continue;
          const store = tx.objectStore(config.name);
          const activeIds = new Set(config.items.map(item => item && item.id).filter(Boolean));

          const cursorReq = store.openCursor();
          cursorReq.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
              if (!activeIds.has(cursor.key)) {
                const delReq = cursor.delete();
                delReq.onerror = () => fail(delReq.error || tx.error);
              }
              cursor.continue();
            }
          };
          cursorReq.onerror = () => fail(cursorReq.error || tx.error);

          for (const item of config.items) {
            if (item && item.id) {
              const putReq = store.put(sanitizeForIDB(item));
              putReq.onerror = () => fail(putReq.error || tx.error);
            }
          }
        }

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          idbEngine.setHealth('HEALTHY', 'Authoritative IndexedDB state synchronized');
          resolve(true);
        };
        tx.onerror = () => fail(tx.error);
        tx.onabort = () => fail(tx.error || new Error('Transaction aborted'));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
  }

  /**
   * Execute a discrete, atomic financial mutation directly on IndexedDB.
   * Supports putting a single record or an array of records in primaryStore, updating relatedRecords,
   * and deleting deletedRecords in one ACID transaction.
   * @param {string} primaryStore Name of primary store ('transactions', 'accounts', etc.)
   * @param {Object|Array<Object>|null} record New or updated record(s) (or null for pure deletions)
   * @param {Array<{store: string, record: Object}>} relatedRecords Related records to update
   * @param {Array<{store: string, id: string}>} deletedRecords Entities to explicitly delete
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  persistEntityMutation(primaryStore, record = null, relatedRecords = [], deletedRecords = []) {
    return this._enqueueWrite(async () => {
      if (!idbEngine.isAvailable()) {
        const err = new Error('IndexedDB is not available');
        idbEngine.setHealth('FAILED', err.message, err);
        return { success: false, error: err.message };
      }

      const storesToLock = Array.from(new Set([
        primaryStore,
        ...relatedRecords.map(r => r.store),
        ...deletedRecords.map(d => d.store)
      ]));

      try {
        const db = await idbEngine.open();

        return await new Promise((resolve) => {
          let tx;
          let settled = false;
          const fail = (err) => {
            if (settled) return;
            settled = true;
            const resolvedErr = err || new Error(`Mutation commit failed on ${primaryStore}`);
            console.warn(`[StorageEngine] persistEntityMutation error on ${primaryStore}:`, resolvedErr);
            idbEngine.setHealth('DEGRADED', `Mutation commit failed on ${primaryStore}`, resolvedErr);
            resolve({ success: false, error: resolvedErr.message });
          };

          try {
            tx = db.transaction(storesToLock, 'readwrite');

            for (const del of deletedRecords) {
              const s = tx.objectStore(del.store);
              const req = s.delete(del.id);
              req.onerror = () => fail(req.error || tx.error);
            }

            if (Array.isArray(record)) {
              const pStore = tx.objectStore(primaryStore);
              for (const rec of record) {
                const req = pStore.put(sanitizeForIDB(rec));
                req.onerror = () => fail(req.error || tx.error);
              }
            } else if (record) {
              const pStore = tx.objectStore(primaryStore);
              const req = pStore.put(sanitizeForIDB(record));
              req.onerror = () => fail(req.error || tx.error);
            }

            for (const rel of relatedRecords) {
              const rStore = tx.objectStore(rel.store);
              const req = rStore.put(sanitizeForIDB(rel.record));
              req.onerror = () => fail(req.error || tx.error);
            }

            tx.oncomplete = () => {
              if (settled) return;
              settled = true;
              const idLabel = Array.isArray(record)
                ? `batch(${record.length})`
                : (record && record.id) || (deletedRecords[0] && `${deletedRecords[0].id} (deleted)`) || '';
              console.log(`[StorageEngine] persistEntityMutation committed on ${primaryStore}: ${idLabel}`);
              idbEngine.setHealth('HEALTHY', `Atomic mutation committed on ${primaryStore}`);
              resolve({ success: true });
            };

            tx.onerror = () => fail(tx.error);
            tx.onabort = () => fail(tx.error || new Error('Transaction aborted'));
          } catch (syncErr) {
            if (tx) {
              try { tx.abort(); } catch {}
            }
            fail(syncErr);
          }
        });
      } catch (err) {
        idbEngine.setHealth('DEGRADED', `Mutation failed on ${primaryStore}`, err);
        return { success: false, error: err.message };
      }
    });
  }

  /**
   * Delete a single entity record directly from an object store
   * @param {string} storeName
   * @param {string} id
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  deleteEntity(storeName, id) {
    return this._enqueueWrite(async () => {
      if (!idbEngine.isAvailable()) {
        const err = new Error('IndexedDB is not available');
        idbEngine.setHealth('FAILED', err.message, err);
        return { success: false, error: err.message };
      }
      try {
        await idbEngine.delete(storeName, id);
        return { success: true };
      } catch (err) {
        return { success: false, error: err.message };
      }
    });
  }

  /**
   * Save a single entity record directly to an object store
   * @param {string} storeName
   * @param {Object} record
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  putEntity(storeName, record) {
    return this._enqueueWrite(async () => {
      if (!idbEngine.isAvailable()) {
        const err = new Error('IndexedDB is not available');
        idbEngine.setHealth('FAILED', err.message, err);
        return { success: false, error: err.message };
      }
      try {
        await idbEngine.put(storeName, sanitizeForIDB(record));
        return { success: true };
      } catch (err) {
        return { success: false, error: err.message };
      }
    });
  }

  /**
   * Read and verify a complete, authoritative snapshot directly from IndexedDB.
   * @param {Object} metadata Optional non-IDB metadata (user, settings)
   * @returns {Promise<Object>}
   */
  async exportAuthoritativeData(metadata = {}) {
    if (!idbEngine.isAvailable()) {
      throw new Error('Cannot export authoritative backup: IndexedDB is unavailable');
    }

    const [accounts, transactions, budgets, goals, recurring, meta] = await Promise.all([
      idbEngine.getAll('accounts'),
      idbEngine.getAll('transactions'),
      idbEngine.getAll('budgets'),
      idbEngine.getAll('goals'),
      idbEngine.getAll('recurring'),
      idbEngine.getAll('meta')
    ]);

    const collections = { accounts, transactions, budgets, goals, recurring };
    for (const [name, list] of Object.entries(collections)) {
      if (!Array.isArray(list)) {
        throw new Error(`Incomplete IndexedDB snapshot: "${name}" store is not an array`);
      }
      for (const item of list) {
        if (!item || typeof item !== 'object' || !item.id) {
          throw new Error(`Corrupted record detected in "${name}" store during export`);
        }
      }
    }

    const metaMap = {};
    for (const entry of (meta || [])) {
      if (entry && entry.key) {
        metaMap[entry.key] = entry;
      }
    }

    const settings = metadata.settings || this.getData(CONFIG.STORAGE_KEYS.PREFERENCES) || CONFIG.DEFAULT_SETTINGS;

    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      authoritativeSource: 'indexeddb',
      counts: {
        accounts: accounts.length,
        transactions: transactions.length,
        budgets: budgets.length,
        goals: goals.length,
        recurring: recurring.length
      },
      accounts,
      transactions,
      budgets,
      goals,
      recurring,
      settings,
      user: metadata.user || null,
      meta: {
        migrationStatus: metaMap.migration_status || null,
        authoritativeStore: metaMap.authoritative_store || null,
        quarantinedOrphansCount: metaMap.quarantined_orphans?.count || 0
      }
    };
  }

  /**
   * Remove single entry from localStorage
   * @param {string} key
   */
  removeData(key) {
    try {
      localStorage.removeItem(this.prefix + key);
      return true;
    } catch (err) {
      console.error(`[StorageEngine] Failed to remove key "${key}":`, err);
      return false;
    }
  }

  /**
   * Clear all app storage entries
   */
  clearData() {
    try {
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith(this.prefix)) {
          localStorage.removeItem(key);
        }
      });
      return true;
    } catch (err) {
      console.error(`[StorageEngine] Clear data failed:`, err);
      return false;
    }
  }

  /**
   * Synchronous localStorage cache dump (legacy fallback for non-IDB environments)
   * @returns {string}
   */
  exportData() {
    const dump = {};
    Object.keys(localStorage).forEach(key => {
      if (key.startsWith(this.prefix)) {
        const cleanKey = key.replace(this.prefix, '');
        dump[cleanKey] = this.getData(cleanKey);
      }
    });
    return JSON.stringify(dump, null, 2);
  }

  /**
   * Import app state payload dump
   * @param {string|Object} payload
   */
  importData(payload) {
    try {
      const dataObj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      Object.entries(dataObj).forEach(([key, val]) => {
        this.setData(key, val);
      });
      return true;
    } catch (err) {
      console.error(`[StorageEngine] Import failed:`, err);
      return false;
    }
  }
}

export const storage = new StorageEngine();
