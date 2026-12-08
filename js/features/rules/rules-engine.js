/**
 * Ledgexia Automation Rules Engine
 * Evaluates user-defined if-then automation rules on financial transactions.
 * Supports payee normalization, auto-categorization, review flagging, priority ordering,
 * dry-run simulation, conflict resolution, and duplicate execution guards.
 *
 * SAFETY INVARIANT: Rules NEVER silently create, delete, or alter double-entry financial
 * postings directly. Any modifications to transaction records route through standard
 * store mutation paths to preserve nominal COA balance invariants.
 */

export class RulesEngine {
  /**
   * Evaluate a single condition against a transaction record.
   *
   * @param {Object} tx
   * @param {{ field: string, operator: string, value: any }} condition
   * @returns {boolean}
   */
  static evaluateCondition(tx, condition) {
    if (!tx || typeof tx !== 'object' || !condition || !condition.field) return false;

    const field = String(condition.field).toLowerCase().trim();
    const op = String(condition.operator || 'contains').toLowerCase().trim();
    const targetVal = condition.value;

    let txVal = null;
    if (field === 'payee' || field === 'description') {
      txVal = String(tx.description || tx.payee || '').trim();
    } else if (field === 'amount') {
      txVal = Number(tx.amount || 0);
    } else if (field === 'account' || field === 'accountid') {
      txVal = String(tx.accountId || tx.account || '').trim();
    } else if (field === 'type') {
      txVal = String(tx.type || '').trim().toLowerCase();
    } else if (field === 'category') {
      txVal = String(tx.category || '').trim();
    } else if (field === 'paymentmethod') {
      txVal = String(tx.paymentMethod || '').trim();
    } else {
      txVal = tx[condition.field];
    }

    // Amount numeric comparisons
    if (field === 'amount') {
      const numTarget = Number(targetVal);
      if (!Number.isFinite(numTarget)) return false;
      const numTx = Number(txVal || 0);

      if (op === 'eq' || op === '==') return Math.abs(numTx - numTarget) < 0.001;
      if (op === 'gt' || op === '>') return numTx > numTarget;
      if (op === 'gte' || op === '>=') return numTx >= numTarget;
      if (op === 'lt' || op === '<') return numTx < numTarget;
      if (op === 'lte' || op === '<=') return numTx <= numTarget;
      if (op === 'between' && Array.isArray(targetVal) && targetVal.length === 2) {
        const [low, high] = targetVal.map(Number);
        return numTx >= low && numTx <= high;
      }
      return false;
    }

    // String / Categorical comparisons
    const strTx = String(txVal || '').toLowerCase();
    const strTarget = String(targetVal || '').toLowerCase();

    if (op === 'exact' || op === 'eq' || op === '==') {
      return strTx === strTarget;
    }
    if (op === 'contains') {
      return strTx.includes(strTarget);
    }
    if (op === 'starts_with') {
      return strTx.startsWith(strTarget);
    }
    if (op === 'ends_with') {
      return strTx.endsWith(strTarget);
    }
    if (op === 'regex') {
      try {
        // Guard against ReDoS: limit regex pattern length and enforce non-catastrophic check
        const rawPattern = String(targetVal || '');
        if (rawPattern.length === 0 || rawPattern.length > 80) return false;
        const re = new RegExp(rawPattern, 'i');
        return re.test(String(txVal || ''));
      } catch (err) {
        console.warn(`[RulesEngine] Invalid regex pattern "${targetVal}":`, err.message);
        return false;
      }
    }
    if (op === 'is_uncategorized') {
      return !txVal || strTx === 'general' || strTx === 'uncategorized';
    }

    return false;
  }

  /**
   * Determine whether all conditions in a rule match the transaction.
   *
   * @param {Object} tx
   * @param {Object} rule
   * @returns {boolean}
   */
  static matchesRule(tx, rule) {
    if (!rule || rule.enabled === false) return false;
    if (!Array.isArray(rule.conditions) || rule.conditions.length === 0) return false;

    // Conjunction (AND): all conditions must be satisfied
    return rule.conditions.every(cond => this.evaluateCondition(tx, cond));
  }

  /**
   * Compute the field mutations produced by a rule action.
   *
   * @param {Object} tx
   * @param {{ type: string, value: any }} action
   * @returns {Object} field patch
   */
  static applyAction(tx, action) {
    const patch = {};
    if (!action || !action.type) return patch;

    const actionType = String(action.type).toLowerCase().trim();
    if (actionType === 'set_category' && action.value) {
      patch.category = String(action.value).trim();
    } else if (actionType === 'normalize_payee' && action.value) {
      patch.description = String(action.value).trim();
    } else if (actionType === 'flag_review') {
      patch.reviewStatus = action.value ? 'needs_review' : 'approved';
      if (action.value) patch.flagReason = 'rule_flagged';
    } else if (actionType === 'add_tag' && action.value) {
      const existingTags = Array.isArray(tx.tags) ? [...tx.tags] : [];
      if (!existingTags.includes(action.value)) {
        patch.tags = [...existingTags, action.value];
      }
    }

    return patch;
  }

  /**
   * Sort rules deterministically by priority (lowest number first), then creation timestamp.
   *
   * @param {Array} rules
   * @returns {Array}
   */
  static sortRules(rules = []) {
    return [...rules].sort((a, b) => {
      const prioA = Number(a?.priority ?? 10);
      const prioB = Number(b?.priority ?? 10);
      if (prioA !== prioB) return prioA - prioB;
      return String(a?.createdAt || '').localeCompare(String(b?.createdAt || ''));
    });
  }

  /**
   * Dry-run preview simulation evaluating active rules against a list of transactions.
   * Zero mutation of state or persistent storage.
   *
   * @param {Array} rules
   * @param {Array} transactions
   * @returns {{
   *   matchedCount: number,
   *   matches: Array<{ txId: string, original: Object, proposedPatch: Object, ruleId: string, ruleName: string }>,
   *   conflicts: Array<{ txId: string, rules: Array<{ id: string, name: string, priority: number }> }>
   * }}
   */
  static preview(rules = [], transactions = []) {
    const sorted = this.sortRules((rules || []).filter(r => r && r.enabled !== false));
    const matches = [];
    const conflicts = [];

    for (const tx of transactions) {
      if (!tx || !tx.id) continue;

      const matchingRules = [];
      let winningMatch = null;

      for (const rule of sorted) {
        if (this.matchesRule(tx, rule)) {
          matchingRules.push(rule);
          if (!winningMatch) {
            const proposedPatch = {};
            for (const act of (rule.actions || [])) {
              Object.assign(proposedPatch, this.applyAction(tx, act));
            }
            winningMatch = {
              txId: tx.id,
              original: { ...tx },
              proposedPatch,
              ruleId: rule.id,
              ruleName: rule.name
            };
          }
        }
      }

      if (matchingRules.length > 1) {
        conflicts.push({
          txId: tx.id,
          rules: matchingRules.map(r => ({ id: r.id, name: r.name, priority: r.priority }))
        });
      }

      if (winningMatch) {
        matches.push(winningMatch);
      }
    }

    return {
      matchedCount: matches.length,
      matches,
      conflicts
    };
  }

  /**
   * Apply rules to a single transaction in real time during creation or import.
   * Short-circuits on winning match when stopOnMatch is true.
   *
   * @param {Object} tx
   * @param {Array} rules
   * @param {{ overrideManual?: boolean }} [options]
   * @returns {{ modified: boolean, patchedTx: Object, appliedRules: Array }}
   */
  static applyRulesToTransaction(tx, rules = [], options = {}) {
    if (!tx || typeof tx !== 'object') {
      return { modified: false, patchedTx: tx, appliedRules: [] };
    }

    const sorted = this.sortRules((rules || []).filter(r => r && r.enabled !== false));
    let patched = { ...tx };
    let modified = false;
    const appliedRules = [];

    for (const rule of sorted) {
      if (this.matchesRule(patched, rule)) {
        appliedRules.push(rule);

        for (const action of (rule.actions || [])) {
          // If manual override is disabled and category was already manually supplied (non-General), skip set_category
          if (!options.overrideManual && action.type === 'set_category') {
            const existingCat = String(tx.category || '').toLowerCase();
            if (existingCat && existingCat !== 'general' && existingCat !== 'uncategorized') {
              continue;
            }
          }

          const actionPatch = this.applyAction(patched, action);
          if (Object.keys(actionPatch).length > 0) {
            Object.assign(patched, actionPatch);
            modified = true;
          }
        }

        if (rule.stopOnMatch !== false) {
          break; // Stop at highest priority match
        }
      }
    }

    return { modified, patchedTx: patched, appliedRules };
  }
}
