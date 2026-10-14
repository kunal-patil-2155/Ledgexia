/**
 * Ledgexia General Formatting & Sanitization Helpers
 */

export class FormatUtil {
  static formatPercentage(ratio) {
    const numeric = parseFloat(ratio) || 0;
    return `${(numeric * 100).toFixed(1)}%`;
  }

  static capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }

  static escapeHTML(str) {
    if (typeof str !== 'string') return str;
    return str.replace(/[&<>"']/g, (match) => {
      const escapeMap = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      };
      return escapeMap[match];
    });
  }
}
