/**
 * Ledgexia Promise-Based IndexedDB Wrapper
 */

import { CONFIG } from '../core/config.js';

export class IndexedDBWrapper {
  constructor() {
    this.dbName = CONFIG.INDEXED_DB.NAME;
    this.version = CONFIG.INDEXED_DB.VERSION;
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('app_cache')) {
          db.createObjectStore('app_cache', { keyPath: 'key' });
        }
        Object.values(CONFIG.INDEXED_DB.STORES).forEach(storeName => {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true });
          }
        });
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = (event) => {
        console.warn('[IndexedDB] Connection error:', event.target.error);
        reject(event.target.error);
      };
    });
  }

  async saveRecord(storeName, data) {
    try {
      const db = await this.open();
      const targetStore = db.objectStoreNames.contains(storeName) ? storeName : 'app_cache';
      const recordToSave = targetStore === 'app_cache' ? { key: storeName, data } : data;

      return new Promise((resolve, reject) => {
        const tx = db.transaction([targetStore], 'readwrite');
        const store = tx.objectStore(targetStore);
        const req = store.put(recordToSave);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return false;
    }
  }

  async getRecord(storeName, key) {
    try {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }
}

export const indexedDBWrapper = new IndexedDBWrapper();
