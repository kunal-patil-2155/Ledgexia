/**
 * Ledgexia Unified Storage Abstraction Engine
 * Implements IndexedDB-authoritative persistence with durable asynchronous transactions,
 * deletion synchronization, discrete entity mutations, and non-financial cache management.
 */

import { idbEngine, indexedDBWrapper } from './indexeddb.js';
import { CONFIG } from '../core/config.js';

function sanitizeForIDB(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const clone = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'savePromise') continue;
    clone[key] = value;
  }
  return clone;
}

export class StorageEngine {
  constructor() {
    this.prefix = 'ledgexia_';
    this.isIDBAuthoritative = false;
    this.checkAuthoritativeStatus();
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
   * Synchronously set non-app-state keys or trigger asynchronous state persistence
   * @param {string} key 
   * @param {any} value 
   * @returns {boolean|Promise<{success: boolean, error?: string}>}
   */
  setData(key, value) {
    if (key === CONFIG.STORAGE_KEYS.APP_STATE && typeof value === 'object' && value !== null) {
      // Return awaitable persistence Promise for app state
      return this.persistState(value);
    }

    // Best-effort local storage persistence for non-financial preferences
    let localSuccess = false;
    try {
      localStorage.setItem(this.prefix + key, JSON.stringify(value));
      localSuccess = true;
    } catch (err) {
      console.warn(`[StorageEngine] localStorage write failed for "${key}":`, err.message);
    }

    if (idbEngine.isAvailable()) {
      idbEngine.put('app_cache', { key, data: value }).catch(() => {});
    }

    return localSuccess;
  }

  /**
   * Durably persist full application state payload to authoritative IndexedDB
   * Includes deletion synchronization across all five primary stores.
   * @param {Object} statePayload 
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  async persistState(statePayload) {
    if (!idbEngine.isAvailable()) {
      idbEngine.setHealth('FAILED', 'IndexedDB is unavailable');
      return { success: false, error: 'IndexedDB is unavailable' };
    }

    try {
      // 1. Authoritative persist to IndexedDB with deletion cleanup
      const idbSuccess = await this.persistStateToIndexedDB(statePayload);
      if (!idbSuccess) {
        return { success: false, error: 'IndexedDB transaction aborted or failed' };
      }

      // 2. Best-effort update of localStorage bootstrap cache
      try {
        const serialized = JSON.stringify(statePayload);
        localStorage.setItem(this.prefix + CONFIG.STORAGE_KEYS.APP_STATE, serialized);
      } catch (lsErr) {
        // localStorage quota full is non-fatal when IndexedDB is authoritative
        console.warn('[StorageEngine] localStorage cache update failed (quota exceeded). IndexedDB is authoritative:', lsErr.message);
      }

      idbEngine.setHealth('HEALTHY', 'Authoritative state synchronized to IndexedDB');
      return { success: true };
    } catch (err) {
      idbEngine.setHealth('DEGRADED', 'State persistence error', err);
      return { success: false, error: err.message };
    }
  }

  /**
   * Asynchronously synchronize structured state payload to discrete IndexedDB object stores.
   * Uses cursor-based deletion reconciliation to guarantee deleted entities are physically removed.
   * @param {Object} statePayload 
   * @returns {Promise<boolean>}
   */
  async persistStateToIndexedDB(statePayload) {
    try {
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
        const tx = db.transaction(storesToLock, 'readwrite');

        for (const config of storeConfigs) {
          if (!Array.isArray(config.items)) continue;
          const store = tx.objectStore(config.name);
          const activeIds = new Set(config.items.map(item => item && item.id).filter(Boolean));

          // Reconcile deletions: remove any record currently in store whose ID is absent in active state
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = (e) => {
            const cursor = e.target.result;
            if (cursor) {
              if (!activeIds.has(cursor.key)) {
                cursor.delete();
              }
              cursor.continue();
            }
          };

          // Save active records
          for (const item of config.items) {
            if (item && item.id) {
              store.put(sanitizeForIDB(item));
            }
          }
        }

        tx.oncomplete = () => {
          idbEngine.setHealth('HEALTHY', 'Authoritative IndexedDB state synchronized');
          resolve(true);
        };
        tx.onerror = () => {
          idbEngine.setHealth('DEGRADED', 'IndexedDB write transaction failed', tx.error);
          reject(tx.error);
        };
        tx.onabort = () => {
          idbEngine.setHealth('DEGRADED', 'IndexedDB transaction aborted');
          reject(new Error('Transaction aborted'));
        };
      });
    } catch (err) {
      console.warn('[StorageEngine] persistStateToIndexedDB exception:', err);
      return false;
    }
  }

  /**
   * Execute a discrete, atomic financial mutation directly on IndexedDB.
   * Avoids rewriting unaffected stores for single-record additions, edits, or removals.
   * @param {string} primaryStore Name of primary store ('transactions', 'accounts', etc.)
   * @param {Object|null} record New or updated record (or null for pure deletions)
   * @param {Array<{store: string, record: Object}>} relatedRecords Related records to update
   * @param {Array<{store: string, id: string}>} deletedRecords Entities to explicitly delete
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  async persistEntityMutation(primaryStore, record = null, relatedRecords = [], deletedRecords = []) {
    if (!idbEngine.isAvailable()) {
      return { success: false, error: 'IndexedDB is not available' };
    }

    const storesToLock = Array.from(new Set([
      primaryStore,
      ...relatedRecords.map(r => r.store),
      ...deletedRecords.map(d => d.store)
    ]));

    try {
      const db = await idbEngine.open();

      return new Promise((resolve) => {
        const tx = db.transaction(storesToLock, 'readwrite');

        // 1. Process explicit deletions
        for (const del of deletedRecords) {
          const s = tx.objectStore(del.store);
          s.delete(del.id);
        }

        // 2. Put primary record if present
        if (record) {
          const pStore = tx.objectStore(primaryStore);
          pStore.put(sanitizeForIDB(record));
        }

        // 3. Put related records if present
        for (const rel of relatedRecords) {
          const rStore = tx.objectStore(rel.store);
          rStore.put(sanitizeForIDB(rel.record));
        }

        tx.oncomplete = () => {
          console.log(`[StorageEngine] persistEntityMutation committed on ${primaryStore}:`, record && record.id);
          idbEngine.setHealth('HEALTHY', `Atomic mutation committed on ${primaryStore}`);
          resolve({ success: true });
        };

        tx.onerror = () => {
          const err = tx.error || new Error('Transaction error');
          console.warn(`[StorageEngine] persistEntityMutation error on ${primaryStore}:`, err);
          idbEngine.setHealth('DEGRADED', `Mutation commit failed on ${primaryStore}`, err);
          resolve({ success: false, error: err.message });
        };

        tx.onabort = () => {
          console.warn(`[StorageEngine] persistEntityMutation aborted on ${primaryStore}`);
          idbEngine.setHealth('DEGRADED', `Mutation transaction aborted on ${primaryStore}`);
          resolve({ success: false, error: 'Transaction aborted' });
        };
      });
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Delete a single entity record directly from an object store
   * @param {string} storeName 
   * @param {string} id 
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  async deleteEntity(storeName, id) {
    if (!idbEngine.isAvailable()) {
      return { success: false, error: 'IndexedDB is not available' };
    }
    try {
      const success = await idbEngine.delete(storeName, id);
      return { success };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Save a single entity record directly to an object store
   * @param {string} storeName 
   * @param {Object} record 
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  async putEntity(storeName, record) {
    if (!idbEngine.isAvailable()) {
      return { success: false, error: 'IndexedDB is not available' };
    }
    try {
      const success = await idbEngine.put(storeName, sanitizeForIDB(record));
      return { success };
    } catch (err) {
      return { success: false, error: err.message };
    }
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
   * Export all app state into JSON string dump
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
