/**
 * Ledgexia Backup & Recovery Manager Interface
 */

import { storage } from './storage.js';

export class BackupManager {
  /**
   * Create complete structured local backup snapshot (plain JSON format)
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
   * Restore state from backup payload
   * @param {string} jsonPayload 
   */
  static restoreBackup(jsonPayload) {
    return storage.importData(jsonPayload);
  }
}
