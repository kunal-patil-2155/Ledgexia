/**
 * Ledgexia Central Application State Management Store
 * Implements reactive Pub/Sub state container with local persistence & cross-tab sync.
 */

import { storage } from '../data/storage.js';
import { CONFIG } from './config.js';

class Store {
  constructor() {
    this.state = {
      user: {
        name: 'Alex Mercer',
        role: 'Premium Member',
        avatar: 'LX'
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
        theme: 'dark',
        currency: 'USD',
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
        chartMode: 'bar'
      }
    };

    this.listeners = new Set();
    this.initCrossTabSync();
  }

  /**
   * Initialize cross-tab synchronization via window storage events
   */
  initCrossTabSync() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === CONFIG.STORAGE_KEYS.APP_STATE && e.newValue) {
          try {
            const externalState = JSON.parse(e.newValue);
            this.state = { ...this.state, ...externalState };
            this.notify();
          } catch (err) {
            console.error('[Ledgexia Store] Failed to sync cross-tab state:', err);
          }
        }
      });
    }
  }

  /**
   * Returns deep copy of current state
   */
  getState() {
    return JSON.parse(JSON.stringify(this.state));
  }

  /**
   * Sets state and persists to local storage
   */
  setState(partialState, persist = true) {
    this.state = {
      ...this.state,
      ...partialState,
      user: { ...this.state.user, ...(partialState.user || {}) },
      ui: { ...this.state.ui, ...(partialState.ui || {}) },
      settings: { ...this.state.settings, ...(partialState.settings || {}) }
    };

    let persistSuccess = true;
    if (persist) {
      persistSuccess = this.persist();
    }

    this.notify();
    return persistSuccess;
  }

  persist() {
    return storage.setData(CONFIG.STORAGE_KEYS.APP_STATE, {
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
        // For asset: increases cash (+). For liability (payment towards card): reduces debt (-).
        return isLiability ? -amt : amt;
      case 'expense':
        // For asset: reduces cash (-). For liability (spending on credit): increases debt (+).
        return isLiability ? amt : -amt;
      case 'refund':
        // For asset: refunds cash (+). For liability: credits card/reduces debt (-).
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

    const saved = this.setState({ transactions, accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Your latest change (${newTx.description}) could NOT be saved to the database. It exists in temporary memory only and is awaiting recovery.`,
        type: 'error'
      });
    } else {
      this.addNotification({
        title: 'Transaction Added',
        message: `Recorded ${newTx.type}: ${newTx.description} ($${newTx.amount.toFixed(2)})`,
        type: 'info'
      });
    }

    return newTx;
  }

  editTransaction(id, updatedTx) {
    const oldTx = this.state.transactions.find(tx => tx.id === id);
    if (!oldTx) return;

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
    const saved = this.setState({ transactions, accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Your update for ${mergedTx.description || id} could NOT be saved to the database. It is awaiting recovery.`,
        type: 'error'
      });
    } else {
      this.addNotification({
        title: 'Transaction Updated',
        message: `Updated record details for ${mergedTx.description || id}.`,
        type: 'info'
      });
    }
  }

  deleteTransaction(id) {
    const target = this.state.transactions.find(tx => tx.id === id);
    const transactions = this.state.transactions.filter(tx => tx.id !== id);
    
    // Balance reconciliation: reverse the transaction's effect on account
    let accounts = this.state.accounts;
    if (target) {
      accounts = this.state.accounts.map(acc => {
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
    }

    const saved = this.setState({ transactions, accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Removal of transaction could NOT be saved to the database. It is awaiting recovery.`,
        type: 'error'
      });
    } else if (target) {
      this.addNotification({
        title: 'Transaction Removed',
        message: `Removed ${target.description} from ledger and adjusted account balance.`,
        type: 'warning'
      });
    }
  }

  // --- Accounts Actions ---
  addAccount(acc) {
    const newAcc = {
      id: `acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: acc.name || 'New Account',
      type: acc.type || 'checking',
      balance: parseFloat(acc.balance) || 0,
      accountNumber: acc.accountNumber || (acc.mask ? `•••• ${acc.mask}` : '•••• 0000'),
      institution: acc.institution || acc.name || 'Financial Institution',
      isPrimary: Boolean(acc.isPrimary)
    };
    const accounts = [...this.state.accounts, newAcc];
    const saved = this.setState({ accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account connection for ${newAcc.name} could NOT be saved to the database.`,
        type: 'error'
      });
    } else {
      this.addNotification({
        title: 'Account Connected',
        message: `Connected ${newAcc.name} (${newAcc.type}) with balance of $${newAcc.balance.toFixed(2)}.`,
        type: 'success'
      });
    }
    return newAcc;
  }

  editAccount(id, updatedAcc) {
    const accounts = this.state.accounts.map(acc => {
      if (acc.id === id) {
        return {
          ...acc,
          ...updatedAcc,
          balance: updatedAcc.balance !== undefined ? parseFloat(updatedAcc.balance) : acc.balance
        };
      }
      return acc;
    });
    const saved = this.setState({ accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account update for ${updatedAcc.name || id} could NOT be saved to the database.`,
        type: 'error'
      });
    } else {
      this.addNotification({
        title: 'Account Updated',
        message: `Updated account details for ${updatedAcc.name || id}.`,
        type: 'info'
      });
    }
  }

  deleteAccount(id) {
    const target = this.state.accounts.find(a => a.id === id);
    const accounts = this.state.accounts.filter(a => a.id !== id);
    const saved = this.setState({ accounts });
    if (saved === false) {
      this.addNotification({
        title: 'Persistence Failed',
        message: `Account deletion for ${target ? target.name : id} could NOT be saved to the database.`,
        type: 'error'
      });
    } else if (target) {
      this.addNotification({
        title: 'Account Disconnected',
        message: `Removed ${target.name} from portfolio.`,
        type: 'warning'
      });
    }
  }

  // --- Recurring Actions ---
  addRecurring(rec) {
    const newRec = {
      id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: rec.name || 'Recurring Service',
      amount: parseFloat(rec.amount) || 0,
      frequency: rec.frequency || 'monthly',
      nextDate: rec.nextDate || new Date().toISOString().split('T')[0],
      category: rec.category || 'General',
      accountId: rec.accountId || (this.state.accounts[0] ? this.state.accounts[0].id : 'acc_1'),
      type: rec.type || 'subscription',
      status: rec.status || 'active'
    };
    const recurring = [...(this.state.recurring || []), newRec];
    this.setState({ recurring });
    this.addNotification({
      title: 'Recurring Schedule Added',
      message: `Created ${newRec.frequency} obligation "${newRec.name}" ($${newRec.amount.toFixed(2)}).`,
      type: 'success'
    });
    return newRec;
  }

  editRecurring(id, updatedRec) {
    const recurring = (this.state.recurring || []).map(r => {
      if (r.id === id) {
        return {
          ...r,
          ...updatedRec,
          amount: updatedRec.amount !== undefined ? parseFloat(updatedRec.amount) : r.amount
        };
      }
      return r;
    });
    this.setState({ recurring });
    this.addNotification({
      title: 'Recurring Updated',
      message: `Updated recurring rule for ${updatedRec.name || id}.`,
      type: 'info'
    });
  }

  deleteRecurring(id) {
    const target = (this.state.recurring || []).find(r => r.id === id);
    const recurring = (this.state.recurring || []).filter(r => r.id !== id);
    this.setState({ recurring });
    if (target) {
      this.addNotification({
        title: 'Recurring Removed',
        message: `Removed ${target.name} from subscription tracking.`,
        type: 'warning'
      });
    }
  }

  toggleRecurringStatus(id) {
    const recurring = (this.state.recurring || []).map(r => {
      if (r.id === id) {
        const nextStatus = r.status === 'active' ? 'paused' : 'active';
        return { ...r, status: nextStatus };
      }
      return r;
    });
    const updated = recurring.find(r => r.id === id);
    this.setState({ recurring });
    if (updated) {
      this.addNotification({
        title: `Subscription ${updated.status === 'active' ? 'Resumed' : 'Paused'}`,
        message: `${updated.name} schedule is now ${updated.status}.`,
        type: 'info'
      });
    }
  }

  // --- Budgets Actions ---
  addBudget(budget) {
    const newBudget = {
      id: `bgt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      category: budget.category || 'General',
      allocated: parseFloat(budget.limit || budget.allocated) || 500,
      limit: parseFloat(budget.limit || budget.allocated) || 500,
      spent: 0,
      period: budget.period || '2026-08'
    };

    const budgets = [...this.state.budgets, newBudget];
    this.setState({ budgets });
    this.addNotification({
      title: 'Budget Created',
      message: `Created budget limit of $${newBudget.limit} for ${newBudget.category}.`,
      type: 'success'
    });
    return newBudget;
  }

  editBudget(id, updatedBudget) {
    const budgets = this.state.budgets.map(bgt => bgt.id === id ? { ...bgt, ...updatedBudget } : bgt);
    this.setState({ budgets });
    this.addNotification({
      title: 'Budget Updated',
      message: `Updated limit for ${updatedBudget.category || 'Category'}.`,
      type: 'info'
    });
  }

  deleteBudget(id) {
    const target = this.state.budgets.find(b => b.id === id);
    const budgets = this.state.budgets.filter(b => b.id !== id);
    this.setState({ budgets });
    if (target) {
      this.addNotification({
        title: 'Budget Deleted',
        message: `Removed ${target.category} budget limit.`,
        type: 'warning'
      });
    }
  }

  // --- Goals Actions ---
  addGoal(goal) {
    const newGoal = {
      id: `gol_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: goal.title || 'New Savings Vault',
      targetAmount: parseFloat(goal.targetAmount) || 1000,
      currentAmount: parseFloat(goal.currentAmount) || 0,
      targetDate: goal.targetDate || '2026-12-31',
      category: goal.category || 'Savings'
    };

    const goals = [...this.state.goals, newGoal];
    this.setState({ goals });
    this.addNotification({
      title: 'Savings Goal Vault Created',
      message: `Created goal "${newGoal.title}" with target $${newGoal.targetAmount}.`,
      type: 'success'
    });
    return newGoal;
  }

  contributeGoal(id, amount, accountId = null) {
    const numericAmount = parseFloat(amount) || 0;
    if (numericAmount <= 0) return;

    // Deduct from selected or primary account
    let sourceAccountName = 'Primary Checking';
    const accounts = this.state.accounts.map(acc => {
      const isTarget = accountId 
        ? (acc.id === accountId || acc.name === accountId)
        : (acc.isPrimary || acc.type === 'checking');
      if (isTarget) {
        sourceAccountName = acc.name;
        return { ...acc, balance: Math.round((acc.balance - numericAmount) * 100) / 100 };
      }
      return acc;
    });

    const goals = this.state.goals.map(g => {
      if (g.id === id) {
        const newAmt = g.currentAmount + numericAmount;
        return { ...g, currentAmount: newAmt };
      }
      return g;
    });

    const targetGoal = goals.find(g => g.id === id);
    this.setState({ goals, accounts });
    if (targetGoal) {
      const isComplete = targetGoal.currentAmount >= targetGoal.targetAmount;
      this.addNotification({
        title: isComplete ? 'Goal Milestone Achieved!' : 'Vault Contribution',
        message: isComplete 
          ? `Congratulations! You reached your target for ${targetGoal.title}!` 
          : `Contributed $${numericAmount.toFixed(2)} from ${sourceAccountName} to ${targetGoal.title}. (${((targetGoal.currentAmount / targetGoal.targetAmount) * 100).toFixed(0)}% reached)`,
        type: isComplete ? 'success' : 'info'
      });
    }
  }

  deleteGoal(id) {
    const target = this.state.goals.find(g => g.id === id);
    const goals = this.state.goals.filter(g => g.id !== id);
    this.setState({ goals });
    if (target) {
      this.addNotification({
        title: 'Goal Vault Removed',
        message: `Removed ${target.title} from goal vaults.`,
        type: 'warning'
      });
    }
  }

  // --- Notifications Actions ---
  addNotification(notif) {
    const newNotif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      title: notif.title || 'System Alert',
      message: notif.message || '',
      type: notif.type || 'info',
      read: false,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const notifications = [newNotif, ...this.state.notifications].slice(0, 30);
    this.setState({ notifications });
  }

  markAllNotificationsRead() {
    const notifications = this.state.notifications.map(n => ({ ...n, read: true }));
    this.setState({ notifications });
  }

  clearNotifications() {
    this.setState({ notifications: [] });
  }
}

export const store = new Store();
