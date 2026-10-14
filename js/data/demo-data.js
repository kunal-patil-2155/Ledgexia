/**
 * Ledgexia Demo Data Module
 * Loads pre-packaged financial sandbox datasets for initial app state.
 */

export async function loadDemoData() {
  try {
    const response = await fetch('./data/demo-data.json');
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const data = await response.json();
    return {
      accounts: data.accounts || [],
      transactions: data.transactions || [],
      budgets: data.budgets || [],
      goals: data.goals || [],
      healthSummary: data.healthSummary || {},
      settings: {
        theme: 'dark',
        currency: 'USD',
        privacyMode: false
      },
      notifications: [],
      ui: {
        activeRoute: 'dashboard'
      }
    };
  } catch (err) {
    console.warn('[DemoData] Could not fetch demo-data.json, returning inline fallback:', err);
    return {
      accounts: [
        { id: 'acc_1', name: 'Main Checking', balance: 14250.80, currency: 'USD', type: 'checking' }
      ],
      transactions: [
        { id: 'tx_1', date: '2026-08-11', description: 'Stripe Payout', category: 'Income', amount: 4250.00, type: 'income' }
      ],
      budgets: [
        { id: 'bgt_1', category: 'Housing', allocated: 2500, spent: 2450 }
      ],
      goals: [
        { id: 'gol_1', title: 'Emergency Vault', targetAmount: 50000, currentAmount: 48920 }
      ],
      settings: { theme: 'dark', currency: 'USD', privacyMode: false },
      notifications: [],
      ui: { activeRoute: 'dashboard' }
    };
  }
}
