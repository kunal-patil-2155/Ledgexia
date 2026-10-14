/**
 * Ledgexia Notification Preferences Manager
 */

export class NotificationSettings {
  static getSettings() {
    return {
      budgetAlerts: true,
      anomalyAlerts: true,
      weeklySummary: false
    };
  }
}
