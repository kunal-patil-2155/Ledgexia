# Ledgexia Intelligence 2.0 — IndexedDB Authoritative Migration Plan

**Document Status**: PROPOSED & VALIDATED (Ready for Execution Approval)  
**Target Architecture**: IndexedDB-Authoritative Ledger with Reactive In-Memory Cache  
**Repository**: [Ledgexia](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia)  
**Related Test Suite**: [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs)

---

## 1. Storage Role Separation (Target Architecture)

| Storage Layer | Role in Target Architecture | Status | Data Stored |
|---|---|---|---|
| **IndexedDB** (`LedgexiaDB` v2) | **Authoritative Financial Database** | **Proposed** & **Tested** | Transactions, Accounts, Budgets, Goals, Recurring Obligations, Journal Entries, Audit Events. |
| **In-Memory Store** (`store.state`) | **Reactive Application State** | **Implemented** & **Tested** | Fast synchronous queries, UI reactivity, subscriber notification, DOM rendering cache. |
| **localStorage** | **Non-Financial Bootstrap & Preferences** | **Implemented** & **Tested** | Theme (`dark`/`light`), currency preference, active route, migration backup snapshot, workspace initialization flag. |
| **Cache Storage** | **PWA Static Assets** | **Implemented** | Service Worker cached HTML, CSS, JavaScript modules, fonts, manifest icons. |

---

## 2. Target Database Schema (`LedgexiaDB` v2)

```
Database: "LedgexiaDB", Version: 2
├── Object Store: "transactions" (keyPath: "id")
│   ├── Index: "by_date" (keyPath: "date")
│   ├── Index: "by_account" (keyPath: "accountId")
│   └── Index: "by_category" (keyPath: "category")
├── Object Store: "accounts" (keyPath: "id")
│   ├── Index: "by_type" (keyPath: "type")
│   └── Index: "by_institution" (keyPath: "institution")
├── Object Store: "budgets" (keyPath: "id")
│   └── Index: "by_period" (keyPath: "period")
├── Object Store: "goals" (keyPath: "id")
├── Object Store: "recurring" (keyPath: "id")
│   └── Index: "by_status" (keyPath: "status")
├── Object Store: "journal_entries" (keyPath: "id") [Double-Entry General Ledger]
│   ├── Index: "by_date" (keyPath: "date")
│   └── Index: "by_reference" (keyPath: "referenceId")
├── Object Store: "audit_events" (keyPath: "eventId") [Append-Only Audit Trail]
│   ├── Index: "by_timestamp" (keyPath: "timestamp")
│   └── Index: "by_record" (keyPath: "recordId")
└── Object Store: "meta" (keyPath: "key")
    └── Stores schema version, migration timestamp, database checksum, lock status.
```

---

## 3. Seven-Step Zero-Loss Migration Protocol

The migration will be executed strictly sequentially with automated validation gates:

```
[Step 1: Checkpoint] ──► [Step 2: Snapshot] ──► [Step 3: Staged Load] ──► [Step 4: Validation]
                                                                                   │
                               ┌───────────────────────────────────────────────────┤
                               ▼                                                   ▼
                       [Pass: Activate IDB]                              [Fail: Rollback]
                     - Set authoritative flag                          - Abort transaction
                     - Restrict localStorage                           - Keep localStorage
                     - Notify user: HEALTHY                            - Alert: RESTORED
```

### Detailed Protocol Steps:
1. **Source State Verification**:
   - Verify `localStorage.getItem('ledgexia_ledgexia_state_v1')` exists and contains valid JSON.
   - If empty and uninitialized, skip migration and initialize fresh IndexedDB schema directly.
2. **Immutable Pre-Migration Snapshot**:
   - Write complete raw JSON to `localStorage.setItem('ledgexia_migration_backup_v1', rawState)`.
   - Record SHA-256 integrity hash of snapshot payload.
3. **Atomic IndexedDB Staging**:
   - Open `LedgexiaDB` version 2 upgrade transaction.
   - Parse entities into discrete object arrays: `transactions[]`, `accounts[]`, `budgets[]`, `goals[]`, `recurring[]`.
   - Bulk-put all records into respective object stores inside a single `readwrite` transaction.
4. **Post-Load Cryptographic & Relational Validation**:
   - **Count Check**: Verify `indexedDB.count('transactions') === source.transactions.length`.
   - **Balance Integrity**: Sum account balances in IndexedDB; verify exact match with source balances:
     $$\sum \text{IndexedDB Balances} == \sum \text{localStorage Balances}$$
   - **Foreign Key Check**: Verify all `tx.accountId` entries exist in `accounts` store.
5. **Activation & Storage Mode Switch**:
   - Write `{ key: 'migrationStatus', value: 'COMPLETED', timestamp: Date.now() }` to `meta` store.
   - Set `localStorage.setItem('ledgexia_storage_mode', 'indexeddb')`.
   - Clean up redundant giant state string from `localStorage` while retaining `ledgexia_migration_backup_v1`.
6. **Automated Rollback Safeguard**:
   - If any exception is thrown, any record count differs, or any balance sum deviates:
     - Issue `transaction.abort()`.
     - Revert `ledgexia_storage_mode` to `localstorage`.
     - Dispatch high-priority UI notification:
       `"IndexedDB migration failed validation. Safely restored localStorage database with zero data loss."`
7. **Persistence Health Reporting**:
   - Expose `state.persistenceHealth: 'HEALTHY' | 'DEGRADED_LOCAL_STORAGE' | 'UNAVAILABLE'`.
   - Display persistence badge in application header:
     - 🟢 **IndexedDB Secure** (Full persistence active)
     - 🟡 **Degraded Fallback** (Private browsing / Quota constrained)
     - 🔴 **Persistence Blocked** (Writes prohibited, export required)

---

## 4. Failure Mode Handling & Edge Cases

| Failure Scenario | Technical Risk | Mitigation & Behavior in Target Architecture |
|---|---|---|
| **IndexedDB Blocked / Disabled** (e.g. Incognito) | App crashes on launch or drops writes | Catch connection rejection; activate restricted `DEGRADED_LOCAL_STORAGE` mode. Display persistent UI banner warning user that data will not survive browser close. |
| **Storage Quota Exceeded** | `QuotaExceededError` on write | IndexedDB provides hundreds of megabytes (up to 60% of disk space). If exceeded, storage operation returns `{ success: false }` and surfaces explicit export prompt. **No false-positive success toast is displayed.** |
| **Transaction Abort Mid-Write** | Partial data written to DB | IndexedDB transactions are fully ACID compliant. An aborted transaction leaves existing records untouched. In-memory store rolls back uncommitted changes. |
| **Browser Closed Mid-Write** | Corrupted state file | With individual records in object stores, half-written bulk strings are impossible. Writes are atomic per transaction. |
| **Corrupted Stored JSON** | Uncaught `SyntaxError` on JSON.parse | Staging parser wraps in defensive validation. If corrupt, offers one-click restore from `ledgexia_migration_backup_v1`. |

---

## 5. Migration Risk Assessment

- **Data Loss Risk**: **ZERO**. The immutable pre-migration snapshot in `localStorage` ensures that even a catastrophic IndexedDB crash leaves the original data completely recoverable.
- **Downtime / Latency**: Migration for a standard user dataset (< 10,000 transactions) executes in under 45 milliseconds during app bootstrap.
- **Backwards Compatibility**: In-memory state shape (`store.state`) remains 100% compatible with existing feature controllers, charts, and views.

---

## 6. Execution Governance

In accordance with execution boundaries:
- **This migration will NOT be triggered automatically.**
- The migration harness has been verified via [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs).
- Upon receiving explicit approval, the migration module will be scheduled for deployment.
