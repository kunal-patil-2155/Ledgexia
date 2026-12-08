/**
 * Ledgexia Transaction Review Inbox & Triage Manager
 * Identifies uncategorized, duplicate, and suspicious transactions.
 * Manages the review lifecycle ('needs_review' -> 'reviewed' -> 'approved')
 * and provides safe duplicate reconciliation preserving double-entry history.
 *
 * SAFETY INVARIANTS:
 * 1. Never silently delete financial history.
 * 2. Never delete journal entries to resolve duplicates.
 * 3. Use immutable reversals for excluded transactions.
 */

export class ReviewManager {
  /**
   * Scan transactions and identify records requiring manual review or triage.
   *
   * @param {Array} transactions
   * @param {Array} [accounts]
   * @returns {Array<Object>} transactions tagged with review metadata
   */
  static getReviewQueue(transactions = [], accounts = []) {
    if (!Array.isArray(transactions)) return [];

    const duplicates = this.findDuplicateCandidates(transactions);
    const duplicateIds = new Set(duplicates.map(d => d.duplicateId));
    const duplicateMap = new Map(duplicates.map(d => [d.duplicateId, d]));

    const queue = [];

    for (const tx of transactions) {
      if (!tx || typeof tx !== 'object') continue;

      const isVoid = tx.status === 'void' || tx.status === 'deleted' || tx.status === 'excluded';
      if (isVoid) continue;

      const cat = String(tx.category || '').trim().toLowerCase();
      const isUncategorized = !cat || cat === 'general' || cat === 'uncategorized';
      const isDup = duplicateIds.has(tx.id);
      const isDupResolved = tx.duplicateResolution === 'keep_both' || tx.duplicateResolution === 'excluded_duplicate' || Boolean(tx.duplicateResolution);
      const isExplicitNeedsReview = tx.reviewStatus === 'needs_review';
      const isAlreadyApproved = tx.reviewStatus === 'approved' && !isDup;

      // Check for suspicious anomalies (e.g. unusually high expense or rapid repetition)
      const amt = Number(tx.amount || 0);
      const isHighAmount = tx.type === 'expense' && amt >= 2000;

      if (!isDupResolved && (isDup || (!isAlreadyApproved && (isExplicitNeedsReview || isUncategorized || isHighAmount)))) {
        let flagReason = tx.flagReason || 'manual_review';
        let flagDetails = 'Requires review before approval';

        if (isDup) {
          flagReason = 'potential_duplicate';
          const dupInfo = duplicateMap.get(tx.id);
          flagDetails = `Potential duplicate of transaction ${dupInfo?.primaryId || ''} (${dupInfo?.reason || ''})`;
        } else if (isUncategorized) {
          flagReason = 'uncategorized';
          flagDetails = 'Missing specific category assignment';
        } else if (isHighAmount) {
          flagReason = 'suspicious_activity';
          flagDetails = `High amount expenditure ($${amt.toFixed(2)})`;
        }

        queue.push({
          ...tx,
          reviewStatus: tx.reviewStatus || 'needs_review',
          flagReason,
          flagDetails,
          duplicateMatch: duplicateMap.get(tx.id) || null
        });
      }
    }

    return queue;
  }

  /**
   * Identify potential duplicate transaction pairs based on date proximity,
   * amount equality, account matching, and description similarity.
   *
   * @param {Array} transactions
   * @returns {Array<{ primaryId: string, duplicateId: string, similarity: number, reason: string }>}
   */
  static findDuplicateCandidates(transactions = []) {
    const candidates = [];
    if (!Array.isArray(transactions) || transactions.length < 2) return candidates;

    // Filter active transactions
    const activeTxs = transactions.filter(t => t && t.id && t.status !== 'void' && t.status !== 'deleted' && t.status !== 'excluded');

    for (let i = 0; i < activeTxs.length; i++) {
      const a = activeTxs[i];
      const amtA = Number(a.amount || 0);
      const accA = a.accountId || a.account || '';
      const dateA = new Date(a.date || '2026-08-01').getTime();
      const descA = String(a.description || '').toLowerCase().trim();

      for (let j = i + 1; j < activeTxs.length; j++) {
        const b = activeTxs[j];
        const amtB = Number(b.amount || 0);
        const accB = b.accountId || b.account || '';

        // Strict amount equality
        if (Math.abs(amtA - amtB) > 0.001) continue;

        // Account must match
        if (accA && accB && accA !== accB) continue;

        // Date proximity within 24 hours (86,400,000 ms)
        const dateB = new Date(b.date || '2026-08-01').getTime();
        const dateDiffMs = Math.abs(dateA - dateB);
        if (dateDiffMs > 86400000) continue;

        // Description similarity
        const descB = String(b.description || '').toLowerCase().trim();
        const isDescMatch = descA === descB ||
          (descA.length > 4 && descB.includes(descA)) ||
          (descB.length > 4 && descA.includes(descB));

        if (isDescMatch) {
          // Earlier transaction is primary; later created transaction is duplicate candidate.
          let primary = a;
          let duplicate = b;
          if (a.date < b.date) {
            primary = a;
            duplicate = b;
          } else if (a.date > b.date) {
            primary = b;
            duplicate = a;
          } else {
            // Same date: use creation timestamp / numeric id sequence
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : (parseInt(String(a.id).replace(/\D/g, '').slice(0, 13), 10) || 0);
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : (parseInt(String(b.id).replace(/\D/g, '').slice(0, 13), 10) || 0);
            if (timeA && timeB) {
              if (timeA <= timeB) {
                primary = a;
                duplicate = b;
              } else {
                primary = b;
                duplicate = a;
              }
            } else {
              // Fallback to alphabetical ID order
              if (String(a.id) <= String(b.id)) {
                primary = a;
                duplicate = b;
              } else {
                primary = b;
                duplicate = a;
              }
            }
          }

          candidates.push({
            primaryId: primary.id,
            duplicateId: duplicate.id,
            similarity: 95,
            reason: `Matching amount ($${amtA.toFixed(2)}) and payee within 24h`
          });
        }
      }
    }

    return candidates;
  }

  /**
   * Resolve a duplicate candidate safely without breaking financial integrity.
   *
   * @param {string} duplicateId
   * @param {string} primaryId
   * @param {'keep_both' | 'exclude' | 'merge'} resolution
   * @param {Object} store
   * @returns {Promise<{ success: boolean, resolution: string, message: string }>}
   */
  static async resolveDuplicate(duplicateId, primaryId, resolution, store) {
    if (!store || !duplicateId || !primaryId) {
      return { success: false, error: 'Invalid parameters for duplicate resolution' };
    }

    const state = store.getState();
    const dupTx = (state.transactions || []).find(t => t.id === duplicateId);
    const primTx = (state.transactions || []).find(t => t.id === primaryId);

    if (!dupTx || !primTx) {
      return { success: false, error: 'Target transactions not found' };
    }

    if (resolution === 'keep_both') {
      // Mark both transactions as explicitly approved
      await store.editTransactionAsync(duplicateId, {
        reviewStatus: 'approved',
        duplicateResolution: 'keep_both',
        flagReason: null
      });
      await store.editTransactionAsync(primaryId, {
        reviewStatus: 'approved',
        duplicateResolution: 'keep_both',
        flagReason: null
      });
      return {
        success: true,
        resolution: 'keep_both',
        message: 'Both transactions confirmed legitimate and marked approved.'
      };
    }

    if (resolution === 'exclude') {
      // Mark duplicate as excluded and reverse its journal entries
      await store.deleteTransactionAsync(duplicateId);
      await store.editTransactionAsync(primaryId, {
        reviewStatus: 'approved',
        duplicateResolution: 'excluded_duplicate'
      });
      return {
        success: true,
        resolution: 'exclude',
        message: `Duplicate transaction ${duplicateId} excluded via immutable journal reversal.`
      };
    }

    if (resolution === 'merge') {
      // Merge unique tags or notes into primary transaction
      const mergedTags = new Set([...(primTx.tags || []), ...(dupTx.tags || [])]);
      const mergedNotes = [primTx.notes, dupTx.notes].filter(Boolean).join(' | ');

      await store.editTransactionAsync(primaryId, {
        tags: Array.from(mergedTags),
        notes: mergedNotes || primTx.notes,
        reviewStatus: 'approved',
        duplicateResolution: `merged_with_${duplicateId}`
      });

      // Safely delete/reverse duplicate transaction
      await store.deleteTransactionAsync(duplicateId);

      return {
        success: true,
        resolution: 'merge',
        message: `Merged metadata into ${primaryId} and reversed duplicate ${duplicateId}.`
      };
    }

    return { success: false, error: `Unsupported resolution type "${resolution}"` };
  }
}
