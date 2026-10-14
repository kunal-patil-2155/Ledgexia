/**
 * Ledgexia Accessible Modal Component & Dynamic Injection Engine
 */

import { FormatUtil } from '../utils/formatting.js';

export class Modal {
  /**
   * Ensure target modal markup exists in DOM, creating it dynamically if missing
   * @param {string} modalId 
   * @returns {HTMLElement}
   */
  static ensureModalMarkup(modalId) {
    let dialog = document.getElementById(modalId);
    if (dialog) return dialog;

    dialog = document.createElement('dialog');
    dialog.id = modalId;
    dialog.className = 'modal-dialog';
    dialog.setAttribute('closedby', 'any');

    if (modalId === 'search-modal') {
      dialog.setAttribute('aria-labelledby', 'search-modal-title');
      dialog.innerHTML = `
        <div class="modal-content">
          <div class="modal-header">
            <h3 id="search-modal-title" class="modal-title">Universal Financial Search</h3>
            <button class="modal-close-btn" data-modal-close aria-label="Close search modal">&times;</button>
          </div>
          <div class="modal-body">
            <div class="form-group mb-3" style="position: relative;">
              <input type="search" id="global-search-input" class="form-control" placeholder="Search transactions, accounts, budgets..." autocomplete="off">
              <button id="global-search-clear-btn" class="btn btn-ghost btn-sm" style="position: absolute; right: 8px; top: 50%; transform: translateY(-50%); display: none;">Clear</button>
            </div>
            <div id="global-search-results"></div>
          </div>
          <div class="modal-footer">
            <span class="text-xs text-muted">Press <kbd class="kbd-shortcut">ESC</kbd> to exit</span>
          </div>
        </div>
      `;
    } else if (modalId === 'notifications-modal') {
      dialog.setAttribute('aria-labelledby', 'notifications-modal-title');
      dialog.innerHTML = `
        <div class="modal-content">
          <div class="modal-header">
            <h3 id="notifications-modal-title" class="modal-title">Notification Telemetry</h3>
            <button class="modal-close-btn" data-modal-close aria-label="Close notifications modal">&times;</button>
          </div>
          <div class="modal-body" id="notifications-list-container"></div>
          <div class="modal-footer">
            <button class="btn btn-ghost btn-sm" data-action="dismiss-all-notifications">Dismiss All</button>
          </div>
        </div>
      `;
    } else if (modalId === 'info-feature-modal') {
      dialog.setAttribute('aria-labelledby', 'info-feature-title');
      dialog.innerHTML = `
        <div class="modal-content">
          <div class="modal-header">
            <div class="flex items-center gap-2">
              <h3 id="info-feature-title" class="modal-title">Feature Preview</h3>
              <span id="info-feature-badge" class="badge badge-brand">Phase Preview</span>
            </div>
            <button class="modal-close-btn" data-modal-close aria-label="Close feature preview modal">&times;</button>
          </div>
          <div class="modal-body">
            <p id="info-feature-message" class="text-sm text-secondary mb-4">This feature is part of upcoming development phases.</p>
          </div>
          <div class="modal-footer">
            <button class="btn btn-primary btn-sm" data-modal-close>Understood</button>
          </div>
        </div>
      `;
    } else if (modalId === 'quick-action-modal') {
      dialog.setAttribute('aria-labelledby', 'modal-quick-title');
      dialog.innerHTML = `
        <div class="modal-content">
          <div class="modal-header">
            <h3 id="modal-quick-title" class="modal-title">Quick Action Command Palette</h3>
            <button class="modal-close-btn" data-modal-close aria-label="Close modal">&times;</button>
          </div>
          <div class="modal-body">
            <p class="text-sm text-secondary mb-4">Select a transaction or intelligence command to execute:</p>
            <div class="flex-col gap-2">
              <button class="btn btn-secondary justify-between w-full" data-action="quick-add-transaction">
                <span>Add New Financial Record</span>
                <span class="badge badge-brand">Transactions</span>
              </button>
              <button class="btn btn-secondary justify-between w-full" data-action="quick-create-budget">
                <span>Create Budget Allocation</span>
                <span class="badge badge-brand">Budgets</span>
              </button>
              <button class="btn btn-secondary justify-between w-full" data-action="quick-export-backup">
                <span>Export Local Backup Snapshot</span>
                <span class="badge badge-success">Export JSON</span>
              </button>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" data-modal-close>Cancel</button>
          </div>
        </div>
      `;
    } else {
      dialog.innerHTML = `
        <div class="modal-content">
          <div class="modal-header">
            <h3 class="modal-title">${FormatUtil.escapeHTML(modalId)}</h3>
            <button class="modal-close-btn" data-modal-close>&times;</button>
          </div>
          <div class="modal-body"><p class="text-sm">Dialog content</p></div>
        </div>
      `;
    }

    document.body.appendChild(dialog);
    return dialog;
  }

  /**
   * Open modal by ID
   * @param {string} modalId 
   */
  static open(modalId) {
    const dialog = this.ensureModalMarkup(modalId);
    if (!dialog) return;

    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }

    // Bind close buttons inside modal
    const closeBtns = dialog.querySelectorAll('[data-modal-close]');
    closeBtns.forEach(btn => {
      btn.onclick = () => Modal.close(modalId);
    });
  }

  /**
   * Open dynamic custom dialog with custom HTML content
   * @param {string} title 
   * @param {string} bodyHtml 
   * @param {Function} onRender 
   */
  static openCustom(title, bodyHtml, onRender = null) {
    let dialog = document.getElementById('custom-dynamic-modal');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'custom-dynamic-modal';
      dialog.className = 'modal-dialog';
      document.body.appendChild(dialog);
    }

    dialog.innerHTML = `
      <div class="modal-content">
        <div class="modal-header">
          <h3 class="modal-title">${FormatUtil.escapeHTML(title)}</h3>
          <button class="modal-close-btn" data-modal-close>&times;</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    `;

    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }

    const closeBtns = dialog.querySelectorAll('[data-modal-close]');
    closeBtns.forEach(btn => {
      btn.onclick = () => Modal.closeCustom();
    });

    if (typeof onRender === 'function') {
      onRender(dialog);
    }
  }

  static closeCustom() {
    const dialog = document.getElementById('custom-dynamic-modal');
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      try {
        dialog.close();
      } catch {
        dialog.removeAttribute('open');
      }
    } else {
      dialog.removeAttribute('open');
    }
  }

  /**
   * Close modal by ID
   * @param {string} modalId 
   */
  static close(modalId) {
    const dialog = document.getElementById(modalId);
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      try {
        dialog.close();
      } catch {
        dialog.removeAttribute('open');
      }
    } else {
      dialog.removeAttribute('open');
    }
  }

  /**
   * Open dynamic informational feature preview modal
   */
  static showInfo(title = 'Feature Preview', message = 'This feature is part of upcoming development phases.', categoryTag = 'Phase Preview') {
    const infoModal = this.ensureModalMarkup('info-feature-modal');
    if (!infoModal) return;

    const titleEl = document.getElementById('info-feature-title');
    const messageEl = document.getElementById('info-feature-message');
    const badgeEl = document.getElementById('info-feature-badge');

    if (titleEl) titleEl.textContent = title;
    if (messageEl) messageEl.textContent = message;
    if (badgeEl) badgeEl.textContent = categoryTag;

    this.open('info-feature-modal');
  }
}
