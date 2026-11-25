/**
 * Ledgexia Notification Telemetry & Badge Controller Component
 */

import { store } from '../core/state.js';
import { Modal } from './modal.js';
import { FormatUtil } from '../utils/formatting.js';

export class NotificationPopover {
  static init() {
    this.updateBadge();
    store.subscribe(() => this.updateBadge());
  }

  static updateBadge() {
    const dot = document.querySelector('.notification-dot');
    if (!dot) return;

    const unread = store.getState().notifications.filter(n => !n.read).length;
    dot.style.display = unread > 0 ? 'block' : 'none';
  }

  static open() {
    Modal.ensureModalMarkup('notifications-modal');
    this.render();
    Modal.open('notifications-modal');
    store.markAllNotificationsRead();
  }

  static render() {
    const container = document.getElementById('notifications-list-container');
    if (!container) return;

    const state = store.getState();
    const notifications = state.notifications || [];

    if (!notifications.length) {
      container.innerHTML = `
        <div class="empty-state py-8">
          <div class="empty-state-icon" style="width: 44px; height: 44px; margin-bottom: 0.75rem;">
            <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>
          </div>
          <div class="empty-state-title text-sm font-semibold">No Unread Notifications</div>
          <div class="empty-state-description text-xs">Your financial telemetry is active and up to date.</div>
        </div>
      `;
      return;
    }

    let html = '<div class="flex-col gap-3 py-2">';
    notifications.forEach((item) => {
      let badgeColor = 'badge-brand';
      if (item.type === 'success') badgeColor = 'badge-success';
      if (item.type === 'warning') badgeColor = 'badge-warning';
      if (item.type === 'error') badgeColor = 'badge-danger';

      const durability = item.durability || 'committed';
      const durabilityClass = durability === 'committed'
        ? 'badge-success'
        : (durability === 'failed' ? 'badge-danger' : 'badge-warning');

      html += `
        <div class="p-3 bg-surface-elevated rounded-md border border-subtle flex justify-between items-start gap-3">
          <div class="flex-col gap-1">
            <div class="flex items-center gap-2">
              <div class="font-semibold text-sm text-primary">${FormatUtil.escapeHTML(item.title || 'System Notification')}</div>
              <span class="badge ${badgeColor}">${FormatUtil.escapeHTML(item.type || 'info')}</span>
              <span class="badge ${durabilityClass}">${FormatUtil.escapeHTML(durability)}</span>
            </div>
            <div class="text-xs text-secondary mb-1">${FormatUtil.escapeHTML(item.message || '')}</div>
            <div class="text-xs text-muted">${FormatUtil.escapeHTML(item.timestamp || 'Just now')}</div>
          </div>
        </div>
      `;
    });
    html += '</div>';
    container.innerHTML = html;
  }
}
