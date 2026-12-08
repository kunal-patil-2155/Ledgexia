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
import { getEffectiveJournalStatus } from '../accounting/journal-engine.js';
import { FormatUtil } from '../utils/formatting.js';

// Feature Controllers
import { TransactionsFeature } from '../features/transactions.js';
import { BudgetsFeature } from '../features/budgets.js';
import { GoalsFeature } from '../features/goals.js';
import { DashboardFeature } from '../features/dashboard.js';
import { AnalyticsFeature } from '../features/analytics.js';
import { ReportsFeature } from '../features/reports.js';
import { AccountsFeature } from '../features/accounts.js';
import { RecurringFeature } from '../features/recurring.js';
import { LiabilitiesFeature } from '../features/liabilities.js';
import { EmiFeature } from '../features/emi/emi.js';
import { RepaymentFeature } from '../features/repayment/repayment.js';
import { InvestmentsFeature } from '../features/investments/investments.js';
import { NetWorthFeature } from '../features/networth/net-worth.js';
import { IntelligenceFeature } from '../features/intelligence.js';
import { RulesFeature } from '../features/rules.js';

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
      let migrationResult = null;
      if (await migrationEngine.isMigrationNeeded()) {
        console.log('[Ledgexia] Initiating zero-loss migration to IndexedDB...');
        migrationResult = await migrationEngine.performMigration();
        if (migrationResult.success) {
          console.log('[Ledgexia] Migration to IndexedDB completed successfully.');
        } else {
          console.warn('[Ledgexia] Migration deferred, continuing in fallback mode:', migrationResult.error);
        }
      }

      // Initialize cross-tab coordination for all tabs (even fresh workspaces)
      store.crossTab.init({
        onRemoteChange: () => store.refreshFromIndexedDB()
      });

      // Authoritatively hydrate from IndexedDB
      const idbData = await migrationEngine.hydrateState();
      if (idbData && idbData._status === 'AUTHORITATIVE') {
        console.log(`[Ledgexia] Hydrated ${idbData.transactions.length} transactions from authoritative IndexedDB.`);
        const mergedSettings = { ...store.getState().settings, ...savedPreferences };
        const backfillRes = await migrationEngine.ensureAccountingBackfill({
          ...idbData,
          settings: mergedSettings
        });
        const merged = {
          ...idbData,
          ...(backfillRes.performed ? {
            chartOfAccounts: backfillRes.chartOfAccounts,
            journalEntries: backfillRes.journalEntries
          } : {}),
          settings: mergedSettings
        };
        store.setState(merged, false);
        const initialVer = await store.crossTab.readAuthoritativeVersion();
        store.crossTab.setKnownVersion(initialVer);
        const recReport = store.runReconciliation();
        if (recReport && recReport.overallStatus !== 'PASSED') {
          store.addNotification({
            title: 'Accounting Discrepancy Detected',
            message: `Stage 2 reconciliation found ${recReport.summary.accountDiscrepancies} account discrepancy(ies). Review General Ledger on Accounts page.`,
            type: 'warning',
            durability: 'committed'
          });
        }
      } else if (idbData && (idbData._status === 'UNREADABLE' || idbData._status === 'INCOMPLETE_MIGRATION')) {
        // IndexedDB is unavailable, unreadable, or in an incomplete/failed migration state.
        // Never misclassify as an empty database and never overwrite existing user data with demo data.
        const persistedState = storage.getData(CONFIG.STORAGE_KEYS.APP_STATE);
        let fallbackPayload = persistedState;

        if (!fallbackPayload && idbData._status === 'INCOMPLETE_MIGRATION') {
          try {
            const rawLsBackup = typeof localStorage !== 'undefined'
              ? localStorage.getItem(migrationEngine.backupKey)
              : null;
            if (rawLsBackup) fallbackPayload = JSON.parse(rawLsBackup);
          } catch {}
          if (!fallbackPayload) {
            try {
              const idbBackup = await idbEngine.get('meta', 'pre_migration_backup');
              if (idbBackup && idbBackup.rawState) {
                fallbackPayload = JSON.parse(idbBackup.rawState);
              }
            } catch {}
          }
          if (idbData.migrationStatus) {
            idbEngine.setHealth('DEGRADED', `Incomplete migration state (${idbData.migrationStatus})`);
          }
        }

        if (fallbackPayload && typeof fallbackPayload === 'object') {
          const merged = {
            ...fallbackPayload,
            settings: { ...(fallbackPayload.settings || {}), ...savedPreferences }
          };
          store.setState(merged, false);
        }

        store.persistenceStatus = 'ERROR';
        const reason = migrationResult?.error || idbData.error || `Migration status: ${idbData.migrationStatus || 'incomplete'}`;
        store.addNotification({
          title: idbData._status === 'UNREADABLE' ? 'Database Unavailable' : 'Migration Incomplete',
          message: `IndexedDB could not be loaded authoritatively (${reason}). Preserving fallback data safely.`,
          type: 'error',
          durability: 'failed'
        });
      } else {
        // IndexedDB is healthy and genuinely EMPTY_UNINITIALIZED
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
          // First run: load initial seed demo data, persist authoritatively, and mark IDB initialized
          const demoData = await loadDemoData();
          const initialPayload = { ...demoData, settings: { ...(demoData.settings || {}), ...savedPreferences } };
          const initRes = await store.setState(initialPayload, true);
          if (initRes && initRes.success) {
            store.runReconciliation();
            try {
              await migrationEngine.markInitialized('fresh_install');
              storage.setData('workspace_initialized', true);
            } catch (markErr) {
              console.warn('[Ledgexia] Failed to mark fresh install metadata:', markErr.message);
            }
          }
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
      LiabilitiesFeature.init();
      EmiFeature.init();
      RepaymentFeature.init();
      InvestmentsFeature.init();
      NetWorthFeature.init();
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

      // Rules & Review Inbox Actions
      'open-rules-manager': () => {
        RulesFeature.openRulesManagerModal();
      },

      'create-new-rule': () => {
        RulesFeature.openCreateRuleModal();
      },

      'edit-rule-def': (el) => {
        const id = el.getAttribute('data-id');
        if (id) RulesFeature.openEditRuleModal(id);
      },

      'toggle-rule-state': async (el) => {
        const id = el.getAttribute('data-id');
        if (id) await store.toggleRuleAsync(id);
      },

      'delete-rule-def': async (el) => {
        const id = el.getAttribute('data-id');
        if (id) await store.deleteRuleAsync(id);
      },

      'preview-rules-run': () => {
        RulesFeature.openPreviewModal();
      },

      'apply-rules-now': () => {
        RulesFeature.applyRulesBatch();
      },

      'switch-ledger-view': (el) => {
        const view = el.getAttribute('data-view') || 'all';
        TransactionsFeature.switchView(view);
      },

      'approve-review-tx': async (el) => {
        const id = el.getAttribute('data-id');
        if (id) await TransactionsFeature.approveTransaction(id);
      },

      'categorize-review-tx': (el) => {
        const id = el.getAttribute('data-id');
        if (id) TransactionsFeature.openCategorizeModal(id);
      },

      'open-resolve-duplicate': (el) => {
        const dupId = el.getAttribute('data-id');
        const primId = el.getAttribute('data-primary-id');
        if (dupId && primId) TransactionsFeature.openResolveDuplicateModal(dupId, primId);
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
        const state = store.getState();
        const tx = state.transactions.find(t => t.id === id);
        if (tx) {
          const entries = (state.journalEntries || []).filter(e => e && e.referenceTransactionId === id);
          const jeHtml = entries.length > 0
            ? entries.map(e => `<div><strong>${FormatUtil.escapeHTML(e.entryType)}:</strong> ${FormatUtil.escapeHTML(e.id)} (${getEffectiveJournalStatus(e, state.journalEntries)})</div>`).join('')
            : '<div class="text-warning">Unjournaled transaction</div>';
          Modal.openCustom(`Transaction Detail: ${FormatUtil.escapeHTML(tx.description)}`, `
            <div class="flex-col gap-2 text-sm">
              <div><strong>Date:</strong> ${FormatUtil.escapeHTML(tx.date)}</div>
              <div><strong>Category:</strong> ${FormatUtil.escapeHTML(tx.category)}</div>
              <div><strong>Type:</strong> ${FormatUtil.escapeHTML((tx.type || '').toUpperCase())}</div>
              <div><strong>Amount:</strong> $${Number(tx.amount).toFixed(2)}</div>
              <div><strong>Account:</strong> ${FormatUtil.escapeHTML(tx.account || tx.accountId || 'Checking')}</div>
              <div><strong>Status:</strong> ${FormatUtil.escapeHTML(tx.status || 'cleared')}</div>
              <hr class="border-subtle my-2"/>
              <div class="text-xs text-muted">${jeHtml}</div>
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
              <p class="mb-1">Category: <strong>${bgt.category}</strong></p>
              <p class="mb-1">Allocated limit: <strong>$${bgt.limit || bgt.allocated}</strong></p>
              <p class="mb-1">Period: <strong>${bgt.period || '2026-08'}</strong> (${bgt.periodType || 'monthly'})</p>
              <p class="mb-1">Rollover Policy: <strong>${bgt.rolloverPolicy || 'none'}</strong></p>
              <div class="mt-3">
                <button type="button" class="btn btn-secondary btn-xs" data-action="open-historical-budget">View Historical Comparisons</button>
              </div>
            </div>
          `);
        }
      },

      'open-historical-budget': () => {
        BudgetsFeature.openHistoricalComparisonModal();
      },

      'filter-budget': () => {
        BudgetsFeature.render();
      },

      'budget-period-select': (el) => {
        if (el && el.value) {
          BudgetsFeature.onPeriodChange(el.value);
        } else {
          BudgetsFeature.render();
        }
        Toast.show({ type: 'info', title: 'Period Selected', message: 'Loaded active budget snapshot.' });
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

      'edit-goal': (el) => {
        const id = el.getAttribute('data-id');
        if (id) GoalsFeature.openEditModal(id);
        else GoalsFeature.openCreateModal();
      },

      'view-goal-contributions': (el) => {
        const id = el.getAttribute('data-id');
        if (id) GoalsFeature.openContributionHistoryModal(id);
      },

      'toggle-goal-status': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.toggleGoalStatusAsync(id);
        Toast.show(res && res.success
          ? { type: 'info', title: 'Goal Status Updated', message: `Goal is now ${res.status || 'updated'}.` }
          : { type: 'error', title: 'Update Failed', message: res?.error || 'Could not update goal status.' });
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

      'switch-accounting-tab': (el) => {
        const tab = el.getAttribute('data-tab') || 'reconciliation';
        AccountsFeature.setAccountingTab(tab);
        document.querySelectorAll('[data-action="switch-accounting-tab"]').forEach(b => b.classList.remove('active'));
        el.classList.add('active');
      },

      'run-reconciliation': async () => {
        const res = await store.runReconciliationAsync();
        const report = res.report;
        AccountsFeature.render();
        Toast.show(report?.overallStatus === 'PASSED'
          ? { type: 'success', title: 'Reconciliation Passed', message: `All ${report.summary.matchedAccounts} account(s) matched double-entry ledger.` }
          : { type: 'warning', title: 'Discrepancy Detected', message: `Found ${report?.summary?.accountDiscrepancies || 0} discrepancy(ies) or invariant warning(s).` });
      },

      'toggle-derived-balances': async () => {
        const enabled = store.getState().accountingConfig?.derivedBalancesEnabled === true;
        if (enabled) {
          const rev = await store.deactivateDerivedBalancesAsync();
          AccountsFeature.render();
          Toast.show(rev.success
            ? { type: 'info', title: 'Shadow Mode Active', message: 'Reverted to Stage 1 stored account balances.' }
            : { type: 'error', title: 'Revert Failed', message: rev.error || 'Could not update stage config.' });
        } else {
          const res = await store.activateDerivedBalancesAsync();
          AccountsFeature.render();
          Toast.show(res.success
            ? { type: 'success', title: 'Stage 3 Activated', message: 'Account balances are now dynamically derived from the general ledger.' }
            : { type: 'error', title: 'Activation Blocked', message: res.error || 'Reconciliation must pass before activating Stage 3.' });
        }
      },

      'reverse-journal-entry': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.reverseJournalEntryAsync(id, 'Manual ledger reversal from Accounts UI');
        if (res.success) store.runReconciliation();
        AccountsFeature.render();
        Toast.show(res.success
          ? { type: 'warning', title: 'Reversal Posted', message: `Posted reversal ${res.reversalEntry?.id || ''}.` }
          : { type: 'error', title: 'Reversal Rejected', message: res.error || 'Could not reverse journal entry.' });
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

      'execute-recurring-occurrence': async (el) => {
        const id = el.getAttribute('data-id');
        const date = el.getAttribute('data-date');
        if (!id || !date) return;
        el.disabled = true;
        try {
          const { RecurringExecutionEngine } = await import('../features/recurring-execution.js');
          const res = await RecurringExecutionEngine.executeOccurrence(id, date);
          if (res.success) {
            if (typeof store.hydrateFromIndexedDB === 'function') await store.hydrateFromIndexedDB();
            Toast.show({ type: 'success', title: 'Occurrence Executed', message: `Committed transaction for ${date}. Next: ${res.nextDate}` });
          } else {
            Toast.show({ type: 'error', title: 'Execution Failed', message: res.error || 'Could not execute occurrence.' });
          }
        } finally {
          el.disabled = false;
        }
      },

      'cancel-recurring': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const res = await store.editRecurringAsync(id, { status: 'cancelled' });
        Toast.show(res && res.success
          ? { type: 'warning', title: 'Schedule Cancelled', message: 'Recurring schedule cancelled in IndexedDB.' }
          : { type: 'error', title: 'Cancel Failed', message: res?.error || 'Could not cancel recurring schedule.' });
      },

      // Liabilities Feature Actions
      'add-liability': () => {
        LiabilitiesFeature.openAddModal();
      },
      'record-liability-payment': (el) => {
        const id = el.getAttribute('data-id');
        if (id) LiabilitiesFeature.openPaymentModal(id);
      },
      'view-liability-history': (el) => {
        const id = el.getAttribute('data-id');
        if (id) LiabilitiesFeature.openHistoryModal(id);
      },
      'settle-liability': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { LiabilityEngine } = await import('../features/liabilities/liability-engine.js');
        const res = await LiabilityEngine.updateStatus(id, 'settled');
        if (res.success) {
          await LiabilitiesFeature.refresh();
          Toast.show({ type: 'success', title: 'Liability Settled', message: 'Liability marked as settled.' });
        }
      },
      'archive-liability': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { LiabilityEngine } = await import('../features/liabilities/liability-engine.js');
        const res = await LiabilityEngine.updateStatus(id, 'archived');
        if (res.success) {
          await LiabilitiesFeature.refresh();
          Toast.show({ type: 'info', title: 'Liability Archived', message: 'Liability archived without deleting history.' });
        }
      },

      // EMI Feature Actions
      'create-emi-schedule': () => {
        EmiFeature.openCreateModal();
      },
      'record-emi-payment': (el) => {
        const id = el.getAttribute('data-id');
        if (id) EmiFeature.openPaymentModal(id);
      },
      'view-emi-detail': (el) => {
        const id = el.getAttribute('data-id');
        if (id) EmiFeature.openDetailModal(id);
      },
      'pause-emi': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { EmiEngine } = await import('../features/emi/emi-engine.js');
        const res = await EmiEngine.updateScheduleStatus(id, 'paused');
        if (res.success) { await EmiFeature.refresh(); Toast.show({ type: 'info', title: 'EMI Paused', message: 'EMI schedule paused.' }); }
      },
      'resume-emi': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { EmiEngine } = await import('../features/emi/emi-engine.js');
        const res = await EmiEngine.updateScheduleStatus(id, 'active');
        if (res.success) { await EmiFeature.refresh(); Toast.show({ type: 'success', title: 'EMI Resumed', message: 'EMI schedule resumed.' }); }
      },
      'cancel-emi': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { EmiEngine } = await import('../features/emi/emi-engine.js');
        const res = await EmiEngine.updateScheduleStatus(id, 'cancelled');
        if (res.success) { await EmiFeature.refresh(); Toast.show({ type: 'warning', title: 'EMI Cancelled', message: 'EMI schedule cancelled; payment history preserved.' }); }
      },

      // Investments & Net Worth Actions
      'add-investment': () => {
        InvestmentsFeature.openAddModal();
      },
      'update-investment-valuation': (el) => {
        const id = el.getAttribute('data-id');
        if (id) InvestmentsFeature.openValuationModal(id);
      },
      'close-investment': async (el) => {
        const id = el.getAttribute('data-id');
        if (!id) return;
        const { InvestmentEngine } = await import('../features/investments/investment-engine.js');
        const res = await InvestmentEngine.closeInvestment(id);
        if (res.success) { await InvestmentsFeature.refresh(); Toast.show({ type: 'info', title: 'Investment Closed', message: 'Investment closed without deleting history.' }); }
      },
      'add-other-asset': () => {
        NetWorthFeature.openAddAssetModal();
      },
      'capture-nw-snapshot': async () => {
        const { NetWorthEngine } = await import('../features/networth/net-worth-engine.js');
        const state = store.getState();
        const res = await NetWorthEngine.captureSnapshot({
          currency: state.settings?.currency || 'USD',
          accounts: state.accounts || []
        });
        if (res.success) {
          await NetWorthFeature.refresh();
          Toast.show({ type: 'success', title: 'Snapshot Captured', message: `Net worth snapshot saved for ${res.snapshot.snapshotDate}.` });
        } else {
          Toast.show({ type: 'warning', title: 'Snapshot Skipped', message: res.error });
        }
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

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => app.init());
  } else {
    app.init();
  }
}
