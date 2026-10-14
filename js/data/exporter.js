/**
 * Ledgexia Data Exporter Interface (JSON/CSV/PDF)
 */

export class Exporter {
  /**
   * Export transactions array as downloadable CSV string
   * @param {Array} transactions 
   */
  static toCSV(transactions) {
    if (!transactions || !transactions.length) return '';
    const headers = ['ID', 'Date', 'Description', 'Category', 'Amount', 'Type'];
    const rows = transactions.map(t => [t.id, t.date, `"${t.description}"`, t.category, t.amount, t.type]);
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
