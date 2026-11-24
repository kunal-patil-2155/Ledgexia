/**
 * Ledgexia Enterprise IndexedDB Authoritative Database Engine
 * Implements structured object stores, ACID transactional writes,
 * schema versioning (v2), consistent state hydration, and persistence health telemetry.
 */

import { CONFIG } from '../core/config.js';

export class IndexedDBEngine {
  constructor() {
    this.dbName = CONFIG.INDEXED_DB.NAME;
    this.version = CONFIG.INDEXED_DB.VERSION || 2;
    this.db = null;
    this.healthStatus = 'HEALTHY'; // 'HEALTHY' | 'MIGRATING' | 'DEGRADED' | 'FAILED'
    this.healthDetails = 'IndexedDB engine ready';
    this.lastError = null;
  }

  /**
   * Determine if IndexedDB is available in the current runtime environment
   * @returns {boolean}
   */
  isAvailable() {
    if (typeof window === 'undefined' && typeof indexedDB === 'undefined') {
      return false;
    }
    return true;
  }

  /**
   * Get current persistence health telemetry
   */
  getHealth() {
    return {
      status: this.healthStatus,
      details: this.healthDetails,
      dbName: this.dbName,
      version: this.version,
      lastError: this.lastError ? this.lastError.message : null
    };
  }

  /**
   * Set persistence health status
   */
  setHealth(status, details = '', error = null) {
    this.healthStatus = status;
    this.healthDetails = details;
    this.lastError = error;
  }

  /**
   * Open database connection with version 2 schema migration
   * @returns {Promise<IDBDatabase>}
   */
  async open() {
    if (this.db) return this.db;

    if (!this.isAvailable()) {
      this.setHealth('DEGRADED', 'IndexedDB not available in current environment');
      throw new Error('IndexedDB unavailable');
    }

    return new Promise((resolve, reject) => {
      try {
        const request = indexedDB.open(this.dbName, this.version);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          const oldVersion = event.oldVersion;
          console.log(`[IndexedDBEngine] Upgrading database from v${oldVersion} to v${this.version}...`);

          // 1. Transactions Store
          if (!db.objectStoreNames.contains('transactions')) {
            const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
            txStore.createIndex('by_date', 'date', { unique: false });
            txStore.createIndex('by_account', 'accountId', { unique: false });
            txStore.createIndex('by_category', 'category', { unique: false });
          }

          // 2. Accounts Store
          if (!db.objectStoreNames.contains('accounts')) {
            const accStore = db.createObjectStore('accounts', { keyPath: 'id' });
            accStore.createIndex('by_type', 'type', { unique: false });
          }

          // 3. Budgets Store
          if (!db.objectStoreNames.contains('budgets')) {
            const bgtStore = db.createObjectStore('budgets', { keyPath: 'id' });
            bgtStore.createIndex('by_period', 'period', { unique: false });
          }

          // 4. Goals Store
          if (!db.objectStoreNames.contains('goals')) {
            db.createObjectStore('goals', { keyPath: 'id' });
          }

          // 5. Recurring Store
          if (!db.objectStoreNames.contains('recurring')) {
            const recStore = db.createObjectStore('recurring', { keyPath: 'id' });
            recStore.createIndex('by_status', 'status', { unique: false });
          }

          // 6. Audit Events Store
          if (!db.objectStoreNames.contains('audit_events')) {
            const auditStore = db.createObjectStore('audit_events', { keyPath: 'eventId' });
            auditStore.createIndex('by_timestamp', 'timestamp', { unique: false });
          }

          // 7. Metadata Store
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }

          // 8. Legacy Cache Store (for backward compatibility)
          if (!db.objectStoreNames.contains('app_cache')) {
            db.createObjectStore('app_cache', { keyPath: 'key' });
          }
        };

        request.onsuccess = (event) => {
          this.db = event.target.result;
          this.setHealth('HEALTHY', 'IndexedDB connection active');
          
          this.db.onversionchange = () => {
            this.db.close();
            this.db = null;
            this.setHealth('DEGRADED', 'Database closed due to external version change');
          };

          this.db.onerror = (e) => {
            console.error('[IndexedDBEngine] Database runtime error:', e.target.error);
            this.setHealth('DEGRADED', 'Runtime database error', e.target.error);
          };

          resolve(this.db);
        };

        request.onerror = (event) => {
          const err = event.target.error || new Error('Unknown connection error');
          console.warn('[IndexedDBEngine] Connection error:', err);
          this.setHealth('DEGRADED', 'Connection failed', err);
          reject(err);
        };

        request.onblocked = (event) => {
          console.warn('[IndexedDBEngine] Connection blocked by another tab');
          this.setHealth('DEGRADED', 'Database connection blocked');
        };
      } catch (err) {
        this.setHealth('DEGRADED', 'Exception during open', err);
        reject(err);
      }
    });
  }

  /**
   * Close open database connection
   */
  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  /**
   * Get all records from an object store
   * @param {string} storeName 
   * @returns {Promise<Array>}
   */
  async getAll(storeName) {
    try {
      const db = await this.open();
      if (!db.objectStoreNames.contains(storeName)) {
        return [];
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    } catch (err) {
      console.error(`[IndexedDBEngine] getAll failed on store "${storeName}":`, err);
      return [];
    }
  }

  /**
   * Get single record by key
   * @param {string} storeName 
   * @param {any} key 
   */
  async get(storeName, key) {
    try {
      const db = await this.open();
      if (!db.objectStoreNames.contains(storeName)) {
        return null;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    } catch (err) {
      console.error(`[IndexedDBEngine] get failed on store "${storeName}":`, err);
      return null;
    }
  }

  /**
   * Put single record into store
   * @param {string} storeName 
   * @param {Object} record 
   * @returns {Promise<boolean>}
   */
  async put(storeName, record) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.put(record);

        tx.oncomplete = () => {
          this.setHealth('HEALTHY', 'Write transaction committed');
          resolve(true);
        };
        tx.onerror = () => {
          const err = tx.error || request.error;
          this.setHealth('DEGRADED', `Write failed on ${storeName}`, err);
          reject(err);
        };
        tx.onabort = () => {
          this.setHealth('DEGRADED', `Transaction aborted on ${storeName}`);
          reject(new Error('Transaction aborted'));
        };
      });
    } catch (err) {
      console.error(`[IndexedDBEngine] put failed on store "${storeName}":`, err);
      return false;
    }
  }

  /**
   * Delete single record from store
   * @param {string} storeName 
   * @param {any} key 
   * @returns {Promise<boolean>}
   */
  async delete(storeName, key) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.delete(key);

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || request.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));
      });
    } catch (err) {
      console.error(`[IndexedDBEngine] delete failed on store "${storeName}":`, err);
      return false;
    }
  }

  /**
   * Put batch of records inside a single atomic transaction
   * @param {string} storeName 
   * @param {Array<Object>} records 
   * @returns {Promise<boolean>}
   */
  async putBatch(storeName, records) {
    if (!records || records.length === 0) return true;
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);

        for (const item of records) {
          store.put(item);
        }

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => {
          this.setHealth('DEGRADED', `Batch put failed on ${storeName}`, tx.error);
          reject(tx.error);
        };
        tx.onabort = () => reject(new Error('Batch transaction aborted'));
      });
    } catch (err) {
      console.error(`[IndexedDBEngine] putBatch failed on store "${storeName}":`, err);
      return false;
    }
  }

  /**
   * Execute multi-store atomic mutation
   * E.g. add transaction and update account balance in the same transaction
   * @param {Array<string>} storeNames 
   * @param {Function} mutationFn (stores) => void
   * @returns {Promise<boolean>}
   */
  async executeAtomicMutation(storeNames, mutationFn) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, 'readwrite');
        const stores = {};
        for (const s of storeNames) {
          stores[s] = tx.objectStore(s);
        }

        try {
          mutationFn(stores);
        } catch (innerErr) {
          tx.abort();
          reject(innerErr);
          return;
        }

        tx.oncomplete = () => {
          this.setHealth('HEALTHY', 'Atomic mutation committed');
          resolve(true);
        };
        tx.onerror = () => {
          this.setHealth('DEGRADED', 'Atomic mutation transaction error', tx.error);
          reject(tx.error);
        };
        tx.onabort = () => {
          this.setHealth('DEGRADED', 'Atomic mutation aborted');
          reject(new Error('Transaction aborted'));
        };
      });
    } catch (err) {
      console.error('[IndexedDBEngine] executeAtomicMutation failed:', err);
      return false;
    }
  }

  /**
   * Clear all records from a store
   * @param {string} storeName 
   */
  async clear(storeName) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        store.clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      return false;
    }
  }

  // Backward compatibility with previous IndexedDBWrapper interface
  async saveRecord(storeName, data) {
    return this.put(storeName === 'app_cache' ? 'app_cache' : storeName, data);
  }

  async getRecord(storeName, key) {
    return this.get(storeName, key);
  }
}

export const idbEngine = new IndexedDBEngine();
export const indexedDBWrapper = idbEngine; // Alias for backward compatibility
