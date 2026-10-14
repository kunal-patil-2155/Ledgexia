/**
 * Ledgexia Input Validation Utility
 */

export class Validator {
  static isEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  static isNumeric(val) {
    return !isNaN(parseFloat(val)) && isFinite(val);
  }

  static isPositive(val) {
    return this.isNumeric(val) && parseFloat(val) > 0;
  }

  static isNonEmptyString(val) {
    return typeof val === 'string' && val.trim().length > 0;
  }
}
