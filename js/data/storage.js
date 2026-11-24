/**
 * Ledgexia Unified Storage Abstraction Engine
 * Implements IndexedDB-authoritative persistence with localStorage fallback & non-financial metadata caching.
 */

import { idbEngine, indexedDBWrapper } from './indexeddb.js';
import { CONFIG } from '../core/config.js';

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
   * Persist data to storage layers.
   * If saving app state, atomically persists individual entities into IndexedDB object stores.
   * @param {string} key 
   * @param {any} value 
   * @returns {boolean}
   */
  setData(key, value) {
    let localSuccess = false;
    let localError = null;

    // 1. Synchronously persist to localStorage
    try {
      const serialized = JSON.stringify(value);
      localStorage.setItem(this.prefix + key, serialized);
      localSuccess = true;
    } catch (err) {
      localError = err;
      console.warn(`[StorageEngine] localStorage write failed for "${key}":`, err.message);
    }

    // 2. Authoritative or Shadow Persist to IndexedDB
    if (idbEngine.isAvailable()) {
      if (key === CONFIG.STORAGE_KEYS.APP_STATE && typeof value === 'object' && value !== null) {
        // Persist structured entities into discrete IndexedDB object stores
        this.persistStateToIndexedDB(value).catch(err => {
          console.warn('[StorageEngine] IndexedDB state persistence error:', err);
        });
      } else {
        idbEngine.put('app_cache', { key, data: value }).catch(() => {});
      }
    }

    // If both failed, report failure
    if (!localSuccess && !this.isIDBAuthoritative) {
      idbEngine.setHealth('FAILED', 'Persistence failed to all storage layers', localError);
      return false;
    }

    return true;
  }

  /**
   * Asynchronously persist structured state payload to discrete IndexedDB object stores
   * @param {Object} statePayload 
   */
  async persistStateToIndexedDB(statePayload) {
    try {
      const db = await idbEngine.open();
      const stores = ['transactions', 'accounts', 'budgets', 'goals', 'recurring'];
      
      return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        
        if (Array.isArray(statePayload.accounts)) {
          const accStore = tx.objectStore('accounts');
          for (const a of statePayload.accounts) accStore.put(a);
        }

        if (Array.isArray(statePayload.transactions)) {
          const txStore = tx.objectStore('transactions');
          for (const t of statePayload.transactions) txStore.put(t);
        }

        if (Array.isArray(statePayload.budgets)) {
          const bgtStore = tx.objectStore('budgets');
          for (const b of statePayload.budgets) bgtStore.put(b);
        }

        if (Array.isArray(statePayload.goals)) {
          const golStore = tx.objectStore('goals');
          for (const g of statePayload.goals) golStore.put(g);
        }

        if (Array.isArray(statePayload.recurring)) {
          const recStore = tx.objectStore('recurring');
          for (const r of statePayload.recurring) recStore.put(r);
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
   * Atomically persist a single financial mutation into IndexedDB
   * @param {string} entityStore 'transactions' | 'accounts' | etc.
   * @param {Object} record 
   * @param {Array<{store: string, record: Object}>} relatedRecords 
   * @returns {Promise<{ success: boolean, error?: string }>}
   */
  async persistFinancialMutation(entityStore, record, relatedRecords = []) {
    if (!idbEngine.isAvailable()) {
      return { success: true, fallback: 'localstorage' };
    }

    try {
      const storesToLock = Array.from(new Set([entityStore, ...relatedRecords.map(r => r.store)]));
      const db = await idbEngine.open();

      return new Promise((resolve) => {
        const tx = db.transaction(storesToLock, 'readwrite');
        const primaryStore = tx.objectStore(entityStore);
        primaryStore.put(record);

        for (const rel of relatedRecords) {
          const relStore = tx.objectStore(rel.store);
          relStore.put(rel.record);
        }

        tx.oncomplete = () => {
          idbEngine.setHealth('HEALTHY', 'Financial mutation committed to IndexedDB');
          resolve({ success: true });
        };

        tx.onerror = () => {
          const err = tx.error || new Error('Transaction error');
          idbEngine.setHealth('DEGRADED', `Mutation commit failed on ${entityStore}`, err);
          resolve({ success: false, error: err.message });
        };

        tx.onabort = () => {
          idbEngine.setHealth('DEGRADED', `Mutation transaction aborted on ${entityStore}`);
          resolve({ success: false, error: 'Transaction aborted' });
        };
      });
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Remove single entry from storage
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
