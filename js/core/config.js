/**
 * Ledgexia Core Configuration & Constants
 */

export const CONFIG = {
  APP_NAME: 'Ledgexia',
  TAGLINE: 'Your Personal Finance Intelligence Hub',
  VERSION: '1.0.0-foundation',
  STORAGE_KEYS: {
    APP_STATE: 'ledgexia_state_v1',
    THEME: 'ledgexia_theme',
    PREFERENCES: 'ledgexia_preferences',
    DEMO_MODE: 'ledgexia_demo_mode'
  },
  DEFAULT_SETTINGS: {
    currency: 'USD',
    dateFormat: 'YYYY-MM-DD',
    theme: 'dark',
    privacyMode: false,
    notificationsEnabled: true
  },
  INDEXED_DB: {
    NAME: 'LedgexiaDB',
    VERSION: 1,
    STORES: {
      TRANSACTIONS: 'transactions',
      ACCOUNTS: 'accounts',
      BUDGETS: 'budgets',
      GOALS: 'goals'
    }
  }
};
