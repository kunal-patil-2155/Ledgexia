/**
 * Ledgexia Data Exporter Interface (JSON/CSV/PDF)
 */

export class Exporter {
  /**
   * Sanitize a cell string to prevent CSV formula injection
   * and properly escape double quotes.
   */
  static sanitizeCell(val) {
    if (val === null || val === undefined) return '""';
    let str = String(val);
    // Prevent spreadsheet formula injection if starting with =, +, -, @, \t, \r
    if (/^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    // Escape internal quotes by doubling them
    return `"${str.replace(/"/g, '""')}"`;
  }

  /**
   * Export transactions array as downloadable CSV string
   * @param {Array} transactions 
   */
  static toCSV(transactions) {
    if (!transactions || !transactions.length) return '';
    const headers = ['ID', 'Date', 'Description', 'Category', 'Amount', 'Type', 'Account'];
    const rows = transactions.map(t => [
      Exporter.sanitizeCell(t.id),
      Exporter.sanitizeCell(t.date),
      Exporter.sanitizeCell(t.description),
      Exporter.sanitizeCell(t.category),
      parseFloat(t.amount) || 0,
      Exporter.sanitizeCell(t.type),
      Exporter.sanitizeCell(t.account || t.accountId || '')
    ]);
    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  }

  /**
   * Trigger browser file download prompt
   * @param {string} content 
   * @param {string} filename 
   * @param {string} contentType 
   */
  static downloadFile(content, filename, contentType = 'application/json') {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}
