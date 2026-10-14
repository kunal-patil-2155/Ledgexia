/**
 * Ledgexia Currency Formatting & Internationalization Utility
 */

export class CurrencyUtil {
  /**
   * Format a numeric amount with currency symbol using Intl.NumberFormat
   * @param {number} amount 
   * @param {string} currencyCode 
   * @returns {string}
   */
  static format(amount, currencyCode = 'USD') {
    const numeric = typeof amount === 'number' ? amount : parseFloat(amount) || 0;
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(numeric);
    } catch {
      return `$${numeric.toFixed(2)}`;
    }
  }

  /**
   * Format compact currency (e.g. $1.2M, $450K)
   * @param {number} amount 
   * @param {string} currencyCode 
   */
  static formatCompact(amount, currencyCode = 'USD') {
    const numeric = typeof amount === 'number' ? amount : parseFloat(amount) || 0;
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currencyCode,
        notation: 'compact',
        compactDisplay: 'short'
      }).format(numeric);
    } catch {
      return `$${numeric}`;
    }
  }
}
