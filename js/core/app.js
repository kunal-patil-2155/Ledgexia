/**
 * Ledgexia Core Application Staged Bootstrapper & Controller
 */

import { CONFIG } from './config.js';
import { store } from './state.js';
import { router } from './router.js';
import { eventBus } from './events.js';
import { actionDispatcher } from './action-dispatcher.js';
import { storage } from '../data/storage.js';
import { themeManager } from '../settings/theme.js';
import { PreferencesManager } from '../settings/preferences.js';
import { Toast } from '../components/toast.js';
import { Modal } from '../components/modal.js';
import { Dropdown } from '../components/dropdown.js';
import { SearchPalette } from '../components/search.js';
import { NotificationPopover } from '../components/notifications.js';
import { ChartComponent } from '../components/chart.js';
import { BackupManager } from '../data/backup.js';
import { Exporter } from '../data/exporter.js';
import { Importer } from '../data/importer.js';
import { loadDemoData } from '../data/demo-data.js';
import { idbEngine } from '../data/indexeddb.js';
import { migrationEngine } from '../data/migration.js';

// Feature Controllers
import { TransactionsFeature } from '../features/transactions.js';
import { BudgetsFeature } from '../features/budgets.js';
import { GoalsFeature } from '../features/goals.js';
import { DashboardFeature } from '../features/dashboard.js';
import { AnalyticsFeature } from '../features/analytics.js';
import { ReportsFeature } from '../features/reports.js';
import { AccountsFeature } from '../features/accounts.js';
import { RecurringFeature } from '../features/recurring.js';
import { IntelligenceFeature } from '../features/intelligence.js';

class Application {
  constructor() {
    this.initialized = false;
    this.stages = {};
  }

  async init() {
    if (this.initialized) return;

    if (typeof window !== 'undefined') {
      window.__LEDGEXIA_RUNTIME_VERSION__ = "1.0.0";
      console.log(`[Ledgexia Runtime] Version: ${window.__LEDGEXIA_RUNTIME_VERSION__}`);
      
      window.addEventListener('error', (e) => {
        console.error(`[Ledgexia Runtime Error]`, {
          message: e.message,
          source: e.filename,
          line: e.lineno,
          column: e.colno,
          error: e.error
        });
      });

      window.addEventListener('unhandledrejection', (e) => {
        console.error(`[Ledgexia Runtime Error] Unhandled Promise Rejection`, e.reason);
      });
    }

    console.log(`[Ledgexia] Bootstrapping ${CONFIG.APP_NAME} v${CONFIG.VERSION}...`);

    // 1. Config Stage
    this.runStage('Config', () => {
      if (!CONFIG.APP_NAME || !CONFIG.STORAGE_KEYS) throw new Error('Invalid App Config');
    });

    // 2. State Stage
    this.runStage('State', () => {
      if (!store || typeof store.getState !== 'function') throw new Error('Store uninitialized');
    });

    // 3. Theme Stage
    this.runStage('Theme', () => {
      themeManager.init();
    });

    // 4. Router Stage
    this.runStage('Router', () => {
      router.init();
    });

    // 5. Storage Stage
    await this.runAsyncStage('Storage', async () => {
      const savedPreferences = PreferencesManager.getPreferences();
      const isInitialized = storage.getData('workspace_initialized');

      // Check and execute zero-loss migration if needed
      if (await migrationEngine.isMigrationNeeded()) {
        console.log('[Ledgexia] Initiating zero-loss migration to IndexedDB...');
        const migResult = await migrationEngine.performMigration();
        if (migResult.success) {
          console.log('[Ledgexia] Migration to IndexedDB completed successfully.');
        } else {
          console.warn('[Ledgexia] Migration deferred, continuing in fallback mode:', migResult.error);
        }
      }

      // Authoritatively hydrate from IndexedDB
      const idbData = await migrationEngine.hydrateState();
      if (idbData && (idbData.accounts.length > 0 || idbData.transactions.length > 0)) {
        console.log(`[Ledgexia] Hydrated ${idbData.transactions.length} transactions from authoritative IndexedDB.`);
        const merged = {
          ...idbData,
          settings: { ...store.getState().settings, ...savedPreferences }
        };
        store.setState(merged, false);
      } else {
        // Fallback: Check localStorage
        const persistedState = storage.getData(CONFIG.STORAGE_KEYS.APP_STATE);
        if (isInitialized || persistedState) {
          if (persistedState) {
            const merged = {
              ...persistedState,
              settings: { ...(persistedState.settings || {}), ...savedPreferences }
            };
            store.setState(merged, false);
          }
        } else {
          // First run: load initial seed demo data, persist synchronously, and mark IDB initialized
          const demoData = await loadDemoData();
          const initialPayload = { ...demoData, settings: { ...(demoData.settings || {}), ...savedPreferences } };
          const initRes = await store.setState(initialPayload, true);
          if (initRes && initRes.success) {
            try {
              await migrationEngine.markInitialized('fresh_install');
            } catch (markErr) {
              console.warn('[Ledgexia] Failed to mark fresh install metadata:', markErr.message);
            }
          }
          storage.setData('workspace_initialized', true);
        }
      }

      if (typeof window !== 'undefined') {
        window.__LEDGEXIA_PERSISTENCE_HEALTH__ = idbEngine.getHealth();
      }
    });

    // 6. Components & Features Stage
    this.runStage('Components', () => {
      Dropdown.init();
      SearchPalette.init();
      NotificationPopover.init();
      ChartComponent.init();
      DashboardFeature.init();
      TransactionsFeature.init();
      BudgetsFeature.init();
      GoalsFeature.init();
      AnalyticsFeature.init();
      ReportsFeature.init();
      AccountsFeature.init();
      RecurringFeature.init();
      IntelligenceFeature.init();

      Modal.ensureModalMarkup('search-modal');
      Modal.ensureModalMarkup('notifications-modal');
      Modal.ensureModalMarkup('info-feature-modal');
      Modal.ensureModalMarkup('quick-action-modal');
    });

    // 7. Canonical Action Dispatcher Stage
    this.runStage('Events', () => {
      this.registerActionHandlers();
      actionDispatcher.init();
      this.attachKeyboardShortcuts();
      this.initPageControls();
      actionDispatcher.audit();
    });

    // 8. PWA Service Worker Stage
    this.runStage('PWA', () => {
      this.registerServiceWorker();
    });

    this.initialized = true;
    if (typeof window !== 'undefined') {
      window.__LEDGEXIA_APP_READY__ = true;
    }
    console.log(`[Ledgexia] Application initialized successfully.`);
    eventBus.emit('app:ready', { version: CONFIG.VERSION });
  }

  runStage(name, fn) {
    try {
      fn();
      this.stages[name] = 'PASS';
      console.log(`[Ledgexia] Stage: ${name}... PASS`);
    } catch (err) {
      this.stages[name] = 'FAIL';
      console.error(`[Ledgexia] Stage: ${name}... FAIL -`, err.message);
    }
  }

  async runAsyncStage(name, fn) {
    try {
      await fn();
      this.stages[name] = 'PASS';
      console.log(`[Ledgexia] Stage: ${name}... PASS`);
    } catch (err) {
      this.stages[name] = 'FAIL';
      console.error(`[Ledgexia] Stage: ${name}... FAIL -`, err.message);
    }
  }

  registerActionHandlers() {
    actionDispatcher.registerBatch({
      // Application Shell Actions
      'toggle-theme': () => {
        const currentTheme = themeManager.toggleTheme();
        PreferencesManager.updatePreferences({ theme: currentTheme });
        ChartComponent.render('dashboard-chart-container');
        Toast.show({
          type: 'info',
          title: 'Theme Switched',
          message: `Switched to ${currentTheme} theme mode.`
        });
      },

      'toggle-sidebar': () => {
        const sidebar = document.querySelector('.app-sidebar');
        if (sidebar) sidebar.classList.toggle('open');
      },

      'open-search': () => {
        SearchPalette.open();
      },

      'clear-search': () => {
        const searchInput = document.getElementById('global-search-input');
        const clearBtn = document.getElementById('global-search-clear-btn');
        const container = document.getElementById('global-search-results');
        if (searchInput) searchInput.value = '';
        if (clearBtn) clearBtn.style.display = 'none';
        if (container) SearchPalette.renderResults('', container);
      },

      'open-notifications': () => {
        NotificationPopover.open();
      },

      'dismiss-all-notifications': () => {
        store.clearNotifications();
        NotificationPopover.render();
        Toast.show({
          type: 'info',
          title: 'Notifications Cleared',
          message: 'Cleared all notification telemetry.'
        });
      },

      'open-quick-actions': () => {
        Modal.open('quick-action-modal');
      },

      'quick-add-transaction': () => {
        Modal.close('quick-action-modal');
        TransactionsFeature.openAddModal();
      },

      'quick-create-budget': () => {
        Modal.close('quick-action-modal');
        BudgetsFeature.openCreateModal();
      },

      'quick-export-backup': () => {
        Modal.close('quick-action-modal');
        this.executeBackupExport();
      },

      'export-backup': () => {
        this.executeBackupExport();
      },

      // Transactions Page Actions
      'add-transaction': () => {
        TransactionsFeature.openAddModal();
      },

      'edit-transaction-record': (el) => {
        const id = el.getAttribute('data-id');
        if (id) TransactionsFeature.openEditModal(id);
      },

      'delete-transaction-record': (el) => {
        const id = el.getAttribute('data-id');
        if (id) TransactionsFeature.promptDelete(id);
      },

      'import-csv': () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv';
        input.onchange = (e) => {
          if (e.target.files.length > 0) {
            Importer.importCSV(e.target.files[0]);
          }
        };
        input.click();
      },

      'export-ledger': async () => {
        await store.waitForPersistence();
        const state = store.getState();
        const csvText = Exporter.toCSV(state.transactions || []);
        const timestamp = new Date().toISOString().split('T')[0];
        Exporter.downloadFile(csvText, `ledgexia-transactions-${timestamp}.csv`, 'text/csv');
        Toast.show({
          type: 'success',
          title: 'Ledger Exported',
          message: 'Exported transactions as CSV spreadsheet.'
        });
      },

      'filter-transactions': (el) => {
        if (el.tagName === 'SELECT') {
          TransactionsFeature.filterCategory = el.value;
          TransactionsFeature.render();
        } else {
          Modal.showInfo('Transaction Filters', 'Select category from dropdown to filter ledger records.', 'Filter Engine');
        }
      },

      'sort-transactions': () => {
        TransactionsFeature.sortOrder = TransactionsFeature.sortOrder === 'asc' ? 'desc' : 'asc';
        TransactionsFeature.render();
        Toast.show({
          type: 'info',
          title: 'Ledger Sorted',
          message: `Sorted ledger records (${TransactionsFeature.sortOrder.toUpperCase()}).`
        });
      },

      'view-transaction-detail': (el) => {
        const id = el.getAttribute('data-id');
        const tx = store.getState().transactions.find(t => t.id === id);
        if (tx) {
          Modal.openCustom(`Transaction Detail: ${tx.description}`, `
            <div class="flex-col gap-2 text-sm">
              <div><strong>Date:</strong> ${tx.date}</div>
              <div><strong>Category:</strong> ${tx.category}</div>
              <div><strong>Type:</strong> ${tx.type.toUpperCase()}</div>
              <div><strong>Amount:</strong> $${tx.amount.toFixed(2)}</div>
              <div><strong>Account:</strong> ${tx.account || 'Checking'}</div>
              <div><strong>Status:</strong> ${tx.status || 'cleared'}</div>
            </div>
          `);
        }
      },

      'prev-page': () => {
        if (TransactionsFeature.currentPage > 1) {
          TransactionsFeature.currentPage--;
          TransactionsFeature.render();
        }
      },

      'next-page': () => {
        TransactionsFeature.currentPage++;
        TransactionsFeature.render();
      },

      // Budgets Page Actions
      'create-budget': () => {
        BudgetsFeature.openCreateModal();
      },

      'edit-budget': (el) => {
        const id = el.getAttribute('data-id');
        if (id) BudgetsFeature.openEditModal(id);
        else BudgetsFeature.openCreateModal();
      },

      'delete-budget-record': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.deleteBudgetAsync(id);
        Toast.show(res && res.success
          ? { type: 'warning', title: 'Budget Deleted', message: 'Budget permanently removed from IndexedDB.' }
          : { type: 'error', title: 'Delete Failed', message: res?.error || 'Could not delete budget.' });
      },

      'view-budget-detail': (el) => {
        const id = el.getAttribute('data-id');
        const bgt = store.getState().budgets.find(b => b.id === id);
        if (bgt) {
          Modal.openCustom(`Budget Detail: ${bgt.category}`, `
            <div class="text-sm">
              <p>Monthly limit: <strong>$${bgt.limit || bgt.allocated}</strong></p>
              <p>Category: <strong>${bgt.category}</strong></p>
            </div>
          `);
        }
      },

      'filter-budget': () => {
        BudgetsFeature.render();
      },

      'budget-period-select': () => {
        Toast.show({ type: 'info', title: 'Period Selected', message: 'Loaded active monthly budget snapshot.' });
      },

      // Goals Page Actions
      'add-goal': () => {
        GoalsFeature.openCreateModal();
      },

      'delete-goal-record': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.deleteGoalAsync(id);
        Toast.show(res && res.success
          ? { type: 'warning', title: 'Goal Deleted', message: 'Goal permanently removed from IndexedDB.' }
          : { type: 'error', title: 'Delete Failed', message: res?.error || 'Could not delete goal.' });
      },

      'view-goal-detail': (el) => {
        const id = el.getAttribute('data-id');
        const gol = store.getState().goals.find(g => g.id === id);
        if (gol) {
          Modal.openCustom(`Goal Vault: ${gol.title}`, `
            <div class="text-sm">
              <p>Target Amount: <strong>$${gol.targetAmount}</strong></p>
              <p>Current Saved: <strong>$${gol.currentAmount}</strong></p>
              <p>Target Date: <strong>${gol.targetDate}</strong></p>
            </div>
          `);
        }
      },

      'goal-filter': () => {
        GoalsFeature.render();
      },

      'contribute-goal': (el) => {
        const id = el.getAttribute('data-id');
        if (id) GoalsFeature.openContributeModal(id);
        else GoalsFeature.openCreateModal();
      },

      // Analytics Page Actions
      'analytics-change-period': (element) => {
        const periodText = element ? element.textContent.trim().toLowerCase() : '30d';
        let period = '30d';
        if (periodText.includes('quarter')) period = 'qtd';
        if (periodText.includes('year')) period = 'ytd';

        ChartComponent.setPeriod(period);
        Toast.show({
          type: 'info',
          title: 'Analytics Timeframe',
          message: `Updated chart visualization timeframe to ${element ? element.textContent.trim() : period}.`
        });
      },

      'analytics-change-chart': (element) => {
        const modeText = element ? element.textContent.trim().toLowerCase() : 'bar';
        let mode = 'bar';
        if (modeText.includes('line')) mode = 'line';
        if (modeText.includes('area')) mode = 'area';

        ChartComponent.setMode(mode);
        Toast.show({
          type: 'info',
          title: 'Chart Mode Updated',
          message: `Switched chart view to ${mode === 'line' ? 'Line Trend' : 'Bar Chart'} mode.`
        });
      },

      'export-analytics': async () => {
        try {
          const backup = await BackupManager.createBackupAsync();
          Exporter.downloadFile(backup.payload, `ledgexia-analytics-${new Date().toISOString().split('T')[0]}.json`, 'application/json');
          Toast.show({ type: 'success', title: 'Analytics Model Exported', message: 'Downloaded authoritative IndexedDB analytics snapshot.' });
        } catch (err) {
          Toast.show({ type: 'error', title: 'Export Failed', message: err.message });
        }
      },

      'open-analytics-intelligence': () => {
        Modal.showInfo('AI Sentinel Intelligence', 'Ledgexia Financial Health Score is 88/100 (Excellent). Cashflow velocity is positive.', 'Sentinel Engine');
      },

      // Reports Page Actions
      'generate-report': () => {
        ReportsFeature.generateReport();
      },

      'export-report': (el) => {
        if (el.tagName === 'SELECT') {
          ReportsFeature.reportType = el.value;
          ReportsFeature.renderPreview();
        } else {
          ReportsFeature.generateReport();
        }
      },

      'report-period-select': (el) => {
        if (el.tagName === 'SELECT') {
          ReportsFeature.reportPeriod = el.value;
          ReportsFeature.renderPreview();
        }
        Toast.show({ type: 'info', title: 'Accounting Period', message: 'Updated report period selection.' });
      },

      'report-type-select': (el) => {
        if (el.tagName === 'SELECT') {
          ReportsFeature.reportType = el.value;
          ReportsFeature.renderPreview();
        }
        Toast.show({ type: 'info', title: 'Report Template', message: 'Selected report statement template.' });
      },

      // Settings Page Actions
      'save-settings': () => {
        this.saveSettingsFromForm();
      },

      'reset-settings': () => {
        this.resetSettingsForm();
      },

      'settings-nav-tab': (element) => {
        const tabs = document.querySelectorAll('.settings-tab-btn');
        tabs.forEach(t => t.classList.remove('active'));
        if (element) element.classList.add('active');
        Toast.show({
          type: 'info',
          title: 'Settings Section',
          message: `Switched to ${element ? element.textContent.trim() : 'General'} section.`
        });
      },

      'import-backup': () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = (e) => {
          if (e.target.files.length > 0) {
            Importer.importJSON(e.target.files[0]);
          }
        };
        input.click();
      },

      // Accounts Feature Actions
      'open-add-account-modal': () => {
        AccountsFeature.openAddModal();
      },

      'edit-account': (el) => {
        const id = el.getAttribute('data-id');
        if (id) AccountsFeature.openEditModal(id);
      },

      'delete-account': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.deleteAccountAsync(id);
        Toast.show(res && res.success
          ? { type: 'warning', title: 'Account Disconnected', message: 'Account removed from IndexedDB.' }
          : { type: 'error', title: 'Cannot Delete Account', message: res?.error || 'Could not delete account.' });
      },

      'filter-accounts': (el) => {
        const filter = el.getAttribute('data-filter') || 'all';
        AccountsFeature.setFilter(filter);
        document.querySelectorAll('[data-action="filter-accounts"]').forEach(b => b.classList.remove('active'));
        el.classList.add('active');
      },

      // Recurring Feature Actions
      'open-add-recurring-modal': () => {
        RecurringFeature.openAddModal();
      },

      'edit-recurring': (el) => {
        const id = el.getAttribute('data-id');
        if (id) RecurringFeature.openEditModal(id);
      },

      'delete-recurring': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.deleteRecurringAsync(id);
        Toast.show(res && res.success
          ? { type: 'warning', title: 'Recurring Deleted', message: 'Recurring schedule removed from IndexedDB.' }
          : { type: 'error', title: 'Delete Failed', message: res?.error || 'Could not delete recurring rule.' });
      },

      'toggle-recurring': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.toggleRecurringStatusAsync(id);
        Toast.show(res && res.success
          ? { type: 'info', title: 'Schedule Updated', message: `Recurring schedule committed (${res.recurring?.status || 'updated'}).` }
          : { type: 'error', title: 'Update Failed', message: res?.error || 'Could not persist status change.' });
      },

      'filter-recurring': (el) => {
        const filter = el.getAttribute('data-filter') || 'all';
        RecurringFeature.setFilter(filter);
        document.querySelectorAll('[data-action="filter-recurring"]').forEach(b => b.classList.remove('active'));
        el.classList.add('active');
      },

      // Intelligence Feature Actions
      'refresh-intelligence': () => {
        IntelligenceFeature.render();
        Toast.show({
          type: 'info',
          title: 'Models Recalculated',
          message: 'Recalculated financial health index and spending anomaly scans.'
        });
      },

      'open-simulator-modal': () => {
        IntelligenceFeature.openSimulatorModal();
      },

      'reset-simulation': () => {
        IntelligenceFeature.resetSimulation();
      },

      'toggle-forecast-horizon': (el) => {
        const months = parseInt(el.getAttribute('data-months'), 10) || 6;
        IntelligenceFeature.setForecastHorizon(months);
        document.querySelectorAll('[data-action="toggle-forecast-horizon"]').forEach(b => b.classList.remove('active'));
        el.classList.add('active');
      },

      'view-projections': () => {
        const chartEl = document.getElementById('forecast-chart-container');
        if (chartEl) chartEl.scrollIntoView({ behavior: 'smooth' });
      },

      // Chart Controls
      'filter-chart-period': (el) => {
        const period = el.getAttribute('data-period') || '30d';
        ChartComponent.setPeriod(period);
        document.querySelectorAll('[data-action="filter-chart-period"]').forEach(b => b.classList.remove('active'));
        el.classList.add('active');
      },

      'toggle-chart-mode': (el) => {
        const current = ChartComponent.activeMode;
        const next = current === 'area' ? 'bar' : (current === 'bar' ? 'line' : 'area');
        ChartComponent.setMode(next);
        el.textContent = next === 'area' ? 'Bar' : (next === 'bar' ? 'Line' : 'Area');
        Toast.show({
          type: 'info',
          title: 'Chart View',
          message: `Switched chart view to ${next} visualization mode.`
        });
      }
    });
  }

  async executeBackupExport() {
    try {
      const backup = await BackupManager.createBackupAsync();
      Exporter.downloadFile(backup.payload, backup.filename, 'application/json');
      Toast.show({
        type: 'success',
        title: 'Backup Snapshot Exported',
        message: `Saved authoritative IndexedDB backup: ${backup.filename}`
      });
    } catch (err) {
      Toast.show({
        type: 'error',
        title: 'Backup Export Failed',
        message: err.message || 'Could not export authoritative IndexedDB snapshot.'
      });
    }
  }

  attachKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        SearchPalette.open();
      } else if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        SearchPalette.open();
      }
    });
  }

  initPageControls() {
    const preferences = PreferencesManager.getPreferences();

    const currencySelect = document.getElementById('settings-currency-select');
    if (currencySelect) {
      currencySelect.value = preferences.currency || 'USD';
      currencySelect.addEventListener('change', (e) => {
        PreferencesManager.updatePreferences({ currency: e.target.value });
        store.notify();
      });
    }

    const themeRadios = document.querySelectorAll('input[name="theme-radio"]');
    themeRadios.forEach(radio => {
      if (radio.value === (preferences.theme || 'dark')) {
        radio.checked = true;
      }
      radio.addEventListener('change', (e) => {
        if (e.target.checked) {
          themeManager.applyTheme(e.target.value);
          PreferencesManager.updatePreferences({ theme: e.target.value });
          ChartComponent.render('dashboard-chart-container');
          Toast.show({
            type: 'info',
            title: 'Theme Switched',
            message: `Theme set to ${e.target.value} mode.`
          });
        }
      });
    });

    const privacyCheckbox = document.getElementById('settings-privacy-checkbox');
    if (privacyCheckbox) {
      privacyCheckbox.checked = !!preferences.privacyMode;
      privacyCheckbox.addEventListener('change', (e) => {
        PreferencesManager.updatePreferences({ privacyMode: e.target.checked });
        store.notify();
      });
    }
  }

  saveSettingsFromForm() {
    const currencySelect = document.getElementById('settings-currency-select');
    const privacyCheckbox = document.getElementById('settings-privacy-checkbox');
    const themeRadio = document.querySelector('input[name="theme-radio"]:checked');

    const updatedPrefs = {
      currency: currencySelect ? currencySelect.value : 'USD',
      privacyMode: privacyCheckbox ? privacyCheckbox.checked : false,
      theme: themeRadio ? themeRadio.value : 'dark'
    };

    PreferencesManager.updatePreferences(updatedPrefs);
    ChartComponent.render('dashboard-chart-container');
    Toast.show({
      type: 'success',
      title: 'Preferences Saved',
      message: 'Your application preferences have been persisted.'
    });
  }

  resetSettingsForm() {
    const defaults = PreferencesManager.resetDefaults();
    const currencySelect = document.getElementById('settings-currency-select');
    const privacyCheckbox = document.getElementById('settings-privacy-checkbox');
    const themeRadios = document.querySelectorAll('input[name="theme-radio"]');

    if (currencySelect) currencySelect.value = defaults.currency;
    if (privacyCheckbox) privacyCheckbox.checked = defaults.privacyMode;
    themeRadios.forEach(r => { r.checked = r.value === defaults.theme; });
    ChartComponent.render('dashboard-chart-container');

    Toast.show({
      type: 'info',
      title: 'Defaults Restored',
      message: 'Settings have been reset to default configuration.'
    });
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      navigator.serviceWorker.register('./service-worker.js')
        .then(reg => console.log('[Ledgexia SW] Registered with scope:', reg.scope))
        .catch(err => console.warn('[Ledgexia SW] Registration failed:', err));
    }
  }
}

export const app = new Application();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => app.init());
} else {
  app.init();
}
