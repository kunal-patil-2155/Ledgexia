/**
 * Ledgexia Central Application State Management Engine
 * Single Source of Truth for Reactive State and Telemetry.
 * Implements durable asynchronous persistence contract with optimistic UI,
 * unified failure rollback, discrete entity mutations, and relational integrity.
 */

import { CONFIG } from './config.js';
import { storage } from '../data/storage.js';
import { idbEngine } from '../data/indexeddb.js';
import { crossTab } from '../data/cross-tab.js';
import { toMinorUnits, fromMinorUnits, normalizeCurrency } from '../accounting/minor-units.js';
import {
  buildCoaAccountForLedgerAccount,
  syncChartOfAccounts,
  upsertCoaAccounts
} from '../accounting/chart-of-accounts.js';
import {
  backfillWorkspaceAccounting,
  computeLedgerBalancesMinor,
  computeTrialBalance,
  createEntryForTransaction,
  createEquityOffsetEntry,
  createGoalContributionJournalEntry,
  createReversalEntry,
  findActiveEntryForTransaction,
  getJournalDerivedAccountBalance,
  resolveTransactionAccount,
  validateAndCreateJournalEntry
} from '../accounting/journal-engine.js';
import { reconcileWorkspace } from '../accounting/reconciliation.js';
import { RulesEngine } from '../features/rules/rules-engine.js';
import { ReviewManager } from '../features/transactions/review-manager.js';

export class Store {
  constructor() {
    this.state = {
      user: {
        name: 'Alex Mercer',
        role: 'Premium Member',
        avatar: 'LX',
        email: 'alex.mercer@example.com',
        tier: 'Platinum Member',
        currency: 'USD',
        lastLogin: new Date().toISOString()
      },
      accounts: [
        { id: 'acc_1', name: 'Primary Checking', type: 'checking', balance: 14250.00, accountNumber: '•••• 4821', institution: 'Chase Bank', isPrimary: true },
        { id: 'acc_2', name: 'High-Yield Savings', type: 'savings', balance: 28400.50, accountNumber: '•••• 9104', institution: 'Marcus Goldman Sachs', isPrimary: false },
        { id: 'acc_3', name: 'Emergency Vault', type: 'savings', balance: 12500.00, accountNumber: '•••• 3312', institution: 'Treasury Direct', isPrimary: false },
        { id: 'acc_4', name: 'Investment Portfolio', type: 'investment', balance: 45200.75, accountNumber: '•••• 7720', institution: 'Vanguard', isPrimary: false },
        { id: 'acc_5', name: 'Sapphire Reserve Card', type: 'credit', balance: 1840.25, accountNumber: '•••• 6632', institution: 'Chase Bank', isPrimary: false }
      ],
      recurring: [
        { id: 'rec_netflix', name: 'Netflix Premium 4K', category: 'Entertainment', amount: 22.99, frequency: 'monthly', nextDate: '2026-08-18', accountId: 'acc_1', type: 'subscription', status: 'active' },
        { id: 'rec_spotify', name: 'Spotify Family Plan', category: 'Entertainment', amount: 16.99, frequency: 'monthly', nextDate: '2026-08-22', accountId: 'acc_1', type: 'subscription', status: 'active' },
        { id: 'rec_equinix', name: 'Equinix Cloud Hosting', category: 'Infrastructure', amount: 289.50, frequency: 'monthly', nextDate: '2026-09-10', accountId: 'acc_1', type: 'bill', status: 'active' },
        { id: 'rec_water', name: 'Metropolitan Water Utility', category: 'Utilities', amount: 65.40, frequency: 'monthly', nextDate: '2026-09-08', accountId: 'acc_1', type: 'bill', status: 'active' },
        { id: 'rec_gym', name: 'Equinox Athletic Club', category: 'Health & Fitness', amount: 260.00, frequency: 'monthly', nextDate: '2026-09-01', accountId: 'acc_1', type: 'subscription', status: 'active' }
      ],
      transactions: [
        { id: 'tx_1001', date: '2026-08-11', description: 'Stripe Recurring Payout', category: 'Income', amount: 4250.00, type: 'income', account: 'Primary Checking', status: 'cleared' },
        { id: 'tx_1002', date: '2026-08-10', description: 'Equinix Cloud Hosting', category: 'Infrastructure', amount: 289.50, type: 'expense', account: 'Primary Checking', status: 'cleared' },
        { id: 'tx_1003', date: '2026-08-09', description: 'Whole Foods Market', category: 'Groceries', amount: 142.18, type: 'expense', account: 'Primary Checking', status: 'cleared' },
        { id: 'tx_1004', date: '2026-08-08', description: 'Metropolitan Water Utility', category: 'Utilities', amount: 65.40, type: 'expense', account: 'Primary Checking', status: 'cleared' },
        { id: 'tx_1005', date: '2026-08-05', description: 'Github Pro Subscription', category: 'Subscriptions', amount: 21.00, type: 'expense', account: 'Primary Checking', status: 'cleared' }
      ],
      budgets: [
        { id: 'bgt_housing', category: 'Housing & Rent', allocated: 2500.00, limit: 2500.00, spent: 2450.00, period: '2026-08' },
        { id: 'bgt_groceries', category: 'Groceries', allocated: 800.00, limit: 800.00, spent: 482.30, period: '2026-08' },
        { id: 'bgt_dining', category: 'Dining & Social', allocated: 500.00, limit: 500.00, spent: 310.40, period: '2026-08' },
        { id: 'bgt_tech', category: 'Software & Hardware', allocated: 400.00, limit: 400.00, spent: 310.50, period: '2026-08' }
      ],
      goals: [
        { id: 'gol_emergency', title: '6-Month Emergency Vault', targetAmount: 50000.00, currentAmount: 48920.50, targetDate: '2026-12-31', category: 'Emergency Fund' },
        { id: 'gol_real_estate', title: 'Property Down Payment', targetAmount: 120000.00, currentAmount: 64500.00, targetDate: '2027-06-30', category: 'Real Estate' }
      ],
      notifications: [],
      settings: {
        currency: 'USD',
        theme: 'dark',
        biometricAuth: true,
        notificationThreshold: 80,
        privacyMode: false,
        compactView: false,
        animations: true
      },
      ui: {
        activeRoute: 'dashboard',
        sidebarCollapsed: false,
        activeModal: null,
        isSearchOpen: false,
        selectedPeriod: '30d',
        chartMode: 'bar',
        quickActionActive: false
      },
      chartOfAccounts: [],
      journalEntries: [],
      reconciliations: [],
      reconciliationReport: null,
      rules: [],
      accountingConfig: {
        ...CONFIG.ACCOUNTING
      }
    };

    const seedLedger = backfillWorkspaceAccounting({
      accounts: this.state.accounts,
      transactions: this.state.transactions,
      settings: this.state.settings
    });
    this.state.chartOfAccounts = seedLedger.chartOfAccounts;
    this.state.journalEntries = seedLedger.journalEntries;

    this.listeners = new Set();
    this.pendingPersistence = null;
    this.persistenceStatus = 'SAVED'; // 'SAVED' | 'PENDING' | 'ERROR'
    this._mutationSeq = 0;
    this._persistenceChain = Promise.resolve();
    this._pendingOps = [];
    this._exclusiveStateLock = false;
    this.crossTab = crossTab;
  }

  /**
   * Refresh in-memory state from authoritative IndexedDB (e.g. after remote tab commit).
   */
  async refreshFromIndexedDB() {
    if (!idbEngine.isAvailable() || this._pendingOps.length > 0 || this._exclusiveStateLock) {
      return { refreshed: false, reason: 'busy_or_unavailable' };
    }
    try {
      const db = await idbEngine.open();
      const safeAll = (name) => db.objectStoreNames.contains(name) ? idbEngine.getAll(name) : Promise.resolve([]);
      const [accounts, transactions, budgets, goals, recurring, chartOfAccounts, journalEntries, reconciliations, rules, verMeta] = await Promise.all([
        idbEngine.getAll('accounts'),
        idbEngine.getAll('transactions'),
        idbEngine.getAll('budgets'),
        idbEngine.getAll('goals'),
        idbEngine.getAll('recurring'),
        safeAll('chart_of_accounts'),
        safeAll('journal_entries'),
        safeAll('reconciliations'),
        safeAll('rules'),
        idbEngine.get('meta', 'workspace_version')
      ]);
      const ver = verMeta && typeof verMeta.version === 'number' ? verMeta.version : 0;
      crossTab.setKnownVersion(ver);
      await this.setState({
        accounts,
        transactions,
        budgets,
        goals,
        recurring,
        chartOfAccounts,
        journalEntries,
        reconciliations,
        rules: Array.isArray(rules) ? rules : []
      }, false);
      return { refreshed: true, version: ver };
    } catch (err) {
      console.warn('[Store] refreshFromIndexedDB failed:', err?.message || err);
      return { refreshed: false, error: err?.message || 'Refresh failed' };
    }
  }

  /**
   * Returns whether the in-memory state is confirmed durably persisted to IndexedDB
   */
  isDurable() {
    return this.persistenceStatus === 'SAVED';
  }

  /**
   * Await any in-flight persistence transactions to guarantee durability
   * @returns {Promise<boolean>}
   */
  async waitForPersistence() {
    if (this.pendingPersistence) {
      try {
        await this.pendingPersistence;
      } catch {}
    }
    return this.persistenceStatus === 'SAVED';
  }

  /**
   * Return snapshot of current state
   */
  getState() {
    return this.state;
  }

  /**
   * Update partial state with optimistic UI render, followed by durable persistence.
   * If persistence fails, automatically rolls back in-memory state and notifies subscribers.
   * @param {Object} partialState
   * @param {boolean} persist
   * @returns {Promise<{success: boolean, state?: Object, error?: string}>}
   */
  setState(partialState, persist = true) {
    if (!partialState || typeof partialState !== 'object') {
      return Promise.resolve({ success: false, error: 'Invalid state payload' });
    }

    const entityKeys = ['accounts', 'transactions', 'budgets', 'goals', 'recurring'];
    const hasEntityKeys = entityKeys.some(k => Object.prototype.hasOwnProperty.call(partialState, k));

    if (!persist) {
      let nextChartOfAccounts = this.state.chartOfAccounts;
      let nextJournalEntries = this.state.journalEntries;
      if (hasEntityKeys) {
        if (Array.isArray(partialState.chartOfAccounts) && Array.isArray(partialState.journalEntries)) {
          nextChartOfAccounts = syncChartOfAccounts(
            partialState.accounts || this.state.accounts,
            partialState.chartOfAccounts,
            partialState.settings?.currency || this.state.settings?.currency || 'USD'
          );
          nextJournalEntries = partialState.journalEntries;
        } else {
          const rebuilt = backfillWorkspaceAccounting({
            accounts: partialState.accounts !== undefined ? partialState.accounts : this.state.accounts,
            transactions: partialState.transactions !== undefined ? partialState.transactions : this.state.transactions,
            settings: { ...this.state.settings, ...(partialState.settings || {}) }
          });
          nextChartOfAccounts = rebuilt.chartOfAccounts;
          nextJournalEntries = rebuilt.journalEntries;
        }
      }

      this.state = {
        ...this.state,
        ...partialState,
        chartOfAccounts: nextChartOfAccounts,
        journalEntries: nextJournalEntries,
        accountingConfig: partialState.accountingConfig
          ? { ...this.state.accountingConfig, ...partialState.accountingConfig }
          : this.state.accountingConfig,
        user: { ...this.state.user, ...(partialState.user || {}) },
        ui: { ...this.state.ui, ...(partialState.ui || {}) },
        settings: { ...this.state.settings, ...(partialState.settings || {}) }
      };
      this.notify();
      return Promise.resolve({ success: true, state: this.state });
    }

    if (this._exclusiveStateLock) {
      return Promise.resolve({
        success: false,
        error: 'Operation rejected: workspace state replacement is already in progress'
      });
    }

    if (hasEntityKeys) {
      if (this._pendingOps.length > 0) {
        return Promise.resolve({
          success: false,
          error: 'Operation rejected: cannot replace workspace collections while durable mutations are pending'
        });
      }

      const prevState = { ...this.state };
      this._mutationSeq++;
      this._exclusiveStateLock = true;

      const mergedSettings = { ...this.state.settings, ...(partialState.settings || {}) };
      const rebuiltLedger = (Array.isArray(partialState.chartOfAccounts) && Array.isArray(partialState.journalEntries))
        ? {
            chartOfAccounts: syncChartOfAccounts(
              partialState.accounts !== undefined ? partialState.accounts : this.state.accounts,
              partialState.chartOfAccounts,
              mergedSettings.currency || 'USD'
            ),
            journalEntries: partialState.journalEntries
          }
        : backfillWorkspaceAccounting({
            accounts: partialState.accounts !== undefined ? partialState.accounts : this.state.accounts,
            transactions: partialState.transactions !== undefined ? partialState.transactions : this.state.transactions,
            settings: mergedSettings
          });

      this.state = {
        ...this.state,
        ...partialState,
        chartOfAccounts: rebuiltLedger.chartOfAccounts,
        journalEntries: rebuiltLedger.journalEntries,
        user: { ...this.state.user, ...(partialState.user || {}) },
        ui: { ...this.state.ui, ...(partialState.ui || {}) },
        settings: mergedSettings
      };
      this.notify();
      this.persistenceStatus = 'PENDING';

      const runExclusive = async () => {
        this.persistenceStatus = 'PENDING';
        try {
          const result = await crossTab.withWriteLock('workspace', () => this.persist());
          if (result && result.success !== false) {
            const nextVer = await crossTab.bumpAuthoritativeVersion('workspace');
            crossTab.broadcastCommit('workspace', nextVer, 'setState');
            this._exclusiveStateLock = false;
            this.persistenceStatus = 'SAVED';
            this.notify();
            return { success: true, state: this.state };
          }
          const errMsg = result?.error || 'Database write failed';
          this.state = prevState;
          this._exclusiveStateLock = false;
          this.persistenceStatus = 'ERROR';
          this.addNotification({
            title: 'Persistence Failed',
            message: `Workspace update could NOT be saved to the database: ${errMsg}. Reverted.`,
            type: 'error',
            durability: 'failed'
          });
          storage.syncLocalCache(this.state);
          return { success: false, error: errMsg };
        } catch (err) {
          this.state = prevState;
          this._exclusiveStateLock = false;
          this.persistenceStatus = 'ERROR';
          this.addNotification({
            title: 'Persistence Failed',
            message: `Workspace write error: ${err.message}. Reverted.`,
            type: 'error',
            durability: 'failed'
          });
          storage.syncLocalCache(this.state);
          return { success: false, error: err.message };
        }
      };

      const p = this._persistenceChain.then(runExclusive, runExclusive);
      this._persistenceChain = p;
      this.pendingPersistence = p;
      return p;
    }

    // Non-entity metadata setState (e.g., settings/user/ui): supported concurrently with entity mutations
    const metaPatch = {};
    const prevMeta = {};
    for (const section of ['user', 'settings', 'ui']) {
      if (partialState[section] && typeof partialState[section] === 'object') {
        metaPatch[section] = {};
        prevMeta[section] = {};
        for (const [k, v] of Object.entries(partialState[section])) {
          prevMeta[section][k] = this.state[section] ? this.state[section][k] : undefined;
          metaPatch[section][k] = v;
        }
      }
    }
    const extraPrev = {};
    const extraPatch = {};
    for (const [k, v] of Object.entries(partialState)) {
      if (k !== 'user' && k !== 'settings' && k !== 'ui') {
        extraPrev[k] = this.state[k];
        extraPatch[k] = v;
      }
    }

    const prevState = { ...this.state };
    this.state = {
      ...this.state,
      ...extraPatch,
      user: { ...this.state.user, ...(partialState.user || {}) },
      ui: { ...this.state.ui, ...(partialState.ui || {}) },
      settings: { ...this.state.settings, ...(partialState.settings || {}) }
    };
    this.notify();

    const opEntry = {
      entityStore: '__meta__',
      entityId: 'workspace_meta',
      opType: 'meta',
      metaPatch,
      prevMeta,
      extraPatch,
      prevExtra: extraPrev
    };

    return this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Preferences...',
      pendingMessage: 'Persisting workspace settings...',
      committedTitle: 'Preferences Saved',
      committedMessage: 'Workspace preferences committed.',
      committedType: 'info',
      failureMessage: 'Workspace preferences could NOT be saved',
      rollbackUpdater: (cur) => this._rollbackMetaFields(cur, opEntry),
      persistCall: () => {
        const metaRecord = this._buildMetaRecordForPersist(opEntry);
        return storage.persistEntityMutation('app_cache', {
          key: 'workspace_meta',
          ...metaRecord
        });
      }
    });
  }

  persist() {
    return storage.persistState({
      user: this.state.user,
      accounts: this.state.accounts,
      transactions: this.state.transactions,
      budgets: this.state.budgets,
      goals: this.state.goals,
      recurring: this.state.recurring,
      chartOfAccounts: this.state.chartOfAccounts,
      journalEntries: this.state.journalEntries,
      notifications: this.state.notifications,
      settings: this.state.settings
    });
  }

  _makeAuditEvent(action, details = {}) {
    return {
      eventId: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      action,
      ...details
    };
  }

  _buildLedgerRelatedRecords({ coaRecords = [], entries = [], postings = [], auditEvents = [] } = {}) {
    const records = [];
    for (const coa of coaRecords) {
      if (coa && coa.id) records.push({ store: 'chart_of_accounts', record: coa });
    }
    for (const je of entries) {
      if (je && je.id) records.push({ store: 'journal_entries', record: je });
    }
    for (const jp of postings) {
      if (jp && jp.id) records.push({ store: 'journal_postings', record: jp });
    }
    for (const aud of auditEvents) {
      if (aud && aud.eventId) records.push({ store: 'audit_events', record: aud });
    }
    return records;
  }

  _buildCoaRelatedForAccount(accountId, currentOp, fallbackCurrency) {
    const accSnapshot = this._buildEntityForPersist('accounts', accountId, currentOp);
    if (!accSnapshot) return null;
    const coaRec = buildCoaAccountForLedgerAccount(accSnapshot, fallbackCurrency);
    return { store: 'chart_of_accounts', record: coaRec };
  }

  getAccountDisplayBalance(acc) {
    if (!acc) return 0;
    if (this.state.accountingConfig?.derivedBalancesEnabled === true) {
      return getJournalDerivedAccountBalance(
        acc,
        this.state.journalEntries || [],
        this.state.chartOfAccounts || [],
        this.state.settings?.currency || 'USD'
      );
    }
    return parseFloat(acc.balance) || 0;
  }

  runReconciliation() {
    const report = reconcileWorkspace(this.state);
    this.state = {
      ...this.state,
      reconciliationReport: report
    };
    this.notify();
    return report;
  }

  async runReconciliationAsync() {
    const report = this.runReconciliation();
    const reconciliations = [report, ...(this.state.reconciliations || [])].slice(0, 20);
    this.state = { ...this.state, reconciliations };
    const persistRes = await storage.putEntity('reconciliations', report);
    if (!persistRes || persistRes.success === false) {
      return { success: false, error: persistRes?.error || 'Failed to save reconciliation report', report };
    }
    return { success: true, report };
  }

  async activateDerivedBalancesAsync() {
    const report = this.runReconciliation();
    if (!report.safeToActivateStage3) {
      return {
        success: false,
        error: `Cannot activate Stage 3 derived balances: reconciliation status is "${report.overallStatus}" with ${report.summary.accountDiscrepancies} discrepancy(ies).`,
        report
      };
    }

    const approvedAt = new Date().toISOString();
    const nextConfig = {
      stage: 3,
      dualWriteEnabled: true,
      derivedBalancesEnabled: true,
      derivedBalancesApprovedAt: approvedAt,
      reconciliationReportId: report.id
    };

    const metaRes = await storage.putEntity('meta', {
      key: 'accounting_config',
      value: nextConfig,
      updatedAt: approvedAt
    });
    if (!metaRes || metaRes.success === false) {
      return { success: false, error: metaRes?.error || 'Failed to persist Stage 3 activation configuration', report };
    }

    this.state = {
      ...this.state,
      accountingConfig: nextConfig,
      reconciliations: [report, ...(this.state.reconciliations || [])].slice(0, 20)
    };
    await storage.putEntity('reconciliations', report);
    this.notify();
    return { success: true, config: nextConfig, report };
  }

  async deactivateDerivedBalancesAsync() {
    const revertedAt = new Date().toISOString();
    const nextConfig = {
      stage: 1,
      dualWriteEnabled: true,
      derivedBalancesEnabled: false,
      derivedBalancesApprovedAt: null,
      revertedAt
    };

    const metaRes = await storage.putEntity('meta', {
      key: 'accounting_config',
      value: nextConfig,
      updatedAt: revertedAt
    });
    if (!metaRes || metaRes.success === false) {
      return { success: false, error: metaRes?.error || 'Failed to revert accounting configuration' };
    }

    this.state = { ...this.state, accountingConfig: nextConfig };
    this.notify();
    return { success: true, config: nextConfig };
  }

  getTrialBalance() {
    return computeTrialBalance(this.state.journalEntries || [], this.state.chartOfAccounts || []);
  }

  async postJournalEntryAsync(params) {
    if (this._exclusiveStateLock) {
      return { success: false, error: 'Workspace state replacement is currently in progress' };
    }

    let created;
    try {
      created = validateAndCreateJournalEntry(
        {
          ...params,
          currency: normalizeCurrency(params?.currency || this.state.settings?.currency || 'USD')
        },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
    } catch (err) {
      return { success: false, error: err.message };
    }

    const prevState = { ...this.state };
    const journalEntries = [...(this.state.journalEntries || []), created.entry];
    this.state = { ...this.state, journalEntries };

    const opEntry = { entityStore: 'journal_entries', entityId: created.entry.id, opType: 'add' };
    const auditEvent = this._makeAuditEvent('JOURNAL_ENTRY_POSTED', {
      journalEntryId: created.entry.id,
      entryType: created.entry.entryType,
      totalDebitMinor: created.entry.totalDebitMinor,
      totalCreditMinor: created.entry.totalCreditMinor,
      currency: created.entry.currency
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      postings: created.postings,
      auditEvents: [auditEvent]
    });

    const saveRes = await this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Posting Journal Entry...',
      pendingMessage: `Recording ${created.entry.description}...`,
      committedTitle: 'Journal Entry Posted',
      committedMessage: `Committed balanced journal entry ${created.entry.id}.`,
      committedType: 'info',
      failureMessage: `Journal entry "${created.entry.description}" could NOT be saved`,
      resultKey: 'journalEntry',
      resultRecord: created.entry,
      rollbackUpdater: (cur) => ({
        ...cur,
        journalEntries: (cur.journalEntries || []).filter(e => e.id !== created.entry.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'journal_entries',
        created.entry,
        ledgerRelated
      )
    });

    return { ...saveRes, entry: saveRes.success ? created.entry : undefined };
  }

  async reverseJournalEntryAsync(entryId, reason = 'Manual accounting reversal') {
    if (this._exclusiveStateLock) {
      return { success: false, error: 'Workspace state replacement is currently in progress' };
    }

    const original = (this.state.journalEntries || []).find(e => e && e.id === entryId);
    if (!original) {
      return { success: false, error: `Journal entry "${entryId}" not found` };
    }

    const conflict = this._checkLifecycleConflict('journal_entries', entryId, 'reverse');
    if (conflict) {
      return { success: false, error: conflict };
    }

    let revCreated;
    try {
      revCreated = createReversalEntry(
        original,
        reason,
        { source: 'reverseJournalEntryAsync' },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
    } catch (err) {
      return { success: false, error: err.message };
    }

    const prevState = { ...this.state };
    const journalEntries = [...(this.state.journalEntries || []), revCreated.entry];
    this.state = { ...this.state, journalEntries };

    const opEntry = { entityStore: 'journal_entries', entityId: entryId, opType: 'edit' };
    const auditEvent = this._makeAuditEvent('JOURNAL_REVERSAL_POSTED', {
      originalEntryId: entryId,
      reversalEntryId: revCreated.entry.id,
      reason
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      postings: revCreated.postings,
      auditEvents: [auditEvent]
    });

    const saveRes = await this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Posting Reversal Entry...',
      pendingMessage: `Reversing journal entry ${entryId}...`,
      committedTitle: 'Journal Reversal Committed',
      committedMessage: `Posted reversal ${revCreated.entry.id} for ${entryId}.`,
      committedType: 'warning',
      failureMessage: `Reversal for journal entry "${entryId}" could NOT be saved`,
      resultKey: 'reversalEntry',
      resultRecord: revCreated.entry,
      rollbackUpdater: (cur) => ({
        ...cur,
        journalEntries: (cur.journalEntries || []).filter(e => e.id !== revCreated.entry.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'journal_entries',
        revCreated.entry,
        ledgerRelated
      )
    });

    return { ...saveRes, reversalEntry: saveRes.success ? revCreated.entry : undefined };
  }

  getPersistenceHealth() {
    return storage.getPersistenceHealth();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    if (typeof window !== 'undefined' && window.__LEDGEXIA_DEBUG__) {
      console.log(`[Ledgexia Runtime]\nSTATE MUTATION: Store notified ${this.listeners.size} subscribers.\nDOM UPDATE: Reacting to state change...`);
    }
    const stateCopy = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(stateCopy);
      } catch (err) {
        console.error('[Ledgexia Store] Subscriber notification error:', err);
      }
    });
  }

  _computeAccountDeltas(prevAccounts, nextAccounts) {
    const deltas = {};
    for (const acc of nextAccounts) {
      const oldAcc = prevAccounts.find(oa => oa.id === acc.id);
      if (!oldAcc || oldAcc.balance !== acc.balance) {
        deltas[acc.id] = Math.round((acc.balance - (oldAcc ? oldAcc.balance : 0)) * 100) / 100;
      }
    }
    return deltas;
  }

  _applyAccountDeltas(accounts, deltas, direction = 1) {
    if (!deltas || Object.keys(deltas).length === 0) return accounts;
    return accounts.map(acc => {
      if (!Object.prototype.hasOwnProperty.call(deltas, acc.id)) return acc;
      return {
        ...acc,
        balance: Math.round((acc.balance + deltas[acc.id] * direction) * 100) / 100
      };
    });
  }

  _extractPatchAndPrev(oldRecord, patchObj, excludedKeys = []) {
    const excluded = new Set(['id', 'savePromise', ...excludedKeys]);
    const patch = {};
    const prevValues = {};
    for (const [k, v] of Object.entries(patchObj || {})) {
      if (excluded.has(k) || v === undefined) continue;
      patch[k] = v;
      prevValues[k] = oldRecord[k];
    }
    return { patch, prevValues };
  }

  _checkLifecycleConflict(entityStore, entityId, incomingOpType) {
    if (this._exclusiveStateLock) {
      return 'Workspace state replacement is currently in progress';
    }
    if (typeof indexedDB === 'undefined' || indexedDB === null) {
      return null;
    }
    for (const op of this._pendingOps) {
      if (entityStore === 'accounts' && incomingOpType === 'delete') {
        if (op.deltas && Object.prototype.hasOwnProperty.call(op.deltas, entityId)) {
          return 'Cannot delete account while a transaction or balance change referencing it is pending';
        }
      }
      if (op.entityStore === entityStore && op.entityId === entityId) {
        if (op.opType === 'add' || op.opType === 'delete' || incomingOpType === 'delete') {
          return `Conflicting pending operation (${op.opType}) already in progress for ${entityStore}:${entityId}`;
        }
        if (entityStore === 'transactions' && op.opType === 'edit' && incomingOpType === 'edit') {
          return `Concurrent edits on the same transaction (${entityId}) are disabled while an update is pending`;
        }
      }
    }
    return null;
  }

  _buildEntityForPersist(entityStore, entityId, currentOp) {
    const base = (this.state[entityStore] || []).find(item => item.id === entityId);
    if (!base) return null;
    const record = { ...base };
    const startIdx = this._pendingOps.indexOf(currentOp);
    if (startIdx === -1) return record;

    // Roll back future unsettled operations in reverse chronological order so IDB receives exact committed state
    for (let i = this._pendingOps.length - 1; i > startIdx; i--) {
      const futureOp = this._pendingOps[i];
      if (futureOp.entityStore === entityStore && futureOp.entityId === entityId && futureOp.prevValues) {
        for (const [k, oldVal] of Object.entries(futureOp.prevValues)) {
          if (oldVal === undefined) {
            delete record[k];
          } else {
            record[k] = oldVal;
          }
        }
      }
      if (entityStore === 'accounts' && futureOp.deltas && Object.prototype.hasOwnProperty.call(futureOp.deltas, entityId)) {
        record.balance = Math.round((record.balance - futureOp.deltas[entityId]) * 100) / 100;
      }
      if (entityStore === 'goals' && futureOp.goalDeltas && Object.prototype.hasOwnProperty.call(futureOp.goalDeltas, entityId)) {
        record.currentAmount = Math.round((record.currentAmount - futureOp.goalDeltas[entityId]) * 100) / 100;
      }
    }
    return record;
  }

  _buildRelatedAccounts(accountDeltas, currentOp) {
    return Object.keys(accountDeltas || {})
      .map(accId => {
        const rec = this._buildEntityForPersist('accounts', accId, currentOp);
        return rec ? { store: 'accounts', record: rec } : null;
      })
      .filter(Boolean);
  }

  _rollbackEntityFields(curList, entityStore, entityId, prevValues, currentOp) {
    const curIdx = this._pendingOps.indexOf(currentOp);
    const futureOps = curIdx !== -1 ? this._pendingOps.slice(curIdx + 1) : [];
    const fieldsToRevert = {};

    for (const [k, oldVal] of Object.entries(prevValues || {})) {
      const nextSameKeyOp = futureOps.find(
        op => op.entityStore === entityStore && op.entityId === entityId && op.patch && Object.prototype.hasOwnProperty.call(op.patch, k)
      );
      if (nextSameKeyOp) {
        // Transfer original baseline value to the later queued edit so a second failure reverts cleanly
        nextSameKeyOp.prevValues[k] = oldVal;
      } else {
        fieldsToRevert[k] = oldVal;
      }
    }

    if (Object.keys(fieldsToRevert).length === 0) return curList;

    return (curList || []).map(item => {
      if (item.id !== entityId) return item;
      const updated = { ...item };
      for (const [k, oldVal] of Object.entries(fieldsToRevert)) {
        if (oldVal === undefined) {
          delete updated[k];
        } else {
          updated[k] = oldVal;
        }
      }
      return updated;
    });
  }

  _buildMetaRecordForPersist(currentOp) {
    const snapshot = {
      user: { ...this.state.user },
      settings: { ...this.state.settings },
      ui: { ...this.state.ui }
    };
    const startIdx = this._pendingOps.indexOf(currentOp);
    if (startIdx === -1) return snapshot;

    for (let i = this._pendingOps.length - 1; i > startIdx; i--) {
      const futureOp = this._pendingOps[i];
      if (futureOp.entityStore === '__meta__' && futureOp.prevMeta) {
        for (const section of ['user', 'settings', 'ui']) {
          if (!futureOp.prevMeta[section]) continue;
          for (const [k, oldVal] of Object.entries(futureOp.prevMeta[section])) {
            if (oldVal === undefined) delete snapshot[section][k];
            else snapshot[section][k] = oldVal;
          }
        }
      }
    }
    return snapshot;
  }

  _rollbackMetaFields(cur, currentOp) {
    const curIdx = this._pendingOps.indexOf(currentOp);
    const futureOps = curIdx !== -1 ? this._pendingOps.slice(curIdx + 1) : [];
    const nextState = {
      ...cur,
      user: { ...cur.user },
      settings: { ...cur.settings },
      ui: { ...cur.ui }
    };

    for (const section of ['user', 'settings', 'ui']) {
      const prevSection = currentOp.prevMeta && currentOp.prevMeta[section];
      if (!prevSection) continue;
      for (const [k, oldVal] of Object.entries(prevSection)) {
        const nextSameKeyOp = futureOps.find(
          op => op.entityStore === '__meta__' && op.metaPatch && op.metaPatch[section] && Object.prototype.hasOwnProperty.call(op.metaPatch[section], k)
        );
        if (nextSameKeyOp) {
          nextSameKeyOp.prevMeta[section][k] = oldVal;
        } else if (oldVal === undefined) {
          delete nextState[section][k];
        } else {
          nextState[section][k] = oldVal;
        }
      }
    }

    for (const [k, oldVal] of Object.entries(currentOp.prevExtra || {})) {
      const nextSameKeyOp = futureOps.find(
        op => op.entityStore === '__meta__' && op.extraPatch && Object.prototype.hasOwnProperty.call(op.extraPatch, k)
      );
      if (nextSameKeyOp) {
        nextSameKeyOp.prevExtra[k] = oldVal;
      } else {
        nextState[k] = oldVal;
      }
    }

    return nextState;
  }

  // --- Shared Durable Mutation Executor ---
  _executeDurableMutation({
    prevState,
    opEntry = null,
    pendingTitle,
    pendingMessage,
    committedTitle,
    committedMessage,
    committedType = 'success',
    failureMessage,
    resultKey,
    resultRecord,
    rollbackUpdater,
    pendingDeltaEntry = null,
    persistCall
  }) {
    const effectiveOp = opEntry || (pendingDeltaEntry ? { deltas: pendingDeltaEntry.deltas } : null);

    if (this._exclusiveStateLock) {
      this.state = prevState;
      this.notify();
      return Promise.resolve({
        success: false,
        error: 'Operation rejected: workspace state replacement is currently in progress'
      });
    }

    const seq = ++this._mutationSeq;
    this.persistenceStatus = 'PENDING';
    if (effectiveOp) {
      this._pendingOps.push(effectiveOp);
    }

    // Pending telemetry entry (becomes 'committed' only after IDB transaction completes)
    const notif = this.addNotification({
      title: pendingTitle,
      message: pendingMessage,
      type: 'info',
      durability: 'pending'
    });

    const releaseOp = () => {
      if (!effectiveOp) return;
      const idx = this._pendingOps.indexOf(effectiveOp);
      if (idx !== -1) this._pendingOps.splice(idx, 1);
    };

    const handleFailure = (errMsg) => {
      if (typeof rollbackUpdater === 'function') {
        this.state = rollbackUpdater(this.state);
        releaseOp();
      } else {
        releaseOp();
        this.state = prevState;
      }
      this.persistenceStatus = 'ERROR';
      if (notif) {
        this.state = {
          ...this.state,
          notifications: (this.state.notifications || []).filter(n => n.id !== notif.id)
        };
      }
      this.addNotification({
        title: 'Persistence Failed',
        message: `${failureMessage} (${errMsg}). Reverted in-memory state.`,
        type: 'error',
        durability: 'failed'
      });
      storage.syncLocalCache(this.state);
      return { success: false, error: errMsg };
    };

    const run = async () => {
      this.persistenceStatus = 'PENDING';
      try {
        const domain = effectiveOp?.entityStore || 'workspace';
        const outcome = await crossTab.withWriteLock(domain, async () => {
          const authVer = await crossTab.readAuthoritativeVersion();
          if (authVer > crossTab.knownVersion) {
            return {
              success: false,
              staleConflict: true,
              error: 'Stale state detected: workspace was modified by another tab'
            };
          }
          const res = await persistCall();
          if (res && res.success !== false) {
            const nextVer = await crossTab.bumpAuthoritativeVersion(domain);
            crossTab.broadcastCommit(domain, nextVer, effectiveOp?.opType || 'mutation');
          }
          return res;
        });

        if (outcome && outcome.staleConflict) {
          const failRes = handleFailure(outcome.error);
          await this.refreshFromIndexedDB();
          return { ...failRes, staleConflict: true };
        }
        const res = outcome;
        if (res && res.success !== false) {
          releaseOp();
          this.persistenceStatus = 'SAVED';
          if (notif) {
            notif.durability = 'committed';
            notif.title = committedTitle;
            notif.message = committedMessage;
            notif.type = committedType;
          }
          this.notify();
          storage.syncLocalCache(this.state);
          const committedOut = (resultKey && resultRecord && effectiveOp?.entityStore && effectiveOp?.entityId && effectiveOp.opType !== 'delete')
            ? (this.state[effectiveOp.entityStore]?.find(item => item.id === effectiveOp.entityId) || resultRecord)
            : resultRecord;
          return resultKey
            ? { success: true, [resultKey]: committedOut }
            : { success: true };
        }
        return handleFailure(res?.error || 'Database write failed');
      } catch (err) {
        return handleFailure(err?.message || 'Database write error');
      }
    };

    const savePromise = this._persistenceChain.then(run, run);
    this._persistenceChain = savePromise;
    this.pendingPersistence = savePromise;
    return savePromise;
  }

  // --- Ledger Calculation Helpers ---
  isLiabilityAccount(account) {
    if (!account) return false;
    return account.type === 'credit' || account.type === 'loan' || account.isAsset === false;
  }

  calculateAccountDelta(account, txType, amount) {
    const isLiability = this.isLiabilityAccount(account);
    const amt = parseFloat(amount) || 0;

    switch (txType) {
      case 'income':
        return isLiability ? -amt : amt;
      case 'expense':
        return isLiability ? amt : -amt;
      case 'refund':
        return isLiability ? -amt : amt;
      default:
        return 0;
    }
  }

  _applyTransactionToAccounts(accounts, tx, direction = 1) {
    const fallbackCurrency = normalizeCurrency(this.state?.settings?.currency || 'USD');
    return accounts.map(acc => {
      const isSource = (acc.id === tx.accountId || acc.name === tx.account || acc.id === tx.account);
      const isDest = (acc.id === tx.destinationAccountId || acc.name === tx.destinationAccount || acc.id === tx.destinationAccount);
      const cur = normalizeCurrency(acc.currency || tx.currency || fallbackCurrency);

      if (tx.type === 'transfer') {
        if (isSource) {
          const base = this.isLiabilityAccount(acc) ? tx.amount : -tx.amount;
          const nextMinor = toMinorUnits(acc.balance, cur) + toMinorUnits(base * direction, cur);
          return { ...acc, balance: fromMinorUnits(nextMinor, cur) };
        }
        if (isDest) {
          const dstAmount = tx.destinationAmount !== undefined && tx.destinationAmount !== null
            ? Number(tx.destinationAmount)
            : (tx.fxRate && Number(tx.fxRate) > 0 ? Number(tx.amount) * Number(tx.fxRate) : Number(tx.amount));
          const base = this.isLiabilityAccount(acc) ? -dstAmount : dstAmount;
          const nextMinor = toMinorUnits(acc.balance, cur) + toMinorUnits(base * direction, cur);
          return { ...acc, balance: fromMinorUnits(nextMinor, cur) };
        }
      } else if (isSource) {
        const delta = this.calculateAccountDelta(acc, tx.type, tx.amount);
        const nextMinor = toMinorUnits(acc.balance, cur) + toMinorUnits(delta * direction, cur);
        return { ...acc, balance: fromMinorUnits(nextMinor, cur) };
      }
      return acc;
    });
  }

  // --- Transactions Actions ---
  addTransaction(tx) {
    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const explicitAccountProvided = Boolean(tx.accountId || tx.account);
    let resolvedSrc = explicitAccountProvided
      ? resolveTransactionAccount(this.state.accounts, tx, false)
      : (this.state.accounts.find(a => a.name === 'Primary Checking') ||
         this.state.accounts.find(a => a.isPrimary) ||
         this.state.accounts[0] ||
         null);

    const candidateTx = {
      id: tx.id || `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      date: tx.date || new Date().toISOString().split('T')[0],
      description: tx.description || 'New Transaction',
      category: tx.category || 'General',
      type: tx.type || 'expense',
      amount: parseFloat(tx.amount) || 0,
      account: resolvedSrc ? resolvedSrc.name : (tx.account || 'Primary Checking'),
      accountId: resolvedSrc ? resolvedSrc.id : (tx.accountId || null),
      destinationAccount: tx.destinationAccount || null,
      destinationAccountId: tx.destinationAccountId || null,
      destinationAmount: tx.destinationAmount !== undefined ? parseFloat(tx.destinationAmount) : undefined,
      fxRate: tx.fxRate !== undefined ? parseFloat(tx.fxRate) : undefined,
      currency: resolvedSrc ? normalizeCurrency(resolvedSrc.currency || fallbackCurrency) : normalizeCurrency(tx.currency || fallbackCurrency),
      status: tx.status || 'cleared',
      reviewStatus: tx.reviewStatus || null,
      flagReason: tx.flagReason || null,
      matchedRuleId: tx.matchedRuleId || null
    };
    if (candidateTx.destinationAmount === undefined) delete candidateTx.destinationAmount;
    if (candidateTx.fxRate === undefined) delete candidateTx.fxRate;

    // Apply Automation Rules
    const ruleEvaluation = RulesEngine.applyRulesToTransaction(candidateTx, this.state.rules || [], {
      overrideManual: Boolean(tx.overrideManual)
    });
    const newTx = ruleEvaluation.patchedTx;

    // Triage / Review Inbox status assignment
    const catLower = String(newTx.category || '').toLowerCase().trim();
    const isUncategorized = !catLower || catLower === 'general' || catLower === 'uncategorized';
    if (!newTx.reviewStatus) {
      if (isUncategorized) {
        newTx.reviewStatus = 'needs_review';
        newTx.flagReason = newTx.flagReason || 'uncategorized';
      } else {
        newTx.reviewStatus = 'approved';
      }
    }

    const conflict = this._checkLifecycleConflict('transactions', newTx.id, 'add');
    if (conflict) {
      return { id: newTx.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    if (!resolvedSrc) {
      const errMsg = `Account not found for transaction "${newTx.description}"`;
      return { id: newTx.id, error: errMsg, savePromise: Promise.resolve({ success: false, error: errMsg }) };
    }

    let jeCreated;
    try {
      jeCreated = createEntryForTransaction(
        newTx,
        this.state.accounts,
        { defaultCurrency: fallbackCurrency, source: 'addTransaction' },
        this.state.journalEntries,
        this.state.chartOfAccounts
      );
    } catch (err) {
      return { id: newTx.id, error: err.message, savePromise: Promise.resolve({ success: false, error: err.message }) };
    }

    const prevState = { ...this.state };
    const transactions = [newTx, ...this.state.transactions];
    const accounts = this._applyTransactionToAccounts(this.state.accounts, newTx, 1);
    const chartOfAccounts = upsertCoaAccounts(this.state.chartOfAccounts, jeCreated.coaAdditions);
    const journalEntries = [...(this.state.journalEntries || []), jeCreated.entry];

    this.state = { ...this.state, transactions, accounts, chartOfAccounts, journalEntries };

    const accountDeltas = this._computeAccountDeltas(prevState.accounts, accounts);
    const auditEvent = this._makeAuditEvent('TRANSACTION_CREATED', {
      transactionId: newTx.id,
      journalEntryId: jeCreated.entry.id,
      txType: newTx.type,
      amount: newTx.amount,
      currency: newTx.currency
    });
    const opEntry = {
      entityStore: 'transactions',
      entityId: newTx.id,
      opType: 'add',
      deltas: accountDeltas,
      addedEntryIds: [jeCreated.entry.id]
    };

    const ledgerRelated = this._buildLedgerRelatedRecords({
      coaRecords: jeCreated.coaAdditions,
      entries: [jeCreated.entry],
      postings: jeCreated.postings,
      auditEvents: [auditEvent]
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Transaction...',
      pendingMessage: `Recording ${newTx.type}: ${newTx.description} ($${newTx.amount.toFixed(2)})`,
      committedTitle: 'Transaction Saved',
      committedMessage: `Committed ${newTx.type}: ${newTx.description} ($${newTx.amount.toFixed(2)})`,
      committedType: 'success',
      failureMessage: `Transaction "${newTx.description}" could NOT be saved to the database`,
      resultKey: 'transaction',
      resultRecord: newTx,
      rollbackUpdater: (cur) => ({
        ...cur,
        transactions: cur.transactions.filter(t => t.id !== newTx.id),
        accounts: this._applyAccountDeltas(cur.accounts, accountDeltas, -1),
        journalEntries: (cur.journalEntries || []).filter(e => e.id !== jeCreated.entry.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        this._buildEntityForPersist('transactions', newTx.id, opEntry) || newTx,
        [...this._buildRelatedAccounts(accountDeltas, opEntry), ...ledgerRelated]
      )
    });

    newTx.savePromise = savePromise;
    return newTx;
  }

  async addTransactionAsync(tx) {
    const newTx = this.addTransaction(tx);
    const saveRes = await newTx.savePromise;
    return { ...newTx, ...saveRes };
  }

  /**
   * Atomically persist a batch of imported transactions in one IndexedDB transaction.
   * @param {Array<Object>} rawRecords
   * @returns {Promise<{success: boolean, count?: number, transactions?: Array, error?: string}>}
   */
  async importTransactionsBatchAsync(rawRecords) {
    if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
      return { success: false, error: 'No records provided for import' };
    }
    if (this._exclusiveStateLock) {
      return { success: false, error: 'Workspace state replacement is currently in progress' };
    }

    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const prevState = { ...this.state };
    const newTxs = rawRecords.map((rawTx, idx) => {
      const candidate = {
        id: rawTx.id || `tx_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        date: rawTx.date || new Date().toISOString().split('T')[0],
        description: rawTx.description || 'Imported Entry',
        category: rawTx.category || 'General',
        type: rawTx.type || 'expense',
        amount: parseFloat(rawTx.amount) || 0,
        account: rawTx.account || 'Primary Checking',
        accountId: rawTx.accountId || null,
        destinationAccount: rawTx.destinationAccount || null,
        destinationAccountId: rawTx.destinationAccountId || null,
        status: rawTx.status || 'cleared',
        reviewStatus: rawTx.reviewStatus || null,
        flagReason: rawTx.flagReason || null,
        matchedRuleId: rawTx.matchedRuleId || null
      };

      const ruleEval = RulesEngine.applyRulesToTransaction(candidate, this.state.rules || []);
      const patched = ruleEval.patchedTx;
      const cat = String(patched.category || '').toLowerCase().trim();
      const isUncat = !cat || cat === 'general' || cat === 'uncategorized';
      if (!patched.reviewStatus) {
        if (isUncat) {
          patched.reviewStatus = 'needs_review';
          patched.flagReason = patched.flagReason || 'uncategorized';
        } else {
          patched.reviewStatus = 'approved';
        }
      }
      return patched;
    });

    let workingCoa = [...(this.state.chartOfAccounts || [])];
    let workingEntries = [...(this.state.journalEntries || [])];
    const createdEntries = [];
    const createdPostings = [];
    const createdCoaMap = new Map();

    for (const tx of newTxs) {
      try {
        const res = createEntryForTransaction(
          tx,
          this.state.accounts,
          { defaultCurrency: fallbackCurrency, source: 'importTransactionsBatchAsync' },
          workingEntries,
          workingCoa
        );
        for (const c of res.coaAdditions) {
          createdCoaMap.set(c.id, c);
        }
        workingCoa = upsertCoaAccounts(workingCoa, res.coaAdditions);
        workingEntries.push(res.entry);
        createdEntries.push(res.entry);
        createdPostings.push(...res.postings);
      } catch (err) {
        return { success: false, error: `Import batch accounting validation failed: ${err.message}`, count: 0 };
      }
    }

    let accounts = this.state.accounts;
    for (const tx of newTxs) {
      accounts = this._applyTransactionToAccounts(accounts, tx, 1);
    }

    const transactions = [...newTxs, ...this.state.transactions];
    this.state = {
      ...this.state,
      transactions,
      accounts,
      chartOfAccounts: workingCoa,
      journalEntries: workingEntries
    };

    const accountDeltas = this._computeAccountDeltas(prevState.accounts, accounts);
    const opEntry = { entityStore: 'transactions', entityId: `batch_${Date.now()}`, opType: 'batch', deltas: accountDeltas };
    const newIds = new Set(newTxs.map(t => t.id));
    const newEntryIds = new Set(createdEntries.map(e => e.id));
    const auditEvent = this._makeAuditEvent('TRANSACTIONS_BATCH_IMPORTED', {
      count: newTxs.length,
      journalEntryIds: Array.from(newEntryIds)
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      coaRecords: Array.from(createdCoaMap.values()),
      entries: createdEntries,
      postings: createdPostings,
      auditEvents: [auditEvent]
    });

    const saveRes = await this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Importing Transactions...',
      pendingMessage: `Persisting ${newTxs.length} imported transactions...`,
      committedTitle: 'CSV Import Committed',
      committedMessage: `Committed ${newTxs.length} transactions to IndexedDB.`,
      committedType: 'success',
      failureMessage: `Import of ${newTxs.length} transactions could NOT be saved`,
      resultKey: 'transactions',
      resultRecord: newTxs,
      rollbackUpdater: (cur) => ({
        ...cur,
        transactions: cur.transactions.filter(t => !newIds.has(t.id)),
        accounts: this._applyAccountDeltas(cur.accounts, accountDeltas, -1),
        journalEntries: (cur.journalEntries || []).filter(e => !newEntryIds.has(e.id))
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        newTxs,
        [...this._buildRelatedAccounts(accountDeltas, opEntry), ...ledgerRelated]
      )
    });

    return {
      ...saveRes,
      count: saveRes.success ? newTxs.length : 0
    };
  }

  editTransaction(id, updatedTx) {
    const oldTx = this.state.transactions.find(tx => tx.id === id);
    if (!oldTx) return false;

    const conflict = this._checkLifecycleConflict('transactions', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const prevState = { ...this.state };

    let accounts = this._applyTransactionToAccounts(this.state.accounts, oldTx, -1);
    const mergedTx = {
      ...oldTx,
      ...updatedTx,
      amount: updatedTx.amount !== undefined ? parseFloat(updatedTx.amount) : oldTx.amount
    };
    accounts = this._applyTransactionToAccounts(accounts, mergedTx, 1);

    // Phase B Reversal + Replacement Journal Protocol
    const newEntries = [];
    const newPostings = [];
    const coaAdded = [];
    let workingEntries = [...(this.state.journalEntries || [])];
    let workingCoa = [...(this.state.chartOfAccounts || [])];

    const activeEntry = findActiveEntryForTransaction(id, workingEntries);
    let reversalCreated = null;
    try {
      if (activeEntry) {
        reversalCreated = createReversalEntry(
          activeEntry,
          `Transaction edited: ${mergedTx.description || oldTx.description}`,
          { source: 'editTransaction' },
          workingEntries,
          workingCoa
        );
        workingEntries.push(reversalCreated.entry);
        newEntries.push(reversalCreated.entry);
        newPostings.push(...reversalCreated.postings);
      }

      const replacementCreated = createEntryForTransaction(
        mergedTx,
        accounts,
        {
          defaultCurrency: fallbackCurrency,
          replacesEntryId: activeEntry ? activeEntry.id : null,
          source: 'editTransaction'
        },
        workingEntries,
        workingCoa
      );
      workingCoa = upsertCoaAccounts(workingCoa, replacementCreated.coaAdditions);
      coaAdded.push(...replacementCreated.coaAdditions);
      workingEntries.push(replacementCreated.entry);
      newEntries.push(replacementCreated.entry);
      newPostings.push(...replacementCreated.postings);
    } catch (err) {
      this._lastConflictError = err.message;
      return false;
    }

    const transactions = this.state.transactions.map(tx => tx.id === id ? mergedTx : tx);
    this.state = {
      ...this.state,
      transactions,
      accounts,
      chartOfAccounts: workingCoa,
      journalEntries: workingEntries
    };

    const accountDeltas = this._computeAccountDeltas(prevState.accounts, accounts);
    const { patch, prevValues } = this._extractPatchAndPrev(oldTx, {
      ...updatedTx,
      amount: mergedTx.amount
    });
    const addedIds = new Set(newEntries.map(e => e.id));
    const opEntry = {
      entityStore: 'transactions',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues,
      deltas: accountDeltas,
      addedEntryIds: Array.from(addedIds)
    };
    const auditEvent = this._makeAuditEvent('TRANSACTION_EDITED', {
      transactionId: id,
      reversedEntryId: activeEntry ? activeEntry.id : null,
      reversalEntryId: reversalCreated ? reversalCreated.entry.id : null,
      replacementEntryId: newEntries[newEntries.length - 1]?.id || null
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      coaRecords: coaAdded,
      entries: newEntries,
      postings: newPostings,
      auditEvents: [auditEvent]
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Transaction...',
      pendingMessage: `Updating record details for ${mergedTx.description || id}.`,
      committedTitle: 'Transaction Updated',
      committedMessage: `Committed changes for ${mergedTx.description || id}.`,
      committedType: 'info',
      failureMessage: `Update for "${mergedTx.description || id}" could NOT be saved`,
      resultKey: 'transaction',
      resultRecord: mergedTx,
      rollbackUpdater: (cur) => ({
        ...cur,
        transactions: this._rollbackEntityFields(cur.transactions, 'transactions', id, prevValues, opEntry),
        accounts: this._applyAccountDeltas(cur.accounts, accountDeltas, -1),
        journalEntries: (cur.journalEntries || []).filter(e => !addedIds.has(e.id))
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        this._buildEntityForPersist('transactions', id, opEntry) || mergedTx,
        [...this._buildRelatedAccounts(accountDeltas, opEntry), ...ledgerRelated]
      )
    });

    mergedTx.savePromise = savePromise;
    return mergedTx;
  }

  async editTransactionAsync(id, updatedTx) {
    const res = this.editTransaction(id, updatedTx);
    if (!res) {
      const err = this._lastConflictError || 'Transaction not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteTransaction(id) {
    const target = this.state.transactions.find(tx => tx.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('transactions', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const transactions = this.state.transactions.filter(tx => tx.id !== id);
    const accounts = this._applyTransactionToAccounts(this.state.accounts, target, -1);

    // Phase B Immutable Reversal Protocol
    const newEntries = [];
    const newPostings = [];
    const activeEntry = findActiveEntryForTransaction(id, this.state.journalEntries || []);
    let revCreated = null;
    if (activeEntry) {
      try {
        revCreated = createReversalEntry(
          activeEntry,
          `Transaction deleted: ${target.id} (${target.description})`,
          { source: 'deleteTransaction' },
          this.state.journalEntries || [],
          this.state.chartOfAccounts || []
        );
        newEntries.push(revCreated.entry);
        newPostings.push(...revCreated.postings);
      } catch (err) {
        this._lastConflictError = err.message;
        return false;
      }
    }

    const journalEntries = revCreated
      ? [...(this.state.journalEntries || []), revCreated.entry]
      : (this.state.journalEntries || []);

    this.state = { ...this.state, transactions, accounts, journalEntries };

    const accountDeltas = this._computeAccountDeltas(prevState.accounts, accounts);
    const opEntry = {
      entityStore: 'transactions',
      entityId: id,
      opType: 'delete',
      deltas: accountDeltas
    };
    const auditEvent = this._makeAuditEvent('TRANSACTION_DELETED_REVERSED', {
      transactionId: id,
      reversedEntryId: activeEntry ? activeEntry.id : null,
      reversalEntryId: revCreated ? revCreated.entry.id : null
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      entries: newEntries,
      postings: newPostings,
      auditEvents: [auditEvent]
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Removing Transaction...',
      pendingMessage: `Removing ${target.description} from ledger...`,
      committedTitle: 'Transaction Removed',
      committedMessage: `Removed ${target.description} from ledger and adjusted account balance.`,
      committedType: 'warning',
      failureMessage: `Removal of transaction "${target.description}" could NOT be saved`,
      rollbackUpdater: (cur) => ({
        ...cur,
        transactions: cur.transactions.some(t => t.id === target.id) ? cur.transactions : [target, ...cur.transactions],
        accounts: this._applyAccountDeltas(cur.accounts, accountDeltas, -1),
        journalEntries: revCreated
          ? (cur.journalEntries || []).filter(e => e.id !== revCreated.entry.id)
          : (cur.journalEntries || [])
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        null,
        [...this._buildRelatedAccounts(accountDeltas, opEntry), ...ledgerRelated],
        [{ store: 'transactions', id }]
      )
    });

    return { id, description: target.description, savePromise };
  }

  async deleteTransactionAsync(id) {
    const res = this.deleteTransaction(id);
    if (!res) {
      const err = this._lastConflictError || 'Transaction not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Accounts Actions ---
  addAccount(acc) {
    const defaultCurrency = normalizeCurrency(acc.currency || this.state.settings?.currency || 'USD');
    const newAcc = {
      id: acc.id || `acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: acc.name || 'New Account',
      type: acc.type || 'checking',
      balance: parseFloat(acc.balance) || 0,
      currency: defaultCurrency,
      active: acc.active !== false,
      accountNumber: acc.accountNumber || (acc.mask ? `•••• ${acc.mask}` : '•••• 0000'),
      institution: acc.institution || acc.name || 'Financial Institution',
      isPrimary: Boolean(acc.isPrimary),
      ...(acc.isAsset !== undefined ? { isAsset: acc.isAsset } : {})
    };

    const conflict = this._checkLifecycleConflict('accounts', newAcc.id, 'add');
    if (conflict) {
      return { id: newAcc.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    const coaAcc = buildCoaAccountForLedgerAccount(newAcc, defaultCurrency);
    const balMinor = toMinorUnits(newAcc.balance, defaultCurrency);
    let openCreated = null;
    if (balMinor !== 0) {
      openCreated = createEquityOffsetEntry(
        newAcc,
        balMinor,
        'OPENING_BALANCE',
        { defaultCurrency, source: 'addAccount' },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
    }

    const prevState = { ...this.state };
    const accounts = [...this.state.accounts, newAcc];
    const coaUpdates = openCreated ? openCreated.coaAdditions : [coaAcc];
    const chartOfAccounts = upsertCoaAccounts(this.state.chartOfAccounts || [], coaUpdates);
    const journalEntries = openCreated
      ? [...(this.state.journalEntries || []), openCreated.entry]
      : (this.state.journalEntries || []);

    this.state = { ...this.state, accounts, chartOfAccounts, journalEntries };

    const opEntry = { entityStore: 'accounts', entityId: newAcc.id, opType: 'add' };
    const auditEvent = this._makeAuditEvent('ACCOUNT_CREATED', {
      accountId: newAcc.id,
      coaId: coaAcc.id,
      currency: defaultCurrency,
      openingJournalEntryId: openCreated ? openCreated.entry.id : null
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      coaRecords: coaUpdates,
      entries: openCreated ? [openCreated.entry] : [],
      postings: openCreated ? openCreated.postings : [],
      auditEvents: [auditEvent]
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Connecting Account...',
      pendingMessage: `Saving ${newAcc.name} (${newAcc.type})...`,
      committedTitle: 'Account Connected',
      committedMessage: `Connected ${newAcc.name} (${newAcc.type}) with balance of $${newAcc.balance.toFixed(2)}.`,
      committedType: 'success',
      failureMessage: `Account connection for "${newAcc.name}" could NOT be saved`,
      resultKey: 'account',
      resultRecord: newAcc,
      rollbackUpdater: (cur) => {
        const nextAccounts = cur.accounts.filter(a => a.id !== newAcc.id);
        return {
          ...cur,
          accounts: nextAccounts,
          chartOfAccounts: (cur.chartOfAccounts || []).filter(c => c.id !== coaAcc.id),
          journalEntries: openCreated
            ? (cur.journalEntries || []).filter(e => e.id !== openCreated.entry.id)
            : (cur.journalEntries || [])
        };
      },
      persistCall: () => storage.persistEntityMutation(
        'accounts',
        this._buildEntityForPersist('accounts', newAcc.id, opEntry) || newAcc,
        ledgerRelated
      )
    });

    newAcc.savePromise = savePromise;
    return newAcc;
  }

  async addAccountAsync(acc) {
    const res = this.addAccount(acc);
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  editAccount(id, updatedAcc) {
    const oldAcc = this.state.accounts.find(a => a.id === id);
    if (!oldAcc) return false;

    const conflict = this._checkLifecycleConflict('accounts', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const accCurrency = normalizeCurrency(updatedAcc.currency || oldAcc.currency || fallbackCurrency);
    const prevState = { ...this.state };
    const deltaMinor = updatedAcc.balance !== undefined
      ? toMinorUnits(parseFloat(updatedAcc.balance) || 0, accCurrency) - toMinorUnits(oldAcc.balance, accCurrency)
      : 0;
    const balanceDelta = fromMinorUnits(deltaMinor, accCurrency);
    const { patch, prevValues } = this._extractPatchAndPrev(oldAcc, updatedAcc, ['balance']);
    const updated = {
      ...oldAcc,
      ...patch,
      balance: fromMinorUnits(toMinorUnits(oldAcc.balance, accCurrency) + deltaMinor, accCurrency)
    };
    let adjCreated = null;
    if (deltaMinor !== 0) {
      adjCreated = createEquityOffsetEntry(
        updated,
        deltaMinor,
        'ADJUSTMENT',
        { defaultCurrency: fallbackCurrency, source: 'editAccount' },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
    }

    const accounts = this.state.accounts.map(acc => acc.id === id ? updated : acc);
    const chartOfAccounts = syncChartOfAccounts(
      accounts,
      upsertCoaAccounts(this.state.chartOfAccounts || [], adjCreated ? adjCreated.coaAdditions : []),
      fallbackCurrency
    );
    const journalEntries = adjCreated
      ? [...(this.state.journalEntries || []), adjCreated.entry]
      : (this.state.journalEntries || []);
    this.state = { ...this.state, accounts, chartOfAccounts, journalEntries };

    const accountDeltas = balanceDelta !== 0 ? { [id]: balanceDelta } : {};
    const opEntry = {
      entityStore: 'accounts',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues,
      deltas: accountDeltas
    };
    const auditEvent = this._makeAuditEvent('ACCOUNT_UPDATED', {
      accountId: id,
      deltaMinor,
      adjustmentJournalEntryId: adjCreated ? adjCreated.entry.id : null
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Account...',
      pendingMessage: `Updating account details for ${updated.name || id}...`,
      committedTitle: 'Account Updated',
      committedMessage: `Committed updates for ${updated.name || id}.`,
      committedType: 'info',
      failureMessage: `Account update for "${updated.name || id}" could NOT be saved`,
      resultKey: 'account',
      resultRecord: updated,
      rollbackUpdater: (cur) => {
        const rolledAccounts = this._applyAccountDeltas(
          this._rollbackEntityFields(cur.accounts, 'accounts', id, prevValues, opEntry),
          accountDeltas,
          -1
        );
        return {
          ...cur,
          accounts: rolledAccounts,
          chartOfAccounts: syncChartOfAccounts(rolledAccounts, cur.chartOfAccounts || [], fallbackCurrency),
          journalEntries: adjCreated
            ? (cur.journalEntries || []).filter(e => e.id !== adjCreated.entry.id)
            : (cur.journalEntries || [])
        };
      },
      persistCall: () => {
        const accSnapshot = this._buildEntityForPersist('accounts', id, opEntry) || updated;
        const coaRec = buildCoaAccountForLedgerAccount(accSnapshot, fallbackCurrency);
        const coaExtra = adjCreated
          ? adjCreated.coaAdditions.filter(c => c.id !== coaRec.id)
          : [];
        const ledgerRelated = this._buildLedgerRelatedRecords({
          coaRecords: [coaRec, ...coaExtra],
          entries: adjCreated ? [adjCreated.entry] : [],
          postings: adjCreated ? adjCreated.postings : [],
          auditEvents: [auditEvent]
        });
        return storage.persistEntityMutation(
          'accounts',
          accSnapshot,
          ledgerRelated
        );
      }
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editAccountAsync(id, updatedAcc) {
    const res = this.editAccount(id, updatedAcc);
    if (!res) {
      const err = this._lastConflictError || 'Account not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteAccount(id) {
    const target = this.state.accounts.find(a => a.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('accounts', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const dependentTx = (this.state.transactions || []).find(tx =>
      tx.accountId === id ||
      tx.destinationAccountId === id ||
      tx.account === target.name ||
      tx.destinationAccount === target.name
    );

    const dependentRec = (this.state.recurring || []).find(r => r.accountId === id);

    if (dependentTx || dependentRec) {
      this.addNotification({
        title: 'Cannot Delete Account',
        message: `Account "${target.name}" cannot be deleted because it has active ${dependentTx ? 'transactions' : 'recurring obligations'} associated with it. Reassign or delete them first.`,
        type: 'error',
        durability: 'committed'
      });
      return false;
    }

    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const prevState = { ...this.state };
    const accounts = this.state.accounts.filter(a => a.id !== id);
    const deactivatedCoa = {
      ...buildCoaAccountForLedgerAccount(target, fallbackCurrency),
      active: false
    };

    const existingBalances = computeLedgerBalancesMinor(this.state.journalEntries || [], this.state.chartOfAccounts || []);
    const coaBalMinor = existingBalances.get(deactivatedCoa.id)?.netMinor || 0;
    let closureEntry = null;
    if (coaBalMinor !== 0) {
      closureEntry = createEquityOffsetEntry(
        target,
        -coaBalMinor,
        'ACCOUNT_CLOSURE',
        {
          defaultCurrency: fallbackCurrency,
          allowInactiveAccounts: true,
          source: 'deleteAccount',
          description: `Account Closure Offset: ${target.name}`
        },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
    }

    const chartOfAccounts = (this.state.chartOfAccounts || []).map(c =>
      c.id === deactivatedCoa.id ? deactivatedCoa : c
    );
    const journalEntries = closureEntry
      ? [...(this.state.journalEntries || []), closureEntry.entry]
      : (this.state.journalEntries || []);

    this.state = { ...this.state, accounts, chartOfAccounts, journalEntries };

    const opEntry = { entityStore: 'accounts', entityId: id, opType: 'delete' };
    const auditEvent = this._makeAuditEvent('ACCOUNT_DELETED_CLOSED', {
      accountId: id,
      coaId: deactivatedCoa.id,
      closureJournalEntryId: closureEntry ? closureEntry.entry.id : null
    });
    const ledgerRelated = this._buildLedgerRelatedRecords({
      coaRecords: [deactivatedCoa, ...(closureEntry ? closureEntry.coaAdditions.filter(c => c.id !== deactivatedCoa.id) : [])],
      entries: closureEntry ? [closureEntry.entry] : [],
      postings: closureEntry ? closureEntry.postings : [],
      auditEvents: [auditEvent]
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Disconnecting Account...',
      pendingMessage: `Removing ${target.name} from portfolio...`,
      committedTitle: 'Account Disconnected',
      committedMessage: `Removed ${target.name} from portfolio.`,
      committedType: 'warning',
      failureMessage: `Account deletion for "${target.name}" could NOT be saved`,
      rollbackUpdater: (cur) => {
        const restoredAccounts = cur.accounts.some(a => a.id === target.id) ? cur.accounts : [...cur.accounts, target];
        return {
          ...cur,
          accounts: restoredAccounts,
          chartOfAccounts: syncChartOfAccounts(restoredAccounts, cur.chartOfAccounts || [], fallbackCurrency),
          journalEntries: closureEntry
            ? (cur.journalEntries || []).filter(e => e.id !== closureEntry.entry.id)
            : (cur.journalEntries || [])
        };
      },
      persistCall: () => storage.persistEntityMutation(
        'accounts',
        null,
        ledgerRelated,
        [{ store: 'accounts', id }]
      )
    });

    return { id, name: target.name, savePromise };
  }

  async deleteAccountAsync(id) {
    const res = this.deleteAccount(id);
    if (!res) {
      const err = this._lastConflictError || 'Account not found or has dependent transactions/recurring obligations';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Recurring Actions ---
  addRecurring(rec) {
    const newRec = {
      id: rec.id || `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: rec.name || 'Recurring Service',
      amount: parseFloat(rec.amount) || 0,
      frequency: rec.frequency || 'monthly',
      nextDate: rec.nextDate || new Date().toISOString().split('T')[0],
      category: rec.category || 'General',
      accountId: rec.accountId || (this.state.accounts[0] ? this.state.accounts[0].id : 'acc_1'),
      type: rec.type || 'subscription',
      status: rec.status || 'active'
    };

    const conflict = this._checkLifecycleConflict('recurring', newRec.id, 'add');
    if (conflict) {
      return { id: newRec.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    const prevState = { ...this.state };
    const recurring = [...(this.state.recurring || []), newRec];
    this.state = { ...this.state, recurring };

    const opEntry = { entityStore: 'recurring', entityId: newRec.id, opType: 'add' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Recurring Schedule...',
      pendingMessage: `Saving ${newRec.frequency} obligation "${newRec.name}"...`,
      committedTitle: 'Recurring Schedule Added',
      committedMessage: `Created ${newRec.frequency} obligation "${newRec.name}" ($${newRec.amount.toFixed(2)}).`,
      committedType: 'success',
      failureMessage: `Failed to save recurring obligation "${newRec.name}"`,
      resultKey: 'recurring',
      resultRecord: newRec,
      rollbackUpdater: (cur) => ({
        ...cur,
        recurring: (cur.recurring || []).filter(r => r.id !== newRec.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'recurring',
        this._buildEntityForPersist('recurring', newRec.id, opEntry) || newRec
      )
    });

    newRec.savePromise = savePromise;
    return newRec;
  }

  async addRecurringAsync(rec) {
    const res = this.addRecurring(rec);
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  editRecurring(id, updatedRec) {
    const oldRec = (this.state.recurring || []).find(r => r.id === id);
    if (!oldRec) return false;

    const conflict = this._checkLifecycleConflict('recurring', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const normalizedPatch = {
      ...updatedRec,
      ...(updatedRec.amount !== undefined ? { amount: parseFloat(updatedRec.amount) } : {})
    };
    const { patch, prevValues } = this._extractPatchAndPrev(oldRec, normalizedPatch);
    const updated = { ...oldRec, ...patch };

    const recurring = (this.state.recurring || []).map(r => r.id === id ? updated : r);
    this.state = { ...this.state, recurring };

    const opEntry = {
      entityStore: 'recurring',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues
    };

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Recurring Rule...',
      pendingMessage: `Updating recurring rule for ${updated.name || id}...`,
      committedTitle: 'Recurring Updated',
      committedMessage: `Committed updates for ${updated.name || id}.`,
      committedType: 'info',
      failureMessage: `Failed to update recurring rule "${updated.name || id}"`,
      resultKey: 'recurring',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        recurring: this._rollbackEntityFields(cur.recurring, 'recurring', id, prevValues, opEntry)
      }),
      persistCall: () => storage.persistEntityMutation(
        'recurring',
        this._buildEntityForPersist('recurring', id, opEntry) || updated
      )
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editRecurringAsync(id, updatedRec) {
    const res = this.editRecurring(id, updatedRec);
    if (!res) {
      const err = this._lastConflictError || 'Recurring obligation not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteRecurring(id) {
    const target = (this.state.recurring || []).find(r => r.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('recurring', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const recurring = (this.state.recurring || []).filter(r => r.id !== id);
    this.state = { ...this.state, recurring };

    const opEntry = { entityStore: 'recurring', entityId: id, opType: 'delete' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Removing Recurring Rule...',
      pendingMessage: `Removing ${target.name}...`,
      committedTitle: 'Recurring Removed',
      committedMessage: `Removed ${target.name} from subscription tracking.`,
      committedType: 'warning',
      failureMessage: `Failed to remove recurring rule "${target.name}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        recurring: (cur.recurring || []).some(r => r.id === target.id)
          ? cur.recurring
          : [...(cur.recurring || []), target]
      }),
      persistCall: () => storage.deleteEntity('recurring', id)
    });

    return { id, name: target.name, savePromise };
  }

  async deleteRecurringAsync(id) {
    const res = this.deleteRecurring(id);
    if (!res) {
      const err = this._lastConflictError || 'Recurring obligation not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  toggleRecurringStatus(id) {
    const oldRec = (this.state.recurring || []).find(r => r.id === id);
    if (!oldRec) return false;

    const conflict = this._checkLifecycleConflict('recurring', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const nextStatus = oldRec.status === 'active' ? 'paused' : 'active';
    const patch = { status: nextStatus };
    const prevValues = { status: oldRec.status };
    const updated = { ...oldRec, ...patch };

    const recurring = (this.state.recurring || []).map(r => r.id === id ? updated : r);
    this.state = { ...this.state, recurring };

    const opEntry = {
      entityStore: 'recurring',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues
    };

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Subscription Status...',
      pendingMessage: `Setting ${updated.name} to ${updated.status}...`,
      committedTitle: `Subscription ${updated.status === 'active' ? 'Resumed' : 'Paused'}`,
      committedMessage: `${updated.name} schedule is now ${updated.status}.`,
      committedType: 'info',
      failureMessage: `Failed to change status for "${updated.name}"`,
      resultKey: 'recurring',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        recurring: this._rollbackEntityFields(cur.recurring, 'recurring', id, prevValues, opEntry)
      }),
      persistCall: () => storage.persistEntityMutation(
        'recurring',
        this._buildEntityForPersist('recurring', id, opEntry) || updated
      )
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async toggleRecurringStatusAsync(id) {
    const res = this.toggleRecurringStatus(id);
    if (!res) {
      const err = this._lastConflictError || 'Recurring obligation not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Budgets Actions ---
  addBudget(budget) {
    const newBudget = {
      id: budget.id || `bgt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      category: budget.category || 'General',
      allocated: parseFloat(budget.limit || budget.allocated) || 500,
      limit: parseFloat(budget.limit || budget.allocated) || 500,
      spent: 0,
      period: budget.period || '2026-08',
      periodType: budget.periodType || 'monthly',
      rolloverPolicy: budget.rolloverPolicy || 'none',
      currency: (budget.currency || this.state.settings?.currency || 'USD').toUpperCase(),
      startDate: budget.startDate || null,
      endDate: budget.endDate || null,
      goalId: budget.goalId || null
    };

    const conflict = this._checkLifecycleConflict('budgets', newBudget.id, 'add');
    if (conflict) {
      return { id: newBudget.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    const prevState = { ...this.state };
    const budgets = [...this.state.budgets, newBudget];
    this.state = { ...this.state, budgets };

    const opEntry = { entityStore: 'budgets', entityId: newBudget.id, opType: 'add' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Budget...',
      pendingMessage: `Creating budget limit of $${newBudget.limit} for ${newBudget.category}...`,
      committedTitle: 'Budget Created',
      committedMessage: `Created budget limit of $${newBudget.limit} for ${newBudget.category}.`,
      committedType: 'success',
      failureMessage: `Failed to save budget "${newBudget.category}"`,
      resultKey: 'budget',
      resultRecord: newBudget,
      rollbackUpdater: (cur) => ({
        ...cur,
        budgets: cur.budgets.filter(b => b.id !== newBudget.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'budgets',
        this._buildEntityForPersist('budgets', newBudget.id, opEntry) || newBudget
      )
    });

    newBudget.savePromise = savePromise;
    return newBudget;
  }

  async addBudgetAsync(budget) {
    const res = this.addBudget(budget);
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  editBudget(id, updatedBudget) {
    const oldBudget = this.state.budgets.find(bgt => bgt.id === id);
    if (!oldBudget) return false;

    const conflict = this._checkLifecycleConflict('budgets', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const { patch, prevValues } = this._extractPatchAndPrev(oldBudget, updatedBudget);
    const updated = { ...oldBudget, ...patch };
    const budgets = this.state.budgets.map(bgt => bgt.id === id ? updated : bgt);
    this.state = { ...this.state, budgets };

    const opEntry = {
      entityStore: 'budgets',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues
    };

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Budget...',
      pendingMessage: `Updating limit for ${updated.category || 'Category'}...`,
      committedTitle: 'Budget Updated',
      committedMessage: `Committed updated limit for ${updated.category || 'Category'}.`,
      committedType: 'info',
      failureMessage: `Failed to update budget "${updated.category || id}"`,
      resultKey: 'budget',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        budgets: this._rollbackEntityFields(cur.budgets, 'budgets', id, prevValues, opEntry)
      }),
      persistCall: () => storage.persistEntityMutation(
        'budgets',
        this._buildEntityForPersist('budgets', id, opEntry) || updated
      )
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editBudgetAsync(id, updatedBudget) {
    const res = this.editBudget(id, updatedBudget);
    if (!res) {
      const err = this._lastConflictError || 'Budget not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteBudget(id) {
    const target = this.state.budgets.find(b => b.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('budgets', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const budgets = this.state.budgets.filter(b => b.id !== id);
    this.state = { ...this.state, budgets };

    const opEntry = { entityStore: 'budgets', entityId: id, opType: 'delete' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Deleting Budget...',
      pendingMessage: `Removing ${target.category} budget limit...`,
      committedTitle: 'Budget Deleted',
      committedMessage: `Removed ${target.category} budget limit.`,
      committedType: 'warning',
      failureMessage: `Failed to delete budget "${target.category}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        budgets: cur.budgets.some(b => b.id === target.id) ? cur.budgets : [...cur.budgets, target]
      }),
      persistCall: () => storage.deleteEntity('budgets', id)
    });

    return { id, category: target.category, savePromise };
  }

  async deleteBudgetAsync(id) {
    const res = this.deleteBudget(id);
    if (!res) {
      const err = this._lastConflictError || 'Budget not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Goals Actions ---
  addGoal(goal) {
    const targetAmt = parseFloat(goal.targetAmount) || 1000;
    const currAmt = parseFloat(goal.currentAmount) || 0;
    const initialMilestones = [];
    [25, 50, 75, 100].forEach(m => {
      if (targetAmt > 0 && Math.round((currAmt / targetAmt) * 100) >= m) initialMilestones.push(`${m}%`);
    });

    const newGoal = {
      id: goal.id || `gol_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: goal.title || goal.name || 'New Savings Vault',
      name: goal.name || goal.title || 'New Savings Vault',
      targetAmount: targetAmt,
      currentAmount: currAmt,
      targetDate: goal.targetDate || goal.deadline || '2026-12-31',
      category: goal.category || 'Savings',
      status: goal.status || (currAmt >= targetAmt ? 'completed' : 'active'),
      contributions: Array.isArray(goal.contributions) ? goal.contributions : [],
      achievedMilestones: Array.isArray(goal.achievedMilestones) && goal.achievedMilestones.length > 0
        ? goal.achievedMilestones
        : initialMilestones,
      frequency: goal.frequency || 'monthly',
      linkedBudgetCategory: goal.linkedBudgetCategory || null
    };

    const conflict = this._checkLifecycleConflict('goals', newGoal.id, 'add');
    if (conflict) {
      return { id: newGoal.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    const prevState = { ...this.state };
    const goals = [...this.state.goals, newGoal];
    this.state = { ...this.state, goals };

    const opEntry = { entityStore: 'goals', entityId: newGoal.id, opType: 'add' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Goal Vault...',
      pendingMessage: `Creating goal "${newGoal.title}"...`,
      committedTitle: 'Savings Goal Vault Created',
      committedMessage: `Created goal "${newGoal.title}" with target $${newGoal.targetAmount}.`,
      committedType: 'success',
      failureMessage: `Failed to save goal "${newGoal.title}"`,
      resultKey: 'goal',
      resultRecord: newGoal,
      rollbackUpdater: (cur) => ({
        ...cur,
        goals: cur.goals.filter(g => g.id !== newGoal.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'goals',
        this._buildEntityForPersist('goals', newGoal.id, opEntry) || newGoal
      )
    });

    newGoal.savePromise = savePromise;
    return newGoal;
  }

  async addGoalAsync(goal) {
    const res = this.addGoal(goal);
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  editGoal(id, updatedGoal) {
    const oldGoal = (this.state.goals || []).find(g => g.id === id);
    if (!oldGoal) return false;

    const conflict = this._checkLifecycleConflict('goals', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const normalizedPatch = {
      ...updatedGoal,
      ...(updatedGoal.targetAmount !== undefined ? { targetAmount: parseFloat(updatedGoal.targetAmount) } : {})
    };
    const goalAmountDelta = updatedGoal.currentAmount !== undefined
      ? Math.round(((parseFloat(updatedGoal.currentAmount) || 0) - oldGoal.currentAmount) * 100) / 100
      : 0;
    const { patch, prevValues } = this._extractPatchAndPrev(oldGoal, normalizedPatch, ['currentAmount']);
    const updated = {
      ...oldGoal,
      ...patch,
      currentAmount: Math.round((oldGoal.currentAmount + goalAmountDelta) * 100) / 100
    };

    const goals = (this.state.goals || []).map(g => g.id === id ? updated : g);
    this.state = { ...this.state, goals };

    const goalDeltas = goalAmountDelta !== 0 ? { [id]: goalAmountDelta } : {};
    const opEntry = {
      entityStore: 'goals',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues,
      goalDeltas
    };

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Goal Vault...',
      pendingMessage: `Updating details for ${updated.title || 'Goal Vault'}...`,
      committedTitle: 'Goal Vault Updated',
      committedMessage: `Updated details for ${updated.title || 'Goal Vault'}.`,
      committedType: 'info',
      failureMessage: `Failed to update goal "${updated.title || id}"`,
      resultKey: 'goal',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        goals: this._rollbackEntityFields(cur.goals, 'goals', id, prevValues, opEntry).map(g =>
          g.id === id && goalAmountDelta !== 0
            ? { ...g, currentAmount: Math.round((g.currentAmount - goalAmountDelta) * 100) / 100 }
            : g
        )
      }),
      persistCall: () => storage.persistEntityMutation(
        'goals',
        this._buildEntityForPersist('goals', id, opEntry) || updated
      )
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editGoalAsync(id, updatedGoal) {
    const res = this.editGoal(id, updatedGoal);
    if (!res) {
      const err = this._lastConflictError || 'Goal not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  contributeGoal(id, amount, accountId = null) {
    const numericAmount = parseFloat(amount) || 0;
    if (numericAmount <= 0) return false;

    const oldGoal = this.state.goals.find(g => g.id === id);
    if (!oldGoal) return false;

    const conflict = this._checkLifecycleConflict('goals', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const fallbackCurrency = normalizeCurrency(this.state.settings?.currency || 'USD');
    const prevState = { ...this.state };
    let sourceAccountName = 'Primary Checking';
    let affectedAcc = null;

    const accounts = this.state.accounts.map(acc => {
      const isTarget = accountId
        ? (acc.id === accountId || acc.name === accountId)
        : (acc.isPrimary || acc.type === 'checking');
      if (isTarget && !affectedAcc) {
        sourceAccountName = acc.name;
        affectedAcc = { ...acc, balance: Math.round((acc.balance - numericAmount) * 100) / 100 };
        return affectedAcc;
      }
      return acc;
    });

    const oldMilestones = new Set(oldGoal.achievedMilestones || []);
    const newlyCrossed = [];
    const newTargetAmt = oldGoal.targetAmount || 1000;
    const newCurrent = Math.round((oldGoal.currentAmount + numericAmount) * 100) / 100;
    const isComplete = newCurrent >= newTargetAmt;
    const newPct = newTargetAmt > 0 ? Math.round((newCurrent / newTargetAmt) * 100) : 100;

    [25, 50, 75, 100].forEach(m => {
      if (newPct >= m && !oldMilestones.has(`${m}%`)) {
        oldMilestones.add(`${m}%`);
        newlyCrossed.push(`${m}%`);
      }
    });

    const contributionRecord = {
      id: `cnt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      date: new Date().toISOString().split('T')[0],
      amount: numericAmount,
      sourceAccountId: affectedAcc ? affectedAcc.id : null,
      sourceAccountName,
      journalEntryId: null,
      timestamp: new Date().toISOString()
    };

    const targetGoal = {
      ...oldGoal,
      currentAmount: newCurrent,
      status: isComplete ? 'completed' : (oldGoal.status === 'paused' ? 'paused' : 'active'),
      contributions: [...(oldGoal.contributions || []), contributionRecord],
      achievedMilestones: Array.from(oldMilestones)
    };
    const goals = this.state.goals.map(g => g.id === id ? targetGoal : g);

    let golCreated = null;
    if (affectedAcc) {
      const accCurrency = normalizeCurrency(affectedAcc.currency || fallbackCurrency);
      golCreated = createGoalContributionJournalEntry(
        targetGoal,
        affectedAcc,
        toMinorUnits(numericAmount, accCurrency),
        { defaultCurrency: fallbackCurrency },
        this.state.journalEntries || [],
        this.state.chartOfAccounts || []
      );
      if (golCreated && golCreated.entry) {
        contributionRecord.journalEntryId = golCreated.entry.id;
      }
    }

    const chartOfAccounts = golCreated
      ? upsertCoaAccounts(this.state.chartOfAccounts || [], golCreated.coaAdditions)
      : (this.state.chartOfAccounts || []);
    const journalEntries = golCreated
      ? [...(this.state.journalEntries || []), golCreated.entry]
      : (this.state.journalEntries || []);

    this.state = { ...this.state, goals, accounts, chartOfAccounts, journalEntries };

    if (newlyCrossed.length > 0) {
      newlyCrossed.forEach(m => {
        this.addNotification({
          title: 'Goal Milestone Achieved!',
          message: `Great progress! ${targetGoal.title} has reached the ${m} savings milestone.`,
          type: 'success'
        });
      });
    }

    const accountDeltas = this._computeAccountDeltas(prevState.accounts, accounts);
    const opEntry = {
      entityStore: 'goals',
      entityId: id,
      opType: 'edit',
      deltas: accountDeltas,
      goalDeltas: { [id]: numericAmount }
    };
    const auditEvent = this._makeAuditEvent('GOAL_CONTRIBUTION', {
      goalId: id,
      sourceAccountId: affectedAcc ? affectedAcc.id : null,
      amount: numericAmount,
      journalEntryId: golCreated ? golCreated.entry.id : null
    });
    const ledgerRelated = golCreated
      ? this._buildLedgerRelatedRecords({
          coaRecords: golCreated.coaAdditions,
          entries: [golCreated.entry],
          postings: golCreated.postings,
          auditEvents: [auditEvent]
        })
      : [];

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Processing Vault Contribution...',
      pendingMessage: `Transferring $${numericAmount.toFixed(2)} to ${targetGoal.title}...`,
      committedTitle: isComplete ? 'Goal Milestone Achieved!' : 'Vault Contribution',
      committedMessage: isComplete
        ? `Congratulations! You reached your target for ${targetGoal.title}!`
        : `Contributed $${numericAmount.toFixed(2)} from ${sourceAccountName} to ${targetGoal.title}. (${((targetGoal.currentAmount / targetGoal.targetAmount) * 100).toFixed(0)}% reached)`,
      committedType: isComplete ? 'success' : 'info',
      failureMessage: `Contribution to "${targetGoal.title}" could NOT be saved`,
      resultKey: 'goal',
      resultRecord: targetGoal,
      rollbackUpdater: (cur) => ({
        ...cur,
        goals: cur.goals.map(g => g.id === id
          ? {
              ...g,
              currentAmount: Math.round((g.currentAmount - numericAmount) * 100) / 100,
              status: oldGoal.status || 'active',
              contributions: (g.contributions || []).filter(c => c.id !== contributionRecord.id),
              achievedMilestones: oldGoal.achievedMilestones || []
            }
          : g),
        accounts: this._applyAccountDeltas(cur.accounts, accountDeltas, -1),
        journalEntries: golCreated
          ? (cur.journalEntries || []).filter(e => e.id !== golCreated.entry.id)
          : (cur.journalEntries || [])
      }),
      persistCall: () => storage.persistEntityMutation(
        'goals',
        this._buildEntityForPersist('goals', id, opEntry) || targetGoal,
        [...this._buildRelatedAccounts(accountDeltas, opEntry), ...ledgerRelated]
      )
    });

    targetGoal.savePromise = savePromise;
    return targetGoal;
  }

  async contributeGoalAsync(id, amount, accountId = null) {
    const res = this.contributeGoal(id, amount, accountId);
    if (!res) {
      const err = this._lastConflictError || 'Goal not found or invalid contribution amount';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteGoal(id) {
    const target = this.state.goals.find(g => g.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('goals', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const goals = this.state.goals.filter(g => g.id !== id);
    this.state = { ...this.state, goals };

    const opEntry = { entityStore: 'goals', entityId: id, opType: 'delete' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Removing Goal Vault...',
      pendingMessage: `Removing ${target.title}...`,
      committedTitle: 'Goal Vault Removed',
      committedMessage: `Removed ${target.title} from goal vaults.`,
      committedType: 'warning',
      failureMessage: `Failed to delete goal "${target.title}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        goals: cur.goals.some(g => g.id === target.id) ? cur.goals : [...cur.goals, target]
      }),
      persistCall: () => storage.deleteEntity('goals', id)
    });

    return { id, title: target.title, savePromise };
  }

  async deleteGoalAsync(id) {
    const res = this.deleteGoal(id);
    if (!res) {
      const err = this._lastConflictError || 'Goal not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  toggleGoalStatus(id) {
    const target = (this.state.goals || []).find(g => g.id === id);
    if (!target) return false;
    const nextStatus = target.status === 'paused'
      ? (target.currentAmount >= target.targetAmount ? 'completed' : 'active')
      : 'paused';
    return this.editGoal(id, { status: nextStatus });
  }

  async toggleGoalStatusAsync(id) {
    const res = this.toggleGoalStatus(id);
    if (!res) {
      const err = this._lastConflictError || 'Goal not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Rules Actions ---
  addRule(rule) {
    if (!rule || typeof rule !== 'object') return false;

    const newRule = {
      id: rule.id || `rul_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: rule.name || 'Untitled Rule',
      priority: Number(rule.priority ?? 10),
      enabled: rule.enabled !== false,
      conditions: Array.isArray(rule.conditions) ? rule.conditions : [],
      actions: Array.isArray(rule.actions) ? rule.actions : [],
      stopOnMatch: rule.stopOnMatch !== false,
      createdAt: rule.createdAt || new Date().toISOString()
    };

    const conflict = this._checkLifecycleConflict('rules', newRule.id, 'add');
    if (conflict) {
      return { id: newRule.id, error: conflict, savePromise: Promise.resolve({ success: false, error: conflict }) };
    }

    const prevState = { ...this.state };
    const rules = [...(this.state.rules || []), newRule];
    this.state = { ...this.state, rules };

    const opEntry = { entityStore: 'rules', entityId: newRule.id, opType: 'add' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Saving Automation Rule...',
      pendingMessage: `Saving rule "${newRule.name}"...`,
      committedTitle: 'Rule Saved',
      committedMessage: `Automation rule "${newRule.name}" committed to IndexedDB.`,
      committedType: 'success',
      failureMessage: `Failed to save rule "${newRule.name}"`,
      resultKey: 'rule',
      resultRecord: newRule,
      rollbackUpdater: (cur) => ({
        ...cur,
        rules: (cur.rules || []).filter(r => r.id !== newRule.id)
      }),
      persistCall: () => storage.persistEntityMutation(
        'rules',
        this._buildEntityForPersist('rules', newRule.id, opEntry) || newRule
      )
    });

    newRule.savePromise = savePromise;
    return newRule;
  }

  async addRuleAsync(rule) {
    const res = this.addRule(rule);
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  editRule(id, updatedRule) {
    const oldRule = (this.state.rules || []).find(r => r.id === id);
    if (!oldRule) return false;

    const conflict = this._checkLifecycleConflict('rules', id, 'edit');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const { patch, prevValues } = this._extractPatchAndPrev(oldRule, updatedRule);
    const updated = { ...oldRule, ...patch };
    const rules = (this.state.rules || []).map(r => r.id === id ? updated : r);
    this.state = { ...this.state, rules };

    const opEntry = {
      entityStore: 'rules',
      entityId: id,
      opType: 'edit',
      patch,
      prevValues
    };

    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Updating Automation Rule...',
      pendingMessage: `Updating "${updated.name}"...`,
      committedTitle: 'Rule Updated',
      committedMessage: `Updated automation rule "${updated.name}".`,
      committedType: 'info',
      failureMessage: `Failed to update rule "${updated.name || id}"`,
      resultKey: 'rule',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        rules: this._rollbackEntityFields(cur.rules, 'rules', id, prevValues, opEntry)
      }),
      persistCall: () => storage.persistEntityMutation(
        'rules',
        this._buildEntityForPersist('rules', id, opEntry) || updated
      )
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editRuleAsync(id, updatedRule) {
    const res = this.editRule(id, updatedRule);
    if (!res) {
      const err = this._lastConflictError || 'Rule not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  toggleRule(id) {
    const target = (this.state.rules || []).find(r => r.id === id);
    if (!target) return false;
    return this.editRule(id, { enabled: !target.enabled });
  }

  async toggleRuleAsync(id) {
    const target = (this.state.rules || []).find(r => r.id === id);
    if (!target) return { success: false, error: 'Rule not found' };
    return this.editRuleAsync(id, { enabled: !target.enabled });
  }

  deleteRule(id) {
    const target = (this.state.rules || []).find(r => r.id === id);
    if (!target) return false;

    const conflict = this._checkLifecycleConflict('rules', id, 'delete');
    if (conflict) {
      this._lastConflictError = conflict;
      return false;
    }

    const prevState = { ...this.state };
    const rules = (this.state.rules || []).filter(r => r.id !== id);
    this.state = { ...this.state, rules };

    const opEntry = { entityStore: 'rules', entityId: id, opType: 'delete' };
    const savePromise = this._executeDurableMutation({
      prevState,
      opEntry,
      pendingTitle: 'Deleting Automation Rule...',
      pendingMessage: `Deleting rule "${target.name}"...`,
      committedTitle: 'Rule Deleted',
      committedMessage: `Deleted rule "${target.name}".`,
      committedType: 'warning',
      failureMessage: `Failed to delete rule "${target.name}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        rules: (cur.rules || []).some(r => r.id === target.id) ? cur.rules : [...(cur.rules || []), target]
      }),
      persistCall: () => storage.persistEntityMutation('rules', null, [], [{ store: 'rules', id }])
    });

    return { id, title: target.name, name: target.name, savePromise };
  }

  async deleteRuleAsync(id) {
    const res = this.deleteRule(id);
    if (!res) {
      const err = this._lastConflictError || 'Rule not found';
      this._lastConflictError = null;
      return { success: false, error: err };
    }
    const saveRes = await res.savePromise;
    return { id, ...saveRes };
  }

  async applyRulesBatchAsync(ruleIds = null) {
    let rulesToRun = (this.state.rules || []).filter(r => r && r.enabled !== false);
    if (Array.isArray(ruleIds) && ruleIds.length > 0) {
      rulesToRun = rulesToRun.filter(r => ruleIds.includes(r.id));
    }
    const previewResult = RulesEngine.preview(rulesToRun, this.state.transactions || []);
    let modifiedCount = 0;

    for (const match of previewResult.matches) {
      if (Object.keys(match.proposedPatch || {}).length > 0) {
        await this.editTransactionAsync(match.txId, match.proposedPatch);
        modifiedCount++;
      }
    }
    return { success: true, modifiedCount, matches: previewResult.matches };
  }

  // --- Notifications Actions ---
  addNotification(notif) {
    const newNotif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      title: notif.title || 'System Alert',
      message: notif.message || '',
      type: notif.type || 'info',
      durability: notif.durability || 'committed',
      read: false,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const notifications = [newNotif, ...this.state.notifications].slice(0, 30);
    this.state = { ...this.state, notifications };
    this.notify();
    return newNotif;
  }

  markAllNotificationsRead() {
    const notifications = this.state.notifications.map(n => ({ ...n, read: true }));
    this.state = { ...this.state, notifications };
    this.notify();
  }

  clearNotifications() {
    this.state = { ...this.state, notifications: [] };
    this.notify();
  }
}

export const store = new Store();
