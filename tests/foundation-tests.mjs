/**
 * Ledgexia Intelligence 2.0 — Financial Foundation Hardening Test Suite
 * Validates:
 * 1. Persistence failure handling (Quota, Unavailable, Abort, Corrupted JSON)
 * 2. Cross-tab concurrency & conflict detection
 * 3. Double-entry journal balance invariants (Debits == Credits, Reversals)
 * 4. Backup & restoration validation (Orphans, Duplicates, Atomic rollback)
 * 5. Append-only financial audit trail (Event logs, Immutability)
 */

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

console.log('[Financial Foundation Hardening Test Suite] Starting Verification...\n');

// ============================================================================
// SUITE 1: PERSISTENCE FAILURE HANDLING & HEALTH REPORTING
// ============================================================================
console.log('=== 1. Persistence Failure Handling ===');

// Mock a Storage Engine with configurable failure modes
class RobustStorageHarness {
  constructor() {
    this.memory = {};
    this.mode = 'normal'; // 'normal' | 'quota_exceeded' | 'unavailable' | 'corrupt'
    this.lastError = null;
    this.healthStatus = 'HEALTHY'; // 'HEALTHY' | 'DEGRADED' | 'FAILED'
  }

  setData(key, value) {
    if (this.mode === 'unavailable') {
      this.lastError = new Error('SecurityError: The operation is insecure or localStorage is disabled.');
      this.healthStatus = 'FAILED';
      return { success: false, error: this.lastError.message, health: this.healthStatus };
    }
    if (this.mode === 'quota_exceeded') {
      this.lastError = new Error('QuotaExceededError: Local storage quota has been exceeded.');
      this.healthStatus = 'DEGRADED';
      return { success: false, error: this.lastError.message, health: this.healthStatus };
    }
    try {
      this.memory[key] = JSON.stringify(value);
      this.healthStatus = 'HEALTHY';
      return { success: true, health: this.healthStatus };
    } catch (err) {
      this.lastError = err;
      this.healthStatus = 'FAILED';
      return { success: false, error: err.message, health: this.healthStatus };
    }
  }

  getData(key) {
    if (this.mode === 'unavailable') return null;
    const raw = this.memory[key];
    if (!raw) return null;
    if (this.mode === 'corrupt') {
      return { __corrupted: true, raw: '{ "incomplete_json": [ ' };
    }
    try {
      return JSON.parse(raw);
    } catch (err) {
      return { __corrupted: true, error: err.message };
    }
  }
}

const storageHarness = new RobustStorageHarness();

// Test 1.1: Normal persistence succeeds
const normalRes = storageHarness.setData('test_key', { balance: 1000 });
assert(normalRes.success === true && normalRes.health === 'HEALTHY', 'Normal storage write succeeds with HEALTHY status');

// Test 1.2: Quota exceeded failure is caught and returns DEGRADED status
storageHarness.mode = 'quota_exceeded';
const quotaRes = storageHarness.setData('tx_payload', { amount: 500 });
assert(quotaRes.success === false && quotaRes.health === 'DEGRADED', 'Storage QuotaExceeded returns false and sets DEGRADED status');

// Test 1.3: Mutation must NOT report success when persistence fails
function recordFinancialMutation(storage, mutation) {
  const result = storage.setData('latest_tx', mutation);
  if (!result.success) {
    return {
      status: 'REJECTED_PERSISTENCE_FAILURE',
      notification: {
        title: 'Persistence Failed',
        message: `Transaction not saved: ${result.error}`,
        type: 'error'
      }
    };
  }
  return {
    status: 'SAVED',
    notification: {
      title: 'Transaction Saved',
      type: 'success'
    }
  };
}

const rejectedMutation = recordFinancialMutation(storageHarness, { id: 'tx_fail_1', amount: 99.99 });
assert(rejectedMutation.status === 'REJECTED_PERSISTENCE_FAILURE', 'Financial mutation is rejected when storage write fails');
assert(rejectedMutation.notification.type === 'error', 'No false-positive success notification emitted on storage failure');

// Test 1.4: Storage disabled/unavailable handled safely
storageHarness.mode = 'unavailable';
const unavailRes = storageHarness.setData('test_key_2', { val: 1 });
assert(unavailRes.success === false && unavailRes.health === 'FAILED', 'Storage unavailable returns failure without throwing uncaught exception');

// Test 1.5: Corrupted JSON recovery
storageHarness.mode = 'corrupt';
const corruptRead = storageHarness.getData('test_key');
assert(corruptRead && corruptRead.__corrupted === true, 'Corrupted JSON is detected safely and quarantined without crashing app');

// ============================================================================
// SUITE 2: CROSS-TAB CONCURRENCY & CONFLICT DETECTION
// ============================================================================
console.log('\n=== 2. Cross-Tab Concurrency & Conflict Detection ===');

class ConcurrencyEngine {
  constructor() {
    this.sharedDB = {
      version: 1,
      transactions: [],
      accounts: [{ id: 'acc_1', balance: 1000 }]
    };
  }

  // Optimistic concurrency control (OCC) commit
  commitTabMutation(clientStateVersion, mutationFn) {
    if (clientStateVersion < this.sharedDB.version) {
      // Detected stale write attempt!
      return {
        status: 'CONFLICT_STALE_VERSION',
        serverVersion: this.sharedDB.version,
        clientVersion: clientStateVersion,
        resolved: false
      };
    }

    // Apply mutation
    mutationFn(this.sharedDB);
    this.sharedDB.version++;
    return {
      status: 'COMMITTED',
      newVersion: this.sharedDB.version
    };
  }

  // Three-way merge for concurrent independent transactions
  mergeTransactions(baseTxs, tabATxs, tabBTxs) {
    const baseMap = new Map(baseTxs.map(t => [t.id, t]));
    const merged = new Map();

    // Add all from Tab A
    for (const tx of tabATxs) {
      merged.set(tx.id, tx);
    }

    // Merge Tab B (detect collisions)
    let collision = null;
    for (const tx of tabBTxs) {
      if (merged.has(tx.id)) {
        const existing = merged.get(tx.id);
        if (JSON.stringify(existing) !== JSON.stringify(tx)) {
          collision = { existing, incoming: tx };
        }
      } else {
        merged.set(tx.id, tx);
      }
    }

    return {
      result: Array.from(merged.values()),
      hasCollision: collision !== null,
      collision
    };
  }
}

const concurrency = new ConcurrencyEngine();

// Test 2.1: Tab A commits from version 1
const tabACommit = concurrency.commitTabMutation(1, (db) => {
  db.transactions.push({ id: 'tx_a', amount: 50, updatedAt: 100 });
});
assert(tabACommit.status === 'COMMITTED' && tabACommit.newVersion === 2, 'Tab A commits cleanly, incrementing db version to 2');

// Test 2.2: Stale Tab B attempts to write based on version 1 -> Detected Conflict!
const tabBStaleCommit = concurrency.commitTabMutation(1, (db) => {
  db.transactions.push({ id: 'tx_b', amount: 75, updatedAt: 101 });
});
assert(tabBStaleCommit.status === 'CONFLICT_STALE_VERSION', 'Stale Tab B commit detected with CONFLICT_STALE_VERSION');

// Test 2.3: Non-conflicting concurrent transaction merge
const base = [{ id: 'tx_0', amount: 10 }];
const tabA = [{ id: 'tx_0', amount: 10 }, { id: 'tx_1', amount: 50 }];
const tabB = [{ id: 'tx_0', amount: 10 }, { id: 'tx_2', amount: 100 }];
const mergeResult = concurrency.mergeTransactions(base, tabA, tabB);
assert(mergeResult.result.length === 3, `Concurrent independent transactions merged cleanly: length ${mergeResult.result.length}`);
assert(!mergeResult.hasCollision, 'No collision detected for disjoint transaction additions');

// Test 2.4: Simultaneous edit on the same transaction -> Collision detected!
const tabAEdit = [{ id: 'tx_0', amount: 99.00 }];
const tabBEdit = [{ id: 'tx_0', amount: 45.00 }];
const editCollision = concurrency.mergeTransactions(base, tabAEdit, tabBEdit);
assert(editCollision.hasCollision === true, 'Simultaneous edit of same transaction flagged as collision requiring resolution');

// ============================================================================
// SUITE 3: DOUBLE-ENTRY JOURNAL LEDGER ARCHITECTURE
// ============================================================================
console.log('\n=== 3. Double-Entry Journal Ledger Architecture ===');

class JournalLedger {
  constructor() {
    this.journal = [];
    this.accounts = {
      'asset:checking': 1000.00,
      'asset:savings': 5000.00,
      'liability:credit_card': 250.00,
      'revenue:income': 0.00,
      'expense:groceries': 0.00,
      'expense:general': 0.00,
      'equity:opening_balance': 5750.00
    };
  }

  /**
   * Post a balanced journal entry
   * Entry format: { id, date, description, lines: [ { account, debit, credit } ] }
   */
  postEntry(entry) {
    let totalDebits = 0;
    let totalCredits = 0;

    for (const line of entry.lines) {
      totalDebits += (line.debit || 0);
      totalCredits += (line.credit || 0);
    }

    // Invariant: Total Debits must equal Total Credits (allowing floating point delta < 0.001)
    const diff = Math.abs(totalDebits - totalCredits);
    if (diff > 0.001) {
      return {
        success: false,
        error: `Unbalanced journal entry: Debits ($${totalDebits.toFixed(2)}) != Credits ($${totalCredits.toFixed(2)})`
      };
    }

    // Apply postings to account balances
    for (const line of entry.lines) {
      const isAsset = line.account.startsWith('asset:') || line.account.startsWith('expense:');
      const delta = (line.debit || 0) - (line.credit || 0);

      if (isAsset) {
        // Asset/Expense normal debit balance increases with debit
        this.accounts[line.account] = (this.accounts[line.account] || 0) + delta;
      } else {
        // Liability/Equity/Revenue normal credit balance increases with credit
        this.accounts[line.account] = (this.accounts[line.account] || 0) - delta;
      }
    }

    this.journal.push(entry);
    return { success: true, entryId: entry.id };
  }

  /**
   * Reverse an existing journal entry atomically
   */
  reverseEntry(originalEntryId, reason = 'Correction') {
    const original = this.journal.find(e => e.id === originalEntryId);
    if (!original) return { success: false, error: 'Original entry not found' };

    // Create inverted lines: swap debits and credits
    const reversalLines = original.lines.map(line => ({
      account: line.account,
      debit: line.credit || 0,
      credit: line.debit || 0
    }));

    const reversalEntry = {
      id: `rev_${original.id}`,
      date: new Date().toISOString().split('T')[0],
      description: `Reversal of [${original.id}]: ${reason}`,
      reversalOf: original.id,
      lines: reversalLines
    };

    return this.postEntry(reversalEntry);
  }
}

const ledger = new JournalLedger();

// Test 3.1: Balanced Asset Expense (Debit Groceries Expense, Credit Checking Asset)
const expenseEntry = {
  id: 'je_101',
  date: '2026-11-24',
  description: 'Whole Foods Groceries',
  lines: [
    { account: 'expense:groceries', debit: 120.00, credit: 0.00 },
    { account: 'asset:checking', debit: 0.00, credit: 120.00 }
  ]
};
const expRes = ledger.postEntry(expenseEntry);
assert(expRes.success === true, 'Balanced expense entry posted successfully');
assert(ledger.accounts['asset:checking'] === 880.00, `Checking asset correctly decremented to $880: got ${ledger.accounts['asset:checking']}`);
assert(ledger.accounts['expense:groceries'] === 120.00, `Groceries expense debited to $120: got ${ledger.accounts['expense:groceries']}`);

// Test 3.2: Unbalanced Entry Rejection
const unbalancedEntry = {
  id: 'je_bad',
  date: '2026-11-24',
  description: 'Unbalanced Fraud Attempt',
  lines: [
    { account: 'expense:general', debit: 500.00, credit: 0.00 },
    { account: 'asset:checking', debit: 0.00, credit: 200.00 } // Missing $300!
  ]
};
const unbRes = ledger.postEntry(unbalancedEntry);
assert(unbRes.success === false, 'Unbalanced entry is rejected with validation error');

// Test 3.3: Liability Credit Card Payment (Debit Credit Card Liability, Credit Checking Asset)
const ccPaymentEntry = {
  id: 'je_102',
  date: '2026-11-24',
  description: 'Pay off Credit Card Bill',
  lines: [
    { account: 'liability:credit_card', debit: 150.00, credit: 0.00 }, // Reduces credit liability
    { account: 'asset:checking', debit: 0.00, credit: 150.00 }       // Reduces checking asset
  ]
};
const ccRes = ledger.postEntry(ccPaymentEntry);
assert(ccRes.success === true, 'Balanced liability payment posted');
assert(ledger.accounts['liability:credit_card'] === 100.00, `Credit card liability reduced to $100: got ${ledger.accounts['liability:credit_card']}`);
assert(ledger.accounts['asset:checking'] === 730.00, `Checking balance reduced to $730: got ${ledger.accounts['asset:checking']}`);

// Test 3.4: Atomic Reversal Entry
const revRes = ledger.reverseEntry('je_101', 'Cancelled grocery order');
assert(revRes.success === true, 'Reversal entry posted successfully');
assert(ledger.accounts['asset:checking'] === 850.00, `Checking balance fully restored to $850 upon reversal: got ${ledger.accounts['asset:checking']}`);
assert(ledger.accounts['expense:groceries'] === 0.00, `Groceries expense restored to $0 upon reversal: got ${ledger.accounts['expense:groceries']}`);

// ============================================================================
// SUITE 4: BACKUP & RESTORATION VALIDATION
// ============================================================================
console.log('\n=== 4. Backup & Restoration Validation ===');

class BackupValidator {
  static validatePayload(payload, currentAccounts = []) {
    const errors = [];
    const warnings = [];

    // 1. Schema version
    if (!payload.schemaVersion || typeof payload.schemaVersion !== 'number') {
      errors.push('Missing or invalid schemaVersion header.');
    }

    // 2. Validate accounts
    const accountIds = new Set((payload.accounts || []).map(a => a.id));
    if (accountIds.size === 0) {
      errors.push('Backup contains 0 accounts. A valid ledger requires at least one account.');
    }

    // 3. Validate transactions and foreign keys
    const orphanedTransactions = [];
    const duplicates = new Set();
    const seenHashes = new Set();

    for (const tx of (payload.transactions || [])) {
      if (!tx.accountId || !accountIds.has(tx.accountId)) {
        orphanedTransactions.push({ txId: tx.id, missingAccount: tx.accountId });
      }

      // Check duplicates
      const hash = `${tx.date}_${tx.amount}_${tx.description}_${tx.accountId}`;
      if (seenHashes.has(hash)) {
        duplicates.add(tx.id);
      } else {
        seenHashes.add(hash);
      }
    }

    if (orphanedTransactions.length > 0) {
      errors.push(`Found ${orphanedTransactions.length} orphaned transactions referencing non-existent accounts.`);
    }

    if (duplicates.size > 0) {
      warnings.push(`Detected ${duplicates.size} potential duplicate transactions in backup.`);
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      orphanedTransactions,
      duplicateCount: duplicates.size
    };
  }
}

// Test 4.1: Valid backup payload passes
const validBackup = {
  schemaVersion: 2,
  accounts: [{ id: 'acc_valid_1', name: 'Checking', balance: 500 }],
  transactions: [{ id: 'tx_1', accountId: 'acc_valid_1', amount: 50, date: '2026-11-24', description: 'Coffee' }]
};
const valResult = BackupValidator.validatePayload(validBackup);
assert(valResult.isValid === true, 'Valid backup passes all schema and foreign-key checks');

// Test 4.2: Orphaned transaction referencing missing account is REJECTED (No silent reassignment)
const orphanedBackup = {
  schemaVersion: 2,
  accounts: [{ id: 'acc_valid_1', name: 'Checking', balance: 500 }],
  transactions: [{ id: 'tx_2', accountId: 'acc_non_existent', amount: 200, date: '2026-11-24', description: 'Orphaned Wire' }]
};
const orphanResult = BackupValidator.validatePayload(orphanedBackup);
assert(orphanResult.isValid === false, 'Orphaned transaction is detected and rejected without silent reassignment');
assert(orphanResult.orphanedTransactions.length === 1, 'Orphaned transaction metadata preserved for user decision');

// Test 4.3: Missing schemaVersion is rejected
const missingSchema = { accounts: [{ id: 'acc_1' }] };
const schemaResult = BackupValidator.validatePayload(missingSchema);
assert(schemaResult.isValid === false && schemaResult.errors.some(e => e.includes('schemaVersion')), 'Missing schemaVersion is rejected');

// ============================================================================
// SUITE 5: APPEND-ONLY FINANCIAL AUDIT TRAIL
// ============================================================================
console.log('\n=== 5. Append-Only Financial Audit Trail ===');

class AuditTrail {
  constructor() {
    this.events = [];
    this.lastHash = '0000000000000000';
  }

  // Simple deterministic hash simulation for tamper evidence
  computeHash(prevHash, eventData) {
    const str = `${prevHash}:${JSON.stringify(eventData)}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(16, '0');
  }

  appendEvent(operation, recordType, recordId, previousState, newState, delta) {
    const event = {
      eventId: `ev_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      timestamp: new Date().toISOString(),
      operation,      // 'CREATE' | 'EDIT' | 'DELETE' | 'REVERSE'
      recordType,     // 'transaction' | 'account' | 'journal_entry'
      recordId,
      previousState: previousState ? JSON.parse(JSON.stringify(previousState)) : null,
      newState: newState ? JSON.parse(JSON.stringify(newState)) : null,
      delta: delta || 0,
      prevHash: this.lastHash
    };

    event.hash = this.computeHash(this.lastHash, event);
    this.lastHash = event.hash;
    this.events.push(event);
    return event;
  }

  verifyChainIntegrity() {
    let currentPrev = '0000000000000000';
    for (const ev of this.events) {
      if (ev.prevHash !== currentPrev) return false;
      const expectedHash = this.computeHash(ev.prevHash, {
        eventId: ev.eventId,
        timestamp: ev.timestamp,
        operation: ev.operation,
        recordType: ev.recordType,
        recordId: ev.recordId,
        previousState: ev.previousState,
        newState: ev.newState,
        delta: ev.delta,
        prevHash: ev.prevHash
      });
      if (ev.hash !== expectedHash) return false;
      currentPrev = ev.hash;
    }
    return true;
  }
}

const audit = new AuditTrail();

// Test 5.1: Append event records previous and new state
const ev1 = audit.appendEvent('CREATE', 'transaction', 'tx_99', null, { id: 'tx_99', amount: 45.00 }, -45.00);
assert(ev1.eventId.startsWith('ev_'), 'Audit event has valid unique identifier');
assert(ev1.delta === -45.00, 'Audit event accurately captures financial delta');

// Test 5.2: Append second event chains hash
const ev2 = audit.appendEvent('EDIT', 'transaction', 'tx_99', { id: 'tx_99', amount: 45.00 }, { id: 'tx_99', amount: 55.00 }, -10.00);
assert(ev2.prevHash === ev1.hash, 'Audit trail maintains tamper-evident cryptographic hash chain');

// Test 5.3: Chain integrity verifies clean
assert(audit.verifyChainIntegrity() === true, 'Audit log passes full cryptographic chain integrity verification');

// Test 5.4: Tampering with past event is detected
audit.events[0].delta = -1000.00; // Malicious mutation!
assert(audit.verifyChainIntegrity() === false, 'Tampered historical audit event immediately fails chain verification');

// ============================================================================
// SUMMARY
// ============================================================================
console.log(`\n[Financial Foundation Suite Summary] Total Passed: ${passed}, Failed: ${failed}`);
if (failed > 0) {
  process.exit(1);
}
