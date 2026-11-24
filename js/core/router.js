/**
 * Ledgexia Client Router & Page Context Manager
 */

import { store } from './state.js';
import { eventBus } from './events.js';

export class Router {
  constructor() {
    this.routes = {
      'index.html': 'dashboard',
      'dashboard.html': 'dashboard',
      'accounts.html': 'accounts',
      'transactions.html': 'transactions',
      'budgets.html': 'budgets',
      'goals.html': 'goals',
      'recurring.html': 'recurring',
      'analytics.html': 'analytics',
      'reports.html': 'reports',
      'intelligence.html': 'intelligence',
      'settings.html': 'settings'
    };
  }

  init() {
    const pathName = window.location.pathname;
    const pageFilename = pathName.substring(pathName.lastIndexOf('/') + 1) || 'index.html';
    const activeRoute = this.routes[pageFilename] || 'dashboard';

    store.setState({
      ui: { activeRoute }
    }, false);

    this.highlightActiveNav(activeRoute);
    eventBus.emit('router:pageChanged', { pageFilename, activeRoute });
  }

  highlightActiveNav(activeRoute) {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      const link = item.querySelector('a');
      if (link) {
        const href = link.getAttribute('href');
        if (href && (href.includes(activeRoute) || (activeRoute === 'dashboard' && href.includes('index.html')))) {
          item.classList.add('active');
        } else {
          item.classList.remove('active');
        }
      }
    });

    const mobileNavItems = document.querySelectorAll('.mobile-nav-item');
    mobileNavItems.forEach(item => {
      const href = item.getAttribute('href');
      if (href && href.includes(activeRoute)) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });
  }
}

export const router = new Router();
