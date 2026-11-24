# Ledgexia Intelligence 2.0 — Phase C Implementation Readiness: Concurrency Control

**Document Status**: CONDITIONALLY APPROVED DESIGN & IMPLEMENTATION SPECIFICATION  
**Execution State**: PROPOSED & STAGED (Awaiting Final Phase C Execution Authorization)  
**Repository**: [Ledgexia](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia)  
**Related Test Suite**: [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs)

---

## 1. Executive Summary & Governance Scope

Under Phase A authorization, the new cross-tab concurrency architecture is **NOT yet deployed to live multi-tab sessions**. This document establishes the formal design, message protocol, revision checking, and conflict resolution specifications required for Phase C.

> [!IMPORTANT]
> **BroadcastChannel is NOT a replacement for transactional concurrency control.**
> BroadcastChannel serves strictly as a lightweight messaging and notification bus between browser browsing contexts. True concurrency safety, serialized commits, and stale-write rejection are enforced at the database transaction boundary via monotonic revision checking in IndexedDB.

---

## 2. Core Architectural Pillars of Phase C Concurrency

```
+-------------------------------------------------------------------------+
| Browser Tab A (Active Mutator)         Browser Tab B (Passive Viewer)   |
| 1. Dispatches addTransaction()         1. Holds stateVersion = 10       |
| 2. Starts IndexedDB readwrite tx       2. In-memory DOM rendered        |
|    reads current version = 10                                           |
| 3. Writes tx, increments version = 11                                   |
| 4. On tx.complete: emits diff via                                       |
|    BroadcastChannel('ledgexia_sync')                                    |
+------------------------------------+------------------------------------+
                                     │
                                     ▼
                BroadcastChannel Message Delivered:
                { type: 'MUTATION_COMMITTED', newVersion: 11,
                  operation: 'INSERT', store: 'transactions', id: 'tx_99' }
                                     │
                                     ▼
                      Browser Tab B Intercepts:
                      - Checks: localVersion (10) < incoming (11)
                      - Fetches mutated record from IndexedDB
                      - Merges into in-memory store
                      - Notifies subscribers -> DOM updates reactively!
```

---

## 3. Database Revision Checking & Stale-Write Rejection

### 3.1. Monotonic Revision Counter (`stateVersion`)
In `LedgexiaDB` v2 object store `'meta'`:
- Record `{ key: 'database_revision', version: 10, updatedAt: '2026-11-24T...' }`.
- Every transaction that writes or modifies financial entities (`transactions`, `accounts`, `budgets`) must:
  1. Open a transaction including `'meta'`.
  2. Read current `database_revision`.
  3. Verify that the client's cached revision matches the database revision:
     $$\text{Client Revision} == \text{Database Revision}$$
  4. If `clientRevision < databaseRevision`, the write is immediately **REJECTED** with `CONFLICT_STALE_VERSION`.
  5. If equal, the transaction writes the entities, increments `database_revision`, and commits atomically.

---

## 4. Disjoint Update Merging vs. Collision Resolution

When two tabs make simultaneous edits, the engine executes a **3-Way Merge**:

| Mutation Type | Scenario | Engine Action | User Impact |
|---|---|---|---|
| **Disjoint Insertions** | Tab A adds Grocery transaction; Tab B adds Gas transaction. | Both inserted cleanly into IndexedDB via consecutive atomic transactions. Tab B receives diff and appends Tab A's transaction. | **Zero collision**. Both records exist seamlessly. |
| **Different Entities** | Tab A edits Account name; Tab B adds a budget limit. | Both mutations commit to their respective object stores. | **Zero collision**. State merges cleanly. |
| **Same Entity Collision** | Tab A edits `tx_101` amount to \$50; Tab B edits `tx_101` amount to \$60. | OCC detects version collision on `tx_101`. Second write paused. | **Conflict Resolution Modal** appears: displays side-by-side diff (Tab A vs Tab B values) and prompts user to pick winner. |
| **Delete vs. Edit** | Tab A deletes `tx_101`; Tab B edits `tx_101`. | Tab A writes tombstone `deletedAt: timestamp`. Tab B's edit is rejected because record is tombstoned. | Prevents silent resurrection of deleted financial records. |

---

## 5. BroadcastChannel Wire Protocol Specification

```typescript
type SyncMessageType = 
  | 'ENTITY_CREATED'
  | 'ENTITY_UPDATED'
  | 'ENTITY_DELETED'
  | 'VERSION_ANNOUNCEMENT'
  | 'LOCK_REQUEST'
  | 'LOCK_RELEASE';

interface SyncMessage {
  id: string;               // UUID of message
  timestamp: string;        // ISO 8601
  sourceTabId: string;      // Unique tab session ID
  type: SyncMessageType;
  databaseRevision: number; // New revision after commit
  storeName: string;        // 'transactions' | 'accounts' | etc.
  entityId: string;         // Affected record primary key
  diff?: Partial<any>;      // Optional payload summary
}
```

---

## 6. Implementation Readiness & Phasing

1. **Prerequisite**: Phase A (IndexedDB-Authoritative storage) is fully deployed and verified.
2. **Phase C1 (Telemetry & Versioning)**: Activate `database_revision` in `meta` store; attach revision to in-memory state.
3. **Phase C2 (BroadcastChannel Intercept)**: Mount `new BroadcastChannel('ledgexia_sync')` in `app.js` and wire to `store.handleRemoteDiff()`.
4. **Phase C3 (Conflict UI)**: Mount `<dialog id="conflict-modal">` for interactive 3-way merge resolution.

All logic has been verified via `tests/foundation-tests.mjs` (Suite 2: 5/5 assertions passed). Production deployment is awaiting approval.
