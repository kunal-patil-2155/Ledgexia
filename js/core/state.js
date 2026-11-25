/**
 * Ledgexia Central Application State Management Engine
 * Single Source of Truth for Reactive State and Telemetry.
 * Implements durable asynchronous persistence contract with optimistic UI,
 * unified failure rollback, discrete entity mutations, and relational integrity.
 */

import { CONFIG } from './config.js';
import { storage } from '../data/storage.js';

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
      }
    };

    this.listeners = new Set();
    this.pendingPersistence = null;
    this.persistenceStatus = 'SAVED'; // 'SAVED' | 'PENDING' | 'ERROR'
    this._mutationSeq = 0;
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
    const prevState = { ...this.state };
    const seq = ++this._mutationSeq;
    this.state = {
      ...this.state,
      ...partialState,
      user: { ...this.state.user, ...(partialState.user || {}) },
      ui: { ...this.state.ui, ...(partialState.ui || {}) },
      settings: { ...this.state.settings, ...(partialState.settings || {}) }
    };

    this.notify();

    if (!persist) {
      return Promise.resolve({ success: true, state: this.state });
    }

    this.persistenceStatus = 'PENDING';
    const p = (async () => {
      try {
        const result = await this.persist();
        if (result && result.success !== false) {
          this.persistenceStatus = 'SAVED';
          return { success: true, state: this.state };
        }
        const errMsg = result?.error || 'Database write failed';
        if (this._mutationSeq === seq) {
          this.state = prevState;
        }
        this.persistenceStatus = 'ERROR';
        this.addNotification({
          title: 'Persistence Failed',
          message: `Workspace update could NOT be saved to the database: ${errMsg}. Reverted.`,
          type: 'error',
          durability: 'failed'
        });
        return { success: false, error: errMsg };
      } catch (err) {
        if (this._mutationSeq === seq) {
          this.state = prevState;
        }
        this.persistenceStatus = 'ERROR';
        this.addNotification({
          title: 'Persistence Failed',
          message: `Workspace write error: ${err.message}. Reverted.`,
          type: 'error',
          durability: 'failed'
        });
        return { success: false, error: err.message };
      }
    })();

    this.pendingPersistence = p;
    return p;
  }

  persist() {
    return storage.persistState({
      user: this.state.user,
      accounts: this.state.accounts,
      transactions: this.state.transactions,
      budgets: this.state.budgets,
      goals: this.state.goals,
      recurring: this.state.recurring,
      notifications: this.state.notifications,
      settings: this.state.settings
    });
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

  // --- Shared Durable Mutation Executor ---
  _executeDurableMutation({
    prevState,
    pendingTitle,
    pendingMessage,
    committedTitle,
    committedMessage,
    committedType = 'success',
    failureMessage,
    resultKey,
    resultRecord,
    rollbackUpdater,
    persistCall
  }) {
    const seq = ++this._mutationSeq;
    this.persistenceStatus = 'PENDING';

    // Pending telemetry entry (becomes 'committed' only after IDB transaction completes)
    const notif = this.addNotification({
      title: pendingTitle,
      message: pendingMessage,
      type: 'info',
      durability: 'pending'
    });

    const handleFailure = (errMsg) => {
      if (this._mutationSeq === seq) {
        this.state = prevState;
      } else if (typeof rollbackUpdater === 'function') {
        this.state = rollbackUpdater(this.state);
      } else {
        this.state = prevState;
      }
      this.persistenceStatus = 'ERROR';
      if (notif) {
        notif.durability = 'failed';
        notif.type = 'error';
        notif.title = 'Persistence Failed';
      }
      this.addNotification({
        title: 'Persistence Failed',
        message: `${failureMessage} (${errMsg}). Reverted in-memory state.`,
        type: 'error',
        durability: 'failed'
      });
      return { success: false, error: errMsg };
    };

    const savePromise = Promise.resolve()
      .then(() => persistCall())
      .then((res) => {
        if (res && res.success !== false) {
          this.persistenceStatus = 'SAVED';
          if (notif) {
            notif.durability = 'committed';
            notif.title = committedTitle;
            notif.message = committedMessage;
            notif.type = committedType;
          }
          this.notify();
          storage.syncLocalCache(this.state);
          return resultKey
            ? { success: true, [resultKey]: resultRecord }
            : { success: true };
        }
        return handleFailure(res?.error || 'Database write failed');
      })
      .catch((err) => handleFailure(err?.message || 'Database write error'));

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
    return accounts.map(acc => {
      const isSource = (acc.id === tx.accountId || acc.name === tx.account || acc.id === tx.account);
      const isDest = (acc.id === tx.destinationAccountId || acc.name === tx.destinationAccount || acc.id === tx.destinationAccount);

      if (tx.type === 'transfer') {
        if (isSource) {
          const base = this.isLiabilityAccount(acc) ? tx.amount : -tx.amount;
          return { ...acc, balance: Math.round((acc.balance + base * direction) * 100) / 100 };
        }
        if (isDest) {
          const base = this.isLiabilityAccount(acc) ? -tx.amount : tx.amount;
          return { ...acc, balance: Math.round((acc.balance + base * direction) * 100) / 100 };
        }
      } else if (isSource) {
        const delta = this.calculateAccountDelta(acc, tx.type, tx.amount);
        return { ...acc, balance: Math.round((acc.balance + delta * direction) * 100) / 100 };
      }
      return acc;
    });
  }

  // --- Transactions Actions ---
  addTransaction(tx) {
    const newTx = {
      id: tx.id || `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      date: tx.date || new Date().toISOString().split('T')[0],
      description: tx.description || 'New Transaction',
      category: tx.category || 'General',
      type: tx.type || 'expense',
      amount: parseFloat(tx.amount) || 0,
      account: tx.account || 'Primary Checking',
      accountId: tx.accountId || null,
      destinationAccount: tx.destinationAccount || null,
      destinationAccountId: tx.destinationAccountId || null,
      status: tx.status || 'cleared'
    };

    const prevState = { ...this.state };
    const transactions = [newTx, ...this.state.transactions];
    const accounts = this._applyTransactionToAccounts(this.state.accounts, newTx, 1);

    this.state = { ...this.state, transactions, accounts };

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const savePromise = this._executeDurableMutation({
      prevState,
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
        accounts: this._applyTransactionToAccounts(cur.accounts, newTx, -1)
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        newTx,
        affectedAccounts.map(a => ({ store: 'accounts', record: a }))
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

    const prevState = { ...this.state };
    const newTxs = rawRecords.map((tx, idx) => ({
      id: tx.id || `tx_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      date: tx.date || new Date().toISOString().split('T')[0],
      description: tx.description || 'Imported Entry',
      category: tx.category || 'General',
      type: tx.type || 'expense',
      amount: parseFloat(tx.amount) || 0,
      account: tx.account || 'Primary Checking',
      accountId: tx.accountId || null,
      destinationAccount: tx.destinationAccount || null,
      destinationAccountId: tx.destinationAccountId || null,
      status: tx.status || 'cleared'
    }));

    let accounts = this.state.accounts;
    for (const tx of newTxs) {
      accounts = this._applyTransactionToAccounts(accounts, tx, 1);
    }

    const transactions = [...newTxs, ...this.state.transactions];
    this.state = { ...this.state, transactions, accounts };

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const newIds = new Set(newTxs.map(t => t.id));
    const saveRes = await this._executeDurableMutation({
      prevState,
      pendingTitle: 'Importing Transactions...',
      pendingMessage: `Persisting ${newTxs.length} imported transactions...`,
      committedTitle: 'CSV Import Committed',
      committedMessage: `Committed ${newTxs.length} transactions to IndexedDB.`,
      committedType: 'success',
      failureMessage: `Import of ${newTxs.length} transactions could NOT be saved`,
      resultKey: 'transactions',
      resultRecord: newTxs,
      rollbackUpdater: (cur) => {
        let revertedAccs = cur.accounts;
        for (const tx of newTxs) {
          revertedAccs = this._applyTransactionToAccounts(revertedAccs, tx, -1);
        }
        return {
          ...cur,
          transactions: cur.transactions.filter(t => !newIds.has(t.id)),
          accounts: revertedAccs
        };
      },
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        newTxs,
        affectedAccounts.map(a => ({ store: 'accounts', record: a }))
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

    const prevState = { ...this.state };

    let accounts = this._applyTransactionToAccounts(this.state.accounts, oldTx, -1);
    const mergedTx = {
      ...oldTx,
      ...updatedTx,
      amount: updatedTx.amount !== undefined ? parseFloat(updatedTx.amount) : oldTx.amount
    };
    accounts = this._applyTransactionToAccounts(accounts, mergedTx, 1);

    const transactions = this.state.transactions.map(tx => tx.id === id ? mergedTx : tx);
    this.state = { ...this.state, transactions, accounts };

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Updating Transaction...',
      pendingMessage: `Updating record details for ${mergedTx.description || id}.`,
      committedTitle: 'Transaction Updated',
      committedMessage: `Committed changes for ${mergedTx.description || id}.`,
      committedType: 'info',
      failureMessage: `Update for "${mergedTx.description || id}" could NOT be saved`,
      resultKey: 'transaction',
      resultRecord: mergedTx,
      rollbackUpdater: (cur) => {
        const curTx = cur.transactions.find(t => t.id === id);
        let revertedAccs = curTx ? this._applyTransactionToAccounts(cur.accounts, curTx, -1) : cur.accounts;
        revertedAccs = this._applyTransactionToAccounts(revertedAccs, oldTx, 1);
        return {
          ...cur,
          transactions: cur.transactions.map(t => t.id === id ? oldTx : t),
          accounts: revertedAccs
        };
      },
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        mergedTx,
        affectedAccounts.map(a => ({ store: 'accounts', record: a }))
      )
    });

    mergedTx.savePromise = savePromise;
    return mergedTx;
  }

  async editTransactionAsync(id, updatedTx) {
    const res = this.editTransaction(id, updatedTx);
    if (!res) return { success: false, error: 'Transaction not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteTransaction(id) {
    const target = this.state.transactions.find(tx => tx.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const transactions = this.state.transactions.filter(tx => tx.id !== id);
    const accounts = this._applyTransactionToAccounts(this.state.accounts, target, -1);

    this.state = { ...this.state, transactions, accounts };

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Removing Transaction...',
      pendingMessage: `Removing ${target.description} from ledger...`,
      committedTitle: 'Transaction Removed',
      committedMessage: `Removed ${target.description} from ledger and adjusted account balance.`,
      committedType: 'warning',
      failureMessage: `Removal of transaction "${target.description}" could NOT be saved`,
      rollbackUpdater: (cur) => ({
        ...cur,
        transactions: [target, ...cur.transactions],
        accounts: this._applyTransactionToAccounts(cur.accounts, target, 1)
      }),
      persistCall: () => storage.persistEntityMutation(
        'transactions',
        null,
        affectedAccounts.map(a => ({ store: 'accounts', record: a })),
        [{ store: 'transactions', id }]
      )
    });

    return { id, description: target.description, savePromise };
  }

  async deleteTransactionAsync(id) {
    const res = this.deleteTransaction(id);
    if (!res) return { success: false, error: 'Transaction not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Accounts Actions ---
  addAccount(acc) {
    const newAcc = {
      id: acc.id || `acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: acc.name || 'New Account',
      type: acc.type || 'checking',
      balance: parseFloat(acc.balance) || 0,
      accountNumber: acc.accountNumber || (acc.mask ? `•••• ${acc.mask}` : '•••• 0000'),
      institution: acc.institution || acc.name || 'Financial Institution',
      isPrimary: Boolean(acc.isPrimary)
    };

    const prevState = { ...this.state };
    const accounts = [...this.state.accounts, newAcc];
    this.state = { ...this.state, accounts };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Connecting Account...',
      pendingMessage: `Saving ${newAcc.name} (${newAcc.type})...`,
      committedTitle: 'Account Connected',
      committedMessage: `Connected ${newAcc.name} (${newAcc.type}) with balance of $${newAcc.balance.toFixed(2)}.`,
      committedType: 'success',
      failureMessage: `Account connection for "${newAcc.name}" could NOT be saved`,
      resultKey: 'account',
      resultRecord: newAcc,
      rollbackUpdater: (cur) => ({
        ...cur,
        accounts: cur.accounts.filter(a => a.id !== newAcc.id)
      }),
      persistCall: () => storage.persistEntityMutation('accounts', newAcc)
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

    const prevState = { ...this.state };
    const updated = {
      ...oldAcc,
      ...updatedAcc,
      balance: updatedAcc.balance !== undefined ? parseFloat(updatedAcc.balance) : oldAcc.balance
    };

    const accounts = this.state.accounts.map(acc => acc.id === id ? updated : acc);
    this.state = { ...this.state, accounts };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Updating Account...',
      pendingMessage: `Updating account details for ${updated.name || id}...`,
      committedTitle: 'Account Updated',
      committedMessage: `Committed updates for ${updated.name || id}.`,
      committedType: 'info',
      failureMessage: `Account update for "${updated.name || id}" could NOT be saved`,
      resultKey: 'account',
      resultRecord: updated,
      rollbackUpdater: (cur) => ({
        ...cur,
        accounts: cur.accounts.map(a => a.id === id ? oldAcc : a)
      }),
      persistCall: () => storage.persistEntityMutation('accounts', updated)
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editAccountAsync(id, updatedAcc) {
    const res = this.editAccount(id, updatedAcc);
    if (!res) return { success: false, error: 'Account not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteAccount(id) {
    const target = this.state.accounts.find(a => a.id === id);
    if (!target) return false;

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

    const prevState = { ...this.state };
    const accounts = this.state.accounts.filter(a => a.id !== id);
    this.state = { ...this.state, accounts };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Disconnecting Account...',
      pendingMessage: `Removing ${target.name} from portfolio...`,
      committedTitle: 'Account Disconnected',
      committedMessage: `Removed ${target.name} from portfolio.`,
      committedType: 'warning',
      failureMessage: `Account deletion for "${target.name}" could NOT be saved`,
      rollbackUpdater: (cur) => ({
        ...cur,
        accounts: [...cur.accounts, target]
      }),
      persistCall: () => storage.deleteEntity('accounts', id)
    });

    return { id, name: target.name, savePromise };
  }

  async deleteAccountAsync(id) {
    const res = this.deleteAccount(id);
    if (!res) {
      return {
        success: false,
        error: 'Account not found or has dependent transactions/recurring obligations'
      };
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

    const prevState = { ...this.state };
    const recurring = [...(this.state.recurring || []), newRec];
    this.state = { ...this.state, recurring };

    const savePromise = this._executeDurableMutation({
      prevState,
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
      persistCall: () => storage.persistEntityMutation('recurring', newRec)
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

    const prevState = { ...this.state };
    const updated = {
      ...oldRec,
      ...updatedRec,
      amount: updatedRec.amount !== undefined ? parseFloat(updatedRec.amount) : oldRec.amount
    };

    const recurring = (this.state.recurring || []).map(r => r.id === id ? updated : r);
    this.state = { ...this.state, recurring };

    const savePromise = this._executeDurableMutation({
      prevState,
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
        recurring: (cur.recurring || []).map(r => r.id === id ? oldRec : r)
      }),
      persistCall: () => storage.persistEntityMutation('recurring', updated)
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editRecurringAsync(id, updatedRec) {
    const res = this.editRecurring(id, updatedRec);
    if (!res) return { success: false, error: 'Recurring obligation not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteRecurring(id) {
    const target = (this.state.recurring || []).find(r => r.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const recurring = (this.state.recurring || []).filter(r => r.id !== id);
    this.state = { ...this.state, recurring };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Removing Recurring Rule...',
      pendingMessage: `Removing ${target.name}...`,
      committedTitle: 'Recurring Removed',
      committedMessage: `Removed ${target.name} from subscription tracking.`,
      committedType: 'warning',
      failureMessage: `Failed to remove recurring rule "${target.name}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        recurring: [...(cur.recurring || []), target]
      }),
      persistCall: () => storage.deleteEntity('recurring', id)
    });

    return { id, name: target.name, savePromise };
  }

  async deleteRecurringAsync(id) {
    const res = this.deleteRecurring(id);
    if (!res) return { success: false, error: 'Recurring obligation not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  toggleRecurringStatus(id) {
    const oldRec = (this.state.recurring || []).find(r => r.id === id);
    if (!oldRec) return false;

    const prevState = { ...this.state };
    const nextStatus = oldRec.status === 'active' ? 'paused' : 'active';
    const updated = { ...oldRec, status: nextStatus };

    const recurring = (this.state.recurring || []).map(r => r.id === id ? updated : r);
    this.state = { ...this.state, recurring };

    const savePromise = this._executeDurableMutation({
      prevState,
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
        recurring: (cur.recurring || []).map(r => r.id === id ? oldRec : r)
      }),
      persistCall: () => storage.persistEntityMutation('recurring', updated)
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async toggleRecurringStatusAsync(id) {
    const res = this.toggleRecurringStatus(id);
    if (!res) return { success: false, error: 'Recurring obligation not found' };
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
      period: budget.period || '2026-08'
    };

    const prevState = { ...this.state };
    const budgets = [...this.state.budgets, newBudget];
    this.state = { ...this.state, budgets };

    const savePromise = this._executeDurableMutation({
      prevState,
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
      persistCall: () => storage.persistEntityMutation('budgets', newBudget)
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

    const prevState = { ...this.state };
    const updated = { ...oldBudget, ...updatedBudget };
    const budgets = this.state.budgets.map(bgt => bgt.id === id ? updated : bgt);
    this.state = { ...this.state, budgets };

    const savePromise = this._executeDurableMutation({
      prevState,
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
        budgets: cur.budgets.map(b => b.id === id ? oldBudget : b)
      }),
      persistCall: () => storage.persistEntityMutation('budgets', updated)
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editBudgetAsync(id, updatedBudget) {
    const res = this.editBudget(id, updatedBudget);
    if (!res) return { success: false, error: 'Budget not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteBudget(id) {
    const target = this.state.budgets.find(b => b.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const budgets = this.state.budgets.filter(b => b.id !== id);
    this.state = { ...this.state, budgets };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Deleting Budget...',
      pendingMessage: `Removing ${target.category} budget limit...`,
      committedTitle: 'Budget Deleted',
      committedMessage: `Removed ${target.category} budget limit.`,
      committedType: 'warning',
      failureMessage: `Failed to delete budget "${target.category}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        budgets: [...cur.budgets, target]
      }),
      persistCall: () => storage.deleteEntity('budgets', id)
    });

    return { id, category: target.category, savePromise };
  }

  async deleteBudgetAsync(id) {
    const res = this.deleteBudget(id);
    if (!res) return { success: false, error: 'Budget not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  // --- Goals Actions ---
  addGoal(goal) {
    const newGoal = {
      id: goal.id || `gol_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: goal.title || goal.name || 'New Savings Vault',
      name: goal.name || goal.title || 'New Savings Vault',
      targetAmount: parseFloat(goal.targetAmount) || 1000,
      currentAmount: parseFloat(goal.currentAmount) || 0,
      targetDate: goal.targetDate || goal.deadline || '2026-12-31',
      category: goal.category || 'Savings'
    };

    const prevState = { ...this.state };
    const goals = [...this.state.goals, newGoal];
    this.state = { ...this.state, goals };

    const savePromise = this._executeDurableMutation({
      prevState,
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
      persistCall: () => storage.persistEntityMutation('goals', newGoal)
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

    const prevState = { ...this.state };
    const updated = {
      ...oldGoal,
      ...updatedGoal,
      targetAmount: updatedGoal.targetAmount !== undefined ? parseFloat(updatedGoal.targetAmount) : oldGoal.targetAmount,
      currentAmount: updatedGoal.currentAmount !== undefined ? parseFloat(updatedGoal.currentAmount) : oldGoal.currentAmount
    };

    const goals = (this.state.goals || []).map(g => g.id === id ? updated : g);
    this.state = { ...this.state, goals };

    const savePromise = this._executeDurableMutation({
      prevState,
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
        goals: (cur.goals || []).map(g => g.id === id ? oldGoal : g)
      }),
      persistCall: () => storage.persistEntityMutation('goals', updated)
    });

    updated.savePromise = savePromise;
    return updated;
  }

  async editGoalAsync(id, updatedGoal) {
    const res = this.editGoal(id, updatedGoal);
    if (!res) return { success: false, error: 'Goal not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  contributeGoal(id, amount, accountId = null) {
    const numericAmount = parseFloat(amount) || 0;
    if (numericAmount <= 0) return false;

    const oldGoal = this.state.goals.find(g => g.id === id);
    if (!oldGoal) return false;

    const prevState = { ...this.state };
    let sourceAccountName = 'Primary Checking';
    let affectedAcc = null;
    let oldAccSnapshot = null;

    const accounts = this.state.accounts.map(acc => {
      const isTarget = accountId
        ? (acc.id === accountId || acc.name === accountId)
        : (acc.isPrimary || acc.type === 'checking');
      if (isTarget && !affectedAcc) {
        sourceAccountName = acc.name;
        oldAccSnapshot = acc;
        affectedAcc = { ...acc, balance: Math.round((acc.balance - numericAmount) * 100) / 100 };
        return affectedAcc;
      }
      return acc;
    });

    const targetGoal = { ...oldGoal, currentAmount: Math.round((oldGoal.currentAmount + numericAmount) * 100) / 100 };
    const goals = this.state.goals.map(g => g.id === id ? targetGoal : g);

    this.state = { ...this.state, goals, accounts };

    const isComplete = targetGoal.currentAmount >= targetGoal.targetAmount;
    const related = affectedAcc ? [{ store: 'accounts', record: affectedAcc }] : [];

    const savePromise = this._executeDurableMutation({
      prevState,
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
        goals: cur.goals.map(g => g.id === id ? oldGoal : g),
        accounts: oldAccSnapshot
          ? cur.accounts.map(a => a.id === oldAccSnapshot.id ? oldAccSnapshot : a)
          : cur.accounts
      }),
      persistCall: () => storage.persistEntityMutation('goals', targetGoal, related)
    });

    targetGoal.savePromise = savePromise;
    return targetGoal;
  }

  async contributeGoalAsync(id, amount, accountId = null) {
    const res = this.contributeGoal(id, amount, accountId);
    if (!res) return { success: false, error: 'Goal not found or invalid contribution amount' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
  }

  deleteGoal(id) {
    const target = this.state.goals.find(g => g.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const goals = this.state.goals.filter(g => g.id !== id);
    this.state = { ...this.state, goals };

    const savePromise = this._executeDurableMutation({
      prevState,
      pendingTitle: 'Removing Goal Vault...',
      pendingMessage: `Removing ${target.title}...`,
      committedTitle: 'Goal Vault Removed',
      committedMessage: `Removed ${target.title} from goal vaults.`,
      committedType: 'warning',
      failureMessage: `Failed to delete goal "${target.title}"`,
      rollbackUpdater: (cur) => ({
        ...cur,
        goals: [...cur.goals, target]
      }),
      persistCall: () => storage.deleteEntity('goals', id)
    });

    return { id, title: target.title, savePromise };
  }

  async deleteGoalAsync(id) {
    const res = this.deleteGoal(id);
    if (!res) return { success: false, error: 'Goal not found' };
    const saveRes = await res.savePromise;
    return { ...res, ...saveRes };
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
