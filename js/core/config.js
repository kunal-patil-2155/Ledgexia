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
    VERSION: 8,
    STORES: {
      TRANSACTIONS: 'transactions',
      ACCOUNTS: 'accounts',
      BUDGETS: 'budgets',
      GOALS: 'goals',
      RECURRING: 'recurring',
      AUDIT_EVENTS: 'audit_events',
      META: 'meta',
      CHART_OF_ACCOUNTS: 'chart_of_accounts',
      JOURNAL_ENTRIES: 'journal_entries',
      JOURNAL_POSTINGS: 'journal_postings',
      RECONCILIATIONS: 'reconciliations',
      RULES: 'rules',
      RECURRING_EXECUTIONS: 'recurring_executions',
      LIABILITIES: 'liabilities',
      LIABILITY_PAYMENTS: 'liability_payments',
      EMI_SCHEDULES: 'emi_schedules',
      EMI_INSTALLMENTS: 'emi_installments',
      EMI_PAYMENTS: 'emi_payments',
      INVESTMENTS: 'investments',
      INVESTMENT_TRANSACTIONS: 'investment_transactions',
      INVESTMENT_VALUATIONS: 'investment_valuations',
      OTHER_ASSETS: 'other_assets',
      OTHER_ASSET_VALUATIONS: 'other_asset_valuations',
      NET_WORTH_SNAPSHOTS: 'net_worth_snapshots'
    }
  },
  ACCOUNTING: {
    STAGE: 1, // 1 = Dual-write shadow, 2 = Reconciled, 3 = Derived authoritative balances
    DUAL_WRITE_ENABLED: true,
    DERIVED_BALANCES_ENABLED: false // Strictly gated: never enabled before reconciliation passes
  }
};
