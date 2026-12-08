/**
 * Ledgexia Integer Minor Currency Units Arithmetic Engine
 * Eliminates IEEE-754 floating-point drift in double-entry journal postings,
 * trial balances, reversals, and reconciliation comparisons.
 */

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'BIF', 'DJF', 'GNF', 'KMF', 'PYG', 'RWF', 'UGX', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export function normalizeCurrency(currency = 'USD') {
  const code = String(currency || 'USD').trim().toUpperCase();
  return code || 'USD';
}

export function getCurrencyExponent(currency = 'USD') {
  const code = normalizeCurrency(currency);
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

/**
 * Convert a numeric or decimal string monetary value into exact integer minor units
 * using pure string digit shifting (never multiplying floats indiscriminately).
 * @param {number|string} value
 * @param {string} currency
 * @returns {number} Safe integer minor units
 */
export function toMinorUnits(value, currency = 'USD') {
  const exp = getCurrencyExponent(currency);
  if (value === null || value === undefined || value === '') {
    throw new Error('Monetary amount is required');
  }

  let decimalStr;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid non-finite monetary amount: ${value}`);
    }
    decimalStr = value.toFixed(exp);
  } else if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
      throw new Error(`Invalid monetary string format: "${value}"`);
    }
    decimalStr = cleaned;
  } else {
    throw new Error(`Unsupported monetary amount type: ${typeof value}`);
  }

  const sign = decimalStr.startsWith('-') ? -1 : 1;
  const unsigned = decimalStr.replace(/^[+-]/, '');
  const parts = unsigned.split('.');
  const wholePart = parts[0] || '0';
  const fracRaw = parts[1] || '';

  let minor;
  if (exp === 0) {
    const carry = fracRaw.length > 0 && Number(fracRaw[0]) >= 5 ? 1 : 0;
    minor = parseInt(wholePart, 10) + carry;
  } else {
    const padded = fracRaw.padEnd(exp + 1, '0');
    const keptFrac = padded.slice(0, exp);
    const roundDigit = Number(padded[exp]);
    minor = parseInt(wholePart, 10) * (10 ** exp) + parseInt(keptFrac, 10) + (roundDigit >= 5 ? 1 : 0);
  }

  const signed = minor === 0 ? 0 : sign * minor;
  if (!Number.isSafeInteger(signed)) {
    throw new Error(`Monetary minor unit integer overflow for value "${value}"`);
  }
  return signed;
}

/**
 * Convert integer minor units back to major decimal representation for UI/compat display.
 * @param {number} minorUnits
 * @param {string} currency
 * @returns {number}
 */
export function fromMinorUnits(minorUnits, currency = 'USD') {
  if (!Number.isSafeInteger(minorUnits)) {
    throw new Error(`Invalid non-integer minor units: ${minorUnits}`);
  }
  const exp = getCurrencyExponent(currency);
  if (exp === 0) return minorUnits === 0 ? 0 : minorUnits;

  const divisor = 10 ** exp;
  const sign = minorUnits < 0 ? '-' : '';
  const abs = Math.abs(minorUnits);
  const whole = Math.floor(abs / divisor);
  const frac = String(abs % divisor).padStart(exp, '0');
  const val = Number(`${sign}${whole}.${frac}`);
  return val === 0 ? 0 : val;
}

/**
 * Format exact minor units cleanly as decimal string (e.g. "123.45").
 */
export function formatMinorDecimal(minorUnits, currency = 'USD') {
  if (!Number.isSafeInteger(minorUnits)) return '0.00';
  const exp = getCurrencyExponent(currency);
  const sign = minorUnits < 0 ? '-' : '';
  const abs = Math.abs(minorUnits);
  if (exp === 0) return `${sign}${abs}`;
  const divisor = 10 ** exp;
  const whole = Math.floor(abs / divisor);
  const frac = String(abs % divisor).padStart(exp, '0');
  return `${sign}${whole}.${frac}`;
}
