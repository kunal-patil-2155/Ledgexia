/**
 * Ledgexia User Preferences Manager
 */

import { storage } from '../data/storage.js';
import { store } from '../core/state.js';
import { CONFIG } from '../core/config.js';
import { themeManager } from './theme.js';

export class PreferencesManager {
  static getPreferences() {
    return storage.getData(CONFIG.STORAGE_KEYS.PREFERENCES) || CONFIG.DEFAULT_SETTINGS;
  }

  static updatePreferences(newPrefs) {
    const current = this.getPreferences();
    const updated = { ...current, ...newPrefs };
    storage.setData(CONFIG.STORAGE_KEYS.PREFERENCES, updated);

    if (updated.theme && updated.theme !== themeManager.getTheme()) {
      themeManager.applyTheme(updated.theme);
    }

    store.setState({
      settings: updated
    }, false);

    return updated;
  }

  static resetDefaults() {
    const defaults = CONFIG.DEFAULT_SETTINGS;
    storage.setData(CONFIG.STORAGE_KEYS.PREFERENCES, defaults);
    themeManager.applyTheme(defaults.theme);
    store.setState({
      settings: defaults
    }, false);
    return defaults;
  }
}
