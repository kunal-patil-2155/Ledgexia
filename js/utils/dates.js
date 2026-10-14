/**
 * Ledgexia Date Utility
 */

export class DateUtil {
  /**
   * Format ISO date string into readable text (e.g., "Aug 12, 2026")
   * @param {string|Date} dateString 
   */
  static formatReadable(dateString) {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(date);
  }

  /**
   * Return relative date label (e.g. "Today", "Yesterday", "X days ago")
   * @param {string|Date} dateString 
   */
  static relative(dateString) {
    if (!dateString) return '';
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = now - date;
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 30) return `${diffDays} days ago`;
    return this.formatReadable(dateString);
  }
}
