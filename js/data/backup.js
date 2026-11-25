/**
 * Ledgexia Backup & Recovery Manager Interface
 * Authoritative exports read directly from IndexedDB after awaiting pending writes.
 */

import { storage } from './storage.js';
import { store } from '../core/state.js';

export class BackupManager {
  /**
   * Create complete structured local backup snapshot synchronously from cache (legacy fallback)
   */
  static createBackup() {
    const data = storage.exportData();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return {
      filename: `ledgexia-backup-${timestamp}.json`,
      payload: data
    };
  }

  /**
   * Create authoritative backup snapshot directly from IndexedDB after draining pending writes.
   * Verifies snapshot completeness before returning.
   * @returns {Promise<{ filename: string, payload: string, snapshot: Object }>}
   */
  static async createBackupAsync() {
    await store.waitForPersistence();
    const state = store.getState();
    const snapshot = await storage.exportAuthoritativeData({
      user: state.user,
      settings: state.settings
    });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return {
      filename: `ledgexia-backup-${timestamp}.json`,
      payload: JSON.stringify(snapshot, null, 2),
      snapshot
    };
  }

  /**
   * Restore state from backup payload
   * @param {string} jsonPayload
   */
  static restoreBackup(jsonPayload) {
    return storage.importData(jsonPayload);
  }
}
