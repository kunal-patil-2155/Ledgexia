/**
 * Ledgexia Unified Storage Abstraction Engine
 * Provides persistent key-value caching over localStorage with IndexedDB fallback.
 */

import { indexedDBWrapper } from './indexeddb.js';

export class StorageEngine {
  constructor() {
    this.prefix = 'ledgexia_';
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
   * Persist data to local storage and sync to IndexedDB
   * @param {string} key 
   * @param {any} value 
   */
  setData(key, value) {
    try {
      const serialized = JSON.stringify(value);
      localStorage.setItem(this.prefix + key, serialized);
      // Asynchronously shadow persist to IndexedDB
      indexedDBWrapper.saveRecord(key, value).catch(() => {});
      return true;
    } catch (err) {
      console.error(`[StorageEngine] Failed to save key "${key}":`, err);
      return false;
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
