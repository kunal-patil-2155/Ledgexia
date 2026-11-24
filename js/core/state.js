/**
 * Ledgexia Central Application State Management Engine
 * Single Source of Truth for Reactive State and Telemetry.
 * Upgraded to durable asynchronous persistence contract with optimistic UI,
 * rollback on failure, discrete entity mutations, and relational integrity.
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
   * @returns {Promise<{success: boolean, error?: string}>}
   */
  setState(partialState, persist = true) {
    const prevState = { ...this.state };
    this.state = {
      ...this.state,
      ...partialState,
      user: { ...this.state.user, ...(partialState.user || {}) },
      ui: { ...this.state.ui, ...(partialState.ui || {}) },
      settings: { ...this.state.settings, ...(partialState.settings || {}) }
    };

    // Synchronous optimistic UI update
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
        } else {
          // Persistence failed: rollback optimistic UI state
          this.state = prevState;
          this.persistenceStatus = 'ERROR';
          this.notify();
          return { success: false, error: result?.error || 'Database write failed' };
        }
      } catch (err) {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        this.notify();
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

  /**
   * Subscribe listener callback to state updates
   */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Notify all subscriber callbacks
   */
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
    
    // Update account balances
    const accounts = this.state.accounts.map(acc => {
      const isSource = (acc.id === newTx.accountId || acc.name === newTx.account || acc.id === newTx.account);
      const isDest = (acc.id === newTx.destinationAccountId || acc.name === newTx.destinationAccount || acc.id === newTx.destinationAccount);

      if (newTx.type === 'transfer') {
        if (isSource) {
          const delta = this.isLiabilityAccount(acc) ? newTx.amount : -newTx.amount;
          return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
        }
        if (isDest) {
          const delta = this.isLiabilityAccount(acc) ? -newTx.amount : newTx.amount;
          return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
        }
      } else if (isSource) {
        const delta = this.calculateAccountDelta(acc, newTx.type, newTx.amount);
        return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
      }
      return acc;
    });

    this.state = { ...this.state, transactions, accounts };
    this.persistenceStatus = 'PENDING';

    // Synchronous optimistic notification with durability state
    const notif = this.addNotification({
      title: 'Transaction Added',
      message: `Recorded ${newTx.type}: ${newTx.description} ($${newTx.amount.toFixed(2)})`,
      type: 'info',
      durability: 'pending'
    });

    // Discrete atomic mutation: put newTx to transactions store, and update affected account(s)
    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const savePromise = storage.persistEntityMutation(
      'transactions',
      newTx,
      affectedAccounts.map(a => ({ store: 'accounts', record: a }))
    ).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, transaction: newTx };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Transaction "${newTx.description}" could NOT be saved to the database. Reverted in-memory state.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database write failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Transaction write error: ${err.message}. Reverted in-memory state.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    newTx.savePromise = savePromise;
    return newTx;
  }

  async addTransactionAsync(tx) {
    const newTx = this.addTransaction(tx);
    const saveRes = await newTx.savePromise;
    return { ...newTx, ...saveRes };
  }

  editTransaction(id, updatedTx) {
    const oldTx = this.state.transactions.find(tx => tx.id === id);
    if (!oldTx) return false;

    const prevState = { ...this.state };

    // 1. Reverse oldTx effect on accounts
    let accounts = this.state.accounts.map(acc => {
      const isOldSource = (acc.id === oldTx.accountId || acc.name === oldTx.account || acc.id === oldTx.account);
      const isOldDest = (acc.id === oldTx.destinationAccountId || acc.name === oldTx.destinationAccount || acc.id === oldTx.destinationAccount);

      if (oldTx.type === 'transfer') {
        if (isOldSource) {
          const reverseDelta = this.isLiabilityAccount(acc) ? -oldTx.amount : oldTx.amount;
          return { ...acc, balance: Math.round((acc.balance + reverseDelta) * 100) / 100 };
        }
        if (isOldDest) {
          const reverseDelta = this.isLiabilityAccount(acc) ? oldTx.amount : -oldTx.amount;
          return { ...acc, balance: Math.round((acc.balance + reverseDelta) * 100) / 100 };
        }
      } else if (isOldSource) {
        const delta = this.calculateAccountDelta(acc, oldTx.type, oldTx.amount);
        return { ...acc, balance: Math.round((acc.balance - delta) * 100) / 100 };
      }
      return acc;
    });

    // 2. Compute merged transaction
    const mergedTx = {
      ...oldTx,
      ...updatedTx,
      amount: updatedTx.amount !== undefined ? parseFloat(updatedTx.amount) : oldTx.amount
    };

    // 3. Apply mergedTx effect on accounts
    accounts = accounts.map(acc => {
      const isNewSource = (acc.id === mergedTx.accountId || acc.name === mergedTx.account || acc.id === mergedTx.account);
      const isNewDest = (acc.id === mergedTx.destinationAccountId || acc.name === mergedTx.destinationAccount || acc.id === mergedTx.destinationAccount);

      if (mergedTx.type === 'transfer') {
        if (isNewSource) {
          const delta = this.isLiabilityAccount(acc) ? mergedTx.amount : -mergedTx.amount;
          return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
        }
        if (isNewDest) {
          const delta = this.isLiabilityAccount(acc) ? -mergedTx.amount : mergedTx.amount;
          return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
        }
      } else if (isNewSource) {
        const delta = this.calculateAccountDelta(acc, mergedTx.type, mergedTx.amount);
        return { ...acc, balance: Math.round((acc.balance + delta) * 100) / 100 };
      }
      return acc;
    });

    const transactions = this.state.transactions.map(tx => tx.id === id ? mergedTx : tx);
    this.state = { ...this.state, transactions, accounts };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Transaction Updated',
      message: `Updated record details for ${mergedTx.description || id}.`,
      type: 'info',
      durability: 'pending'
    });

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    const savePromise = storage.persistEntityMutation(
      'transactions',
      mergedTx,
      affectedAccounts.map(a => ({ store: 'accounts', record: a }))
    ).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, transaction: mergedTx };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Your update for ${mergedTx.description || id} could NOT be saved to the database. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database write failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Update error: ${err.message}. Reverted.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    mergedTx.savePromise = savePromise;
    return mergedTx;
  }

  async editTransactionAsync(id, updatedTx) {
    const res = this.editTransaction(id, updatedTx);
    const saveRes = res && res.savePromise ? await res.savePromise : null;
    return { ...(res || {}), ...(saveRes || {}) };
  }

  deleteTransaction(id) {
    const target = this.state.transactions.find(tx => tx.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const transactions = this.state.transactions.filter(tx => tx.id !== id);
    
    // Balance reconciliation: reverse the transaction's effect on account
    let accounts = this.state.accounts.map(acc => {
      const isSource = (acc.id === target.accountId || acc.name === target.account || acc.id === target.account);
      const isDest = (acc.id === target.destinationAccountId || acc.name === target.destinationAccount || acc.id === target.destinationAccount);

      if (target.type === 'transfer') {
        if (isSource) {
          const reverseDelta = this.isLiabilityAccount(acc) ? -target.amount : target.amount;
          return { ...acc, balance: Math.round((acc.balance + reverseDelta) * 100) / 100 };
        }
        if (isDest) {
          const reverseDelta = this.isLiabilityAccount(acc) ? target.amount : -target.amount;
          return { ...acc, balance: Math.round((acc.balance + reverseDelta) * 100) / 100 };
        }
      } else if (isSource) {
        const delta = this.calculateAccountDelta(acc, target.type, target.amount);
        return { ...acc, balance: Math.round((acc.balance - delta) * 100) / 100 };
      }
      return acc;
    });

    this.state = { ...this.state, transactions, accounts };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Transaction Removed',
      message: `Removed ${target.description} from ledger and adjusted account balance.`,
      type: 'warning',
      durability: 'pending'
    });

    const affectedAccounts = accounts.filter(acc => {
      const oldAcc = prevState.accounts.find(oa => oa.id === acc.id);
      return !oldAcc || oldAcc.balance !== acc.balance;
    });

    // Discrete atomic mutation: delete tx from transactions store, and update modified account(s)
    const savePromise = storage.persistEntityMutation(
      'transactions',
      null,
      affectedAccounts.map(a => ({ store: 'accounts', record: a })),
      [{ store: 'transactions', id }]
    ).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Removal of transaction could NOT be saved to the database. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database delete failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Removal error: ${err.message}. Reverted.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    return { id, description: target.description, savePromise };
  }

  async deleteTransactionAsync(id) {
    const res = this.deleteTransaction(id);
    const saveRes = res && res.savePromise ? await res.savePromise : null;
    return { ...(res || {}), ...(saveRes || {}) };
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
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Account Connected',
      message: `Connected ${newAcc.name} (${newAcc.type}) with balance of $${newAcc.balance.toFixed(2)}.`,
      type: 'success',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('accounts', newAcc).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, account: newAcc };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Account connection for ${newAcc.name} could NOT be saved to the database. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database write failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account write error: ${err.message}. Reverted.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    newAcc.savePromise = savePromise;
    return newAcc;
  }

  async addAccountAsync(acc) {
    const res = this.addAccount(acc);
    if (res && res.savePromise) await res.savePromise;
    return res;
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
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Account Updated',
      message: `Updated account details for ${updated.name || id}.`,
      type: 'info',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('accounts', updated).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, account: updated };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Account update for ${updated.name || id} could NOT be saved to the database. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database write failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account update error: ${err.message}. Reverted.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    updated.savePromise = savePromise;
    return updated;
  }

  async editAccountAsync(id, updatedAcc) {
    const res = this.editAccount(id, updatedAcc);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  deleteAccount(id) {
    const target = this.state.accounts.find(a => a.id === id);
    if (!target) return false;

    // Relational Integrity: safely reject deletion if transactions reference this account
    const dependentTx = (this.state.transactions || []).find(tx => 
      tx.accountId === id || 
      tx.destinationAccountId === id || 
      tx.account === target.name || 
      tx.destinationAccount === target.name
    );

    if (dependentTx) {
      this.addNotification({
        title: 'Cannot Delete Account',
        message: `Account "${target.name}" cannot be deleted because it has active transactions associated with it. Reassign or delete those transactions first.`,
        type: 'error'
      });
      return false;
    }

    const prevState = { ...this.state };
    const accounts = this.state.accounts.filter(a => a.id !== id);
    this.state = { ...this.state, accounts };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Account Disconnected',
      message: `Removed ${target.name} from portfolio.`,
      type: 'warning',
      durability: 'pending'
    });

    const savePromise = storage.deleteEntity('accounts', id).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Account deletion for ${target.name} could NOT be saved to the database. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error || 'Database delete failed' };
      }
    }).catch(err => {
      this.state = prevState;
      this.persistenceStatus = 'ERROR';
      if (notif) notif.durability = 'failed';
      this.notify();
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account deletion error: ${err.message}. Reverted.`,
        type: 'error'
      });
      return { success: false, error: err.message };
    });

    this.pendingPersistence = savePromise;
    return { id, name: target.name, savePromise };
  }

  async deleteAccountAsync(id) {
    const res = this.deleteAccount(id);
    if (res && res.savePromise) await res.savePromise;
    return res;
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
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Recurring Schedule Added',
      message: `Created ${newRec.frequency} obligation "${newRec.name}" ($${newRec.amount.toFixed(2)}).`,
      type: 'success',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('recurring', newRec).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, recurring: newRec };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        this.addNotification({
          title: 'Persistence Failed',
          message: `Failed to save recurring obligation. Reverted.`,
          type: 'error'
        });
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    newRec.savePromise = savePromise;
    return newRec;
  }

  async addRecurringAsync(rec) {
    const res = this.addRecurring(rec);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  editRecurring(id, updatedRec) {
    const prevState = { ...this.state };
    let updated = null;
    const recurring = (this.state.recurring || []).map(r => {
      if (r.id === id) {
        updated = {
          ...r,
          ...updatedRec,
          amount: updatedRec.amount !== undefined ? parseFloat(updatedRec.amount) : r.amount
        };
        return updated;
      }
      return r;
    });

    if (!updated) return false;

    this.state = { ...this.state, recurring };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Recurring Updated',
      message: `Updated recurring rule for ${updated.name || id}.`,
      type: 'info',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('recurring', updated).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, recurring: updated };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    updated.savePromise = savePromise;
    return updated;
  }

  async editRecurringAsync(id, updatedRec) {
    const res = this.editRecurring(id, updatedRec);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  deleteRecurring(id) {
    const target = (this.state.recurring || []).find(r => r.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const recurring = (this.state.recurring || []).filter(r => r.id !== id);
    this.state = { ...this.state, recurring };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Recurring Removed',
      message: `Removed ${target.name} from subscription tracking.`,
      type: 'warning',
      durability: 'pending'
    });

    const savePromise = storage.deleteEntity('recurring', id).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    return { id, name: target.name, savePromise };
  }

  async deleteRecurringAsync(id) {
    const res = this.deleteRecurring(id);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  toggleRecurringStatus(id) {
    let updated = null;
    const recurring = (this.state.recurring || []).map(r => {
      if (r.id === id) {
        const nextStatus = r.status === 'active' ? 'paused' : 'active';
        updated = { ...r, status: nextStatus };
        return updated;
      }
      return r;
    });

    if (!updated) return false;

    this.state = { ...this.state, recurring };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: `Subscription ${updated.status === 'active' ? 'Resumed' : 'Paused'}`,
      message: `${updated.name} schedule is now ${updated.status}.`,
      type: 'info',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('recurring', updated).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, recurring: updated };
      }
    });

    this.pendingPersistence = savePromise;
    updated.savePromise = savePromise;
    return updated;
  }

  async toggleRecurringStatusAsync(id) {
    const res = this.toggleRecurringStatus(id);
    if (res && res.savePromise) await res.savePromise;
    return res;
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
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Budget Created',
      message: `Created budget limit of $${newBudget.limit} for ${newBudget.category}.`,
      type: 'success',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('budgets', newBudget).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, budget: newBudget };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    newBudget.savePromise = savePromise;
    return newBudget;
  }

  async addBudgetAsync(budget) {
    const res = this.addBudget(budget);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  editBudget(id, updatedBudget) {
    const prevState = { ...this.state };
    let updated = null;
    const budgets = this.state.budgets.map(bgt => {
      if (bgt.id === id) {
        updated = { ...bgt, ...updatedBudget };
        return updated;
      }
      return bgt;
    });

    if (!updated) return false;

    this.state = { ...this.state, budgets };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Budget Updated',
      message: `Updated limit for ${updated.category || 'Category'}.`,
      type: 'info',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('budgets', updated).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, budget: updated };
      }
    });

    this.pendingPersistence = savePromise;
    updated.savePromise = savePromise;
    return updated;
  }

  async editBudgetAsync(id, updatedBudget) {
    const res = this.editBudget(id, updatedBudget);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  deleteBudget(id) {
    const target = this.state.budgets.find(b => b.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const budgets = this.state.budgets.filter(b => b.id !== id);
    this.state = { ...this.state, budgets };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Budget Deleted',
      message: `Removed ${target.category} budget limit.`,
      type: 'warning',
      durability: 'pending'
    });

    const savePromise = storage.deleteEntity('budgets', id).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    return { id, category: target.category, savePromise };
  }

  async deleteBudgetAsync(id) {
    const res = this.deleteBudget(id);
    if (res && res.savePromise) await res.savePromise;
    return res;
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
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Savings Goal Vault Created',
      message: `Created goal "${newGoal.title}" with target $${newGoal.targetAmount}.`,
      type: 'success',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('goals', newGoal).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, goal: newGoal };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    newGoal.savePromise = savePromise;
    return newGoal;
  }

  async addGoalAsync(goal) {
    const res = this.addGoal(goal);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  editGoal(id, updatedGoal) {
    const prevState = { ...this.state };
    let updated = null;
    const goals = (this.state.goals || []).map(g => {
      if (g.id === id) {
        updated = {
          ...g,
          ...updatedGoal,
          targetAmount: updatedGoal.targetAmount !== undefined ? parseFloat(updatedGoal.targetAmount) : g.targetAmount,
          currentAmount: updatedGoal.currentAmount !== undefined ? parseFloat(updatedGoal.currentAmount) : g.currentAmount
        };
        return updated;
      }
      return g;
    });

    if (!updated) return false;

    this.state = { ...this.state, goals };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Goal Vault Updated',
      message: `Updated details for ${updated.title || 'Goal Vault'}.`,
      type: 'info',
      durability: 'pending'
    });

    const savePromise = storage.persistEntityMutation('goals', updated).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, goal: updated };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    updated.savePromise = savePromise;
    return updated;
  }

  async editGoalAsync(id, updatedGoal) {
    const res = this.editGoal(id, updatedGoal);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  contributeGoal(id, amount, accountId = null) {
    const numericAmount = parseFloat(amount) || 0;
    if (numericAmount <= 0) return;

    const prevState = { ...this.state };
    let sourceAccountName = 'Primary Checking';
    let affectedAcc = null;

    const accounts = this.state.accounts.map(acc => {
      const isTarget = accountId 
        ? (acc.id === accountId || acc.name === accountId)
        : (acc.isPrimary || acc.type === 'checking');
      if (isTarget) {
        sourceAccountName = acc.name;
        affectedAcc = { ...acc, balance: Math.round((acc.balance - numericAmount) * 100) / 100 };
        return affectedAcc;
      }
      return acc;
    });

    let targetGoal = null;
    const goals = this.state.goals.map(g => {
      if (g.id === id) {
        const newAmt = g.currentAmount + numericAmount;
        targetGoal = { ...g, currentAmount: newAmt };
        return targetGoal;
      }
      return g;
    });

    if (!targetGoal) return;

    this.state = { ...this.state, goals, accounts };
    this.persistenceStatus = 'PENDING';

    const isComplete = targetGoal.currentAmount >= targetGoal.targetAmount;
    const notif = this.addNotification({
      title: isComplete ? 'Goal Milestone Achieved!' : 'Vault Contribution',
      message: isComplete 
        ? `Congratulations! You reached your target for ${targetGoal.title}!` 
        : `Contributed $${numericAmount.toFixed(2)} from ${sourceAccountName} to ${targetGoal.title}. (${((targetGoal.currentAmount / targetGoal.targetAmount) * 100).toFixed(0)}% reached)`,
      type: isComplete ? 'success' : 'info',
      durability: 'pending'
    });

    const related = affectedAcc ? [{ store: 'accounts', record: affectedAcc }] : [];

    const savePromise = storage.persistEntityMutation('goals', targetGoal, related).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true, goal: targetGoal };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    targetGoal.savePromise = savePromise;
    return targetGoal;
  }

  async contributeGoalAsync(id, amount, accountId = null) {
    const res = this.contributeGoal(id, amount, accountId);
    if (res && res.savePromise) await res.savePromise;
    return res;
  }

  deleteGoal(id) {
    const target = this.state.goals.find(g => g.id === id);
    if (!target) return false;

    const prevState = { ...this.state };
    const goals = this.state.goals.filter(g => g.id !== id);
    this.state = { ...this.state, goals };
    this.persistenceStatus = 'PENDING';

    const notif = this.addNotification({
      title: 'Goal Vault Removed',
      message: `Removed ${target.title} from goal vaults.`,
      type: 'warning',
      durability: 'pending'
    });

    const savePromise = storage.deleteEntity('goals', id).then(res => {
      if (res && res.success !== false) {
        this.persistenceStatus = 'SAVED';
        if (notif) notif.durability = 'committed';
        storage.persistState(this.state).catch(() => {});
        return { success: true };
      } else {
        this.state = prevState;
        this.persistenceStatus = 'ERROR';
        if (notif) notif.durability = 'failed';
        this.notify();
        return { success: false, error: res?.error };
      }
    });

    this.pendingPersistence = savePromise;
    return { id, title: target.title, savePromise };
  }

  async deleteGoalAsync(id) {
    const res = this.deleteGoal(id);
    if (res && res.savePromise) await res.savePromise;
    return res;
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
