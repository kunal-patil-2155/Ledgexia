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
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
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
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    if (!db.objectStoreNames.contains(storeName)) {
      const err = new Error(`Object store "${storeName}" does not exist`);
      this.setHealth('DEGRADED', err.message, err);
      throw err;
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => {
          const err = request.error || new Error(`getAll failed on ${storeName}`);
          this.setHealth('DEGRADED', `Read failed on ${storeName}`, err);
          reject(err);
        };
        tx.onerror = () => {
          const err = tx.error || request.error || new Error(`Read transaction error on ${storeName}`);
          this.setHealth('DEGRADED', `Read transaction error on ${storeName}`, err);
          reject(err);
        };
        tx.onabort = () => {
          const err = tx.error || new Error(`Read transaction aborted on ${storeName}`);
          this.setHealth('DEGRADED', `Read transaction aborted on ${storeName}`, err);
          reject(err);
        };
      } catch (err) {
        this.setHealth('DEGRADED', `Read exception on ${storeName}`, err);
        reject(err);
      }
    });
  }

  /**
   * Get single record by key
   * @param {string} storeName 
   * @param {any} key 
   */
  async get(storeName, key) {
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    if (!db.objectStoreNames.contains(storeName)) {
      const err = new Error(`Object store "${storeName}" does not exist`);
      this.setHealth('DEGRADED', err.message, err);
      throw err;
    }

    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => {
          const err = request.error || new Error(`get failed on ${storeName}`);
          this.setHealth('DEGRADED', `Read failed on ${storeName}`, err);
          reject(err);
        };
        tx.onerror = () => {
          const err = tx.error || request.error || new Error(`Read transaction error on ${storeName}`);
          this.setHealth('DEGRADED', `Read transaction error on ${storeName}`, err);
          reject(err);
        };
        tx.onabort = () => {
          const err = tx.error || new Error(`Read transaction aborted on ${storeName}`);
          this.setHealth('DEGRADED', `Read transaction aborted on ${storeName}`, err);
          reject(err);
        };
      } catch (err) {
        this.setHealth('DEGRADED', `Read exception on ${storeName}`, err);
        reject(err);
      }
    });
  }

  /**
   * Put single record into store
   * @param {string} storeName 
   * @param {Object} record 
   * @returns {Promise<boolean>}
   */
  async put(storeName, record) {
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error(`Write failed on ${storeName}`);
        this.setHealth('DEGRADED', `Write failed on ${storeName}`, resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.put(record);

        request.onerror = () => fail(request.error || tx.error);
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          this.setHealth('HEALTHY', 'Write transaction committed');
          resolve(true);
        };
        tx.onerror = () => fail(tx.error || request.error);
        tx.onabort = () => fail(tx.error || new Error(`Transaction aborted on ${storeName}`));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
  }

  /**
   * Delete single record from store
   * @param {string} storeName 
   * @param {any} key 
   * @returns {Promise<boolean>}
   */
  async delete(storeName, key) {
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error(`Delete failed on ${storeName}`);
        this.setHealth('DEGRADED', `Delete failed on ${storeName}`, resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const request = store.delete(key);

        request.onerror = () => fail(request.error || tx.error);
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          this.setHealth('HEALTHY', 'Delete transaction committed');
          resolve(true);
        };
        tx.onerror = () => fail(tx.error || request.error);
        tx.onabort = () => fail(tx.error || new Error(`Delete transaction aborted on ${storeName}`));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
  }

  /**
   * Put batch of records inside a single atomic transaction
   * @param {string} storeName 
   * @param {Array<Object>} records 
   * @returns {Promise<boolean>}
   */
  async putBatch(storeName, records) {
    if (!records || records.length === 0) return true;
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error(`Batch put failed on ${storeName}`);
        this.setHealth('DEGRADED', `Batch put failed on ${storeName}`, resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);

        for (const item of records) {
          const req = store.put(item);
          req.onerror = () => fail(req.error || tx.error);
        }

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          this.setHealth('HEALTHY', `Batch write committed on ${storeName}`);
          resolve(true);
        };
        tx.onerror = () => fail(tx.error);
        tx.onabort = () => fail(tx.error || new Error(`Batch transaction aborted on ${storeName}`));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
  }

  /**
   * Execute multi-store atomic mutation
   * E.g. add transaction and update account balance in the same transaction
   * @param {Array<string>} storeNames 
   * @param {Function} mutationFn (stores) => void
   * @returns {Promise<boolean>}
   */
  async executeAtomicMutation(storeNames, mutationFn) {
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error('Atomic mutation aborted');
        this.setHealth('DEGRADED', 'Atomic mutation error', resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction(storeNames, 'readwrite');
        const stores = {};
        for (const s of storeNames) {
          stores[s] = tx.objectStore(s);
        }

        mutationFn(stores, tx);

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          this.setHealth('HEALTHY', 'Atomic mutation committed');
          resolve(true);
        };
        tx.onerror = () => fail(tx.error);
        tx.onabort = () => fail(tx.error || new Error('Atomic mutation aborted'));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
  }

  /**
   * Clear all records from a store
   * @param {string} storeName 
   */
  async clear(storeName) {
    if (!this.isAvailable()) {
      const err = new Error('IndexedDB unavailable');
      this.setHealth('FAILED', 'IndexedDB unavailable', err);
      throw err;
    }

    const db = await this.open();
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        const resolvedErr = err || new Error(`Clear failed on ${storeName}`);
        this.setHealth('DEGRADED', `Clear failed on ${storeName}`, resolvedErr);
        reject(resolvedErr);
      };

      try {
        tx = db.transaction([storeName], 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.clear();
        req.onerror = () => fail(req.error || tx.error);
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          resolve(true);
        };
        tx.onerror = () => fail(tx.error || req.error);
        tx.onabort = () => fail(tx.error || new Error(`Clear aborted on ${storeName}`));
      } catch (err) {
        if (tx) {
          try { tx.abort(); } catch {}
        }
        fail(err);
      }
    });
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
