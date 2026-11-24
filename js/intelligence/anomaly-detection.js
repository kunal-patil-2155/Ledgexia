/**
 * Intelligence Engine: Deterministic Financial Anomaly Detection
 * Flags statistical outliers (>2.0 standard deviations from category mean) and potential duplicate charges.
 */

export class AnomalyDetector {
  /**
   * Scan transaction ledger for anomalies
   * @param {Array} transactions 
   * @returns {Array} list of detected anomalies
   */
  static scan(transactions = []) {
    if (!transactions || transactions.length === 0) return [];

    const anomalies = [];
    const expenses = transactions.filter(t => t.type === 'expense');

    // 1. Category Statistical Dispersion (Mean & Standard Deviation)
    const categoryStats = {};
    expenses.forEach(t => {
      const cat = t.category || 'General';
      if (!categoryStats[cat]) {
        categoryStats[cat] = { amounts: [], sum: 0 };
      }
      const val = parseFloat(t.amount) || 0;
      categoryStats[cat].amounts.push(val);
      categoryStats[cat].sum += val;
    });

    // Compute mean and standard deviation per category
    Object.keys(categoryStats).forEach(cat => {
      const data = categoryStats[cat];
      const n = data.amounts.length;
      if (n >= 3) {
        const mean = data.sum / n;
        const variance = data.amounts.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / n;
        data.stdDev = Math.sqrt(variance);
        data.mean = mean;
      }
    });

    // Flag statistical outliers (> 2.0 standard deviations & > $60)
    expenses.forEach(t => {
      const cat = t.category || 'General';
      const stats = categoryStats[cat];
      const amt = parseFloat(t.amount) || 0;

      if (stats && stats.stdDev > 10) {
        const zScore = (amt - stats.mean) / stats.stdDev;
        if (zScore >= 2.0 && amt >= 60) {
          anomalies.push({
            id: `anom_var_${t.id}`,
            transactionId: t.id,
            type: 'outlier',
            severity: zScore >= 3.0 ? 'high' : 'medium',
            description: t.description,
            amount: amt,
            date: t.date,
            category: cat,
            reason: `Charge of $${amt.toFixed(2)} is ${zScore.toFixed(1)}σ above normal category average of $${stats.mean.toFixed(2)}.`
          });
        }
      }
    });

    // 2. Duplicate Detection: Same amount and description within 48h
    for (let i = 0; i < expenses.length; i++) {
      for (let j = i + 1; j < expenses.length; j++) {
        const t1 = expenses[i];
        const t2 = expenses[j];

        if (t1.description.toLowerCase().trim() === t2.description.toLowerCase().trim() &&
            Math.abs(t1.amount - t2.amount) < 0.01) {
          const d1 = new Date(t1.date);
          const d2 = new Date(t2.date);
          const diffHours = Math.abs(d1 - d2) / (1000 * 60 * 60);

          if (diffHours <= 72) {
            anomalies.push({
              id: `anom_dup_${t1.id}_${t2.id}`,
              transactionId: t1.id,
              type: 'duplicate',
              severity: 'high',
              description: t1.description,
              amount: t1.amount,
              date: t1.date,
              category: t1.category,
              reason: `Identical charge of $${t1.amount.toFixed(2)} detected twice within ${(diffHours / 24).toFixed(0)} days.`
            });
            break;
          }
        }
      }
    }

    return anomalies;
  }

  static getMetadata(transactions = []) {
    const expenses = (transactions || []).filter(t => t.type === 'expense');
    return {
      calculation: 'Two-stage statistical outlier detection (Z-score >= 2.0σ) and duplicate charge matching (<= 72 hours)',
      sampleSize: expenses.length,
      timeWindow: 'Historical ledger transactions',
      hasSufficientData: expenses.length >= 3,
      assumptions: ['Category expenditures follow normal distribution for sample sizes >= 3'],
      limitations: expenses.length < 3 ? ['Sample size < 3 transactions; statistical variance cannot be computed reliably'] : []
    };
  }
}
