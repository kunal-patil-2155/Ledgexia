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
        { id: 'acc_1', name: 'Primary Checking', type: 'checking', balance: 14250.00, accountNumber: '•••• 4821' },
        { id: 'acc_2', name: 'High-Yield Savings', type: 'savings', balance: 28400.50, accountNumber: '•••• 9104' },
        { id: 'acc_3', name: 'Emergency Vault', type: 'vault', balance: 12500.00, accountNumber: '•••• 3312' },
        { id: 'acc_4', name: 'Investment Portfolio', type: 'investment', balance: 45200.75, accountNumber: '•••• 7720' }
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

    if (persist) {
      this.persist();
    }

    this.notify();
  }

  persist() {
    storage.setData(CONFIG.STORAGE_KEYS.APP_STATE, {
      user: this.state.user,
      accounts: this.state.accounts,
      transactions: this.state.transactions,
      budgets: this.state.budgets,
      goals: this.state.goals,
      notifications: this.state.notifications,
      settings: this.state.settings
    });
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

  // --- Transactions Actions ---
  addTransaction(tx) {
    const newTx = {
      id: `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      date: tx.date || new Date().toISOString().split('T')[0],
      description: tx.description || 'New Transaction',
      category: tx.category || 'General',
      type: tx.type || 'expense',
      amount: parseFloat(tx.amount) || 0,
      account: tx.account || 'Primary Checking',
      status: tx.status || 'cleared'
    };

    const transactions = [newTx, ...this.state.transactions];
    
    // Update account balance
    const accounts = this.state.accounts.map(acc => {
      if (acc.name === newTx.account || acc.id === newTx.account) {
        const delta = newTx.type === 'income' ? newTx.amount : -newTx.amount;
        return { ...acc, balance: Math.max(0, acc.balance + delta) };
      }
      return acc;
    });

    this.setState({ transactions, accounts });
    this.addNotification({
      title: 'Transaction Added',
      message: `Recorded ${newTx.type}: ${newTx.description} ($${newTx.amount.toFixed(2)})`,
      type: 'info'
    });

    return newTx;
  }

  editTransaction(id, updatedTx) {
    const transactions = this.state.transactions.map(tx => tx.id === id ? { ...tx, ...updatedTx } : tx);
    this.setState({ transactions });
    this.addNotification({
      title: 'Transaction Updated',
      message: `Updated record details for ${updatedTx.description || id}.`,
      type: 'info'
    });
  }

  deleteTransaction(id) {
    const target = this.state.transactions.find(tx => tx.id === id);
    const transactions = this.state.transactions.filter(tx => tx.id !== id);
    this.setState({ transactions });
    if (target) {
      this.addNotification({
        title: 'Transaction Removed',
        message: `Removed ${target.description} from ledger.`,
        type: 'warning'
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

  contributeGoal(id, amount) {
    const goals = this.state.goals.map(g => {
      if (g.id === id) {
        const newAmt = g.currentAmount + parseFloat(amount);
        return { ...g, currentAmount: newAmt };
      }
      return g;
    });

    const targetGoal = goals.find(g => g.id === id);
    this.setState({ goals });
    if (targetGoal) {
      const isComplete = targetGoal.currentAmount >= targetGoal.targetAmount;
      this.addNotification({
        title: isComplete ? 'Goal Milestone Achieved!' : 'Vault Contribution',
        message: isComplete 
          ? `Congratulations! You reached your target for ${targetGoal.title}!` 
          : `Added $${amount} to ${targetGoal.title}. (${((targetGoal.currentAmount / targetGoal.targetAmount) * 100).toFixed(0)}% reached)`,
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
