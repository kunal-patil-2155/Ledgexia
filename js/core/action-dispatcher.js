/**
 * Ledgexia Canonical Action Dispatcher
 * Manages global event delegation and routes data-action clicks to feature handlers.
 */

export class ActionDispatcher {
  constructor() {
    this.handlers = {};
    if (typeof window !== 'undefined') window.__LEDGEXIA_DEBUG__ = true;
  }

  init() {
    if (typeof document === 'undefined') return;
    document.addEventListener('click', (event) => {
      const element = event.target.closest('[data-action]');
      if (!element) return;

      const action = element.dataset.action;
      this.dispatch(action, element, event);
    });

    document.addEventListener('submit', (event) => {
      const element = event.target.closest('form[data-action]');
      if (!element) return;

      event.preventDefault();
      const action = element.dataset.action;
      this.dispatch(action, element, event);
    });

    document.addEventListener('change', (event) => {
      const element = event.target.closest('[data-action]');
      if (!element) return;

      const action = element.dataset.action;
      this.dispatch(action, element, event);
    });
  }

  register(action, handler) {
    if (typeof handler !== 'function') throw new Error(`Handler for ${action} must be a function.`);
    this.handlers[action] = handler;
  }

  registerBatch(handlerMap) {
    for (const [action, handler] of Object.entries(handlerMap)) {
      this.register(action, handler);
    }
  }

  dispatch(action, element, event) {
    if (typeof window !== 'undefined' && window.__LEDGEXIA_DEBUG__) {
      console.log(`\n[Ledgexia Runtime]\nCLICK: ${element?.textContent?.trim() || element?.tagName || 'Unknown'}\nACTION: ${action}\nHANDLER: ${this.handlers[action] ? 'Found' : 'UNREGISTERED'}`);
    }

    if (this.handlers[action]) {
      try {
        this.handlers[action](element, event);
        if (typeof window !== 'undefined' && window.__LEDGEXIA_DEBUG__) console.log(`RESULT: Success`);
      } catch (err) {
        console.error(`[Ledgexia] Error executing action "${action}":`, err);
        if (typeof window !== 'undefined' && window.__LEDGEXIA_DEBUG__) console.log(`RESULT: Failed - ${err.message}`);
      }
    } else {
      console.warn(`[Ledgexia] UNHANDLED ACTION: ${action}`);
      if (typeof window !== 'undefined' && window.__LEDGEXIA_DEBUG__) console.log(`RESULT: Failed - Unhandled Action`);
    }
  }

  hasHandler(action) {
    return !!this.handlers[action];
  }

  audit() {
    if (typeof document === 'undefined') return;
    const actionElements = document.querySelectorAll('[data-action]');
    const missing = [];
    actionElements.forEach(el => {
      const action = el.dataset.action;
      if (!this.handlers[action]) missing.push(action);
    });

    if (missing.length > 0) {
      console.warn(`[Ledgexia] Missing handlers for ${missing.length} actions:`, [...new Set(missing)]);
    } else {
      console.log(`[Ledgexia] Action Dispatcher Audit: All data-actions have registered handlers.`);
    }
  }
}

export const actionDispatcher = new ActionDispatcher();
