# Ledgexia Phase D — Core Financial Planning
## Pre-Implementation Inspection & Gap Analysis Report

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-25  
**Auditor:** Independent Technical Auditor & System Architect  
**Workspace:** `C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia`  
**Git Branch:** `repair/phase-a-persistence-defects`  
**Active HEAD Commit:** `1b28846b35c3e92df3a16a5ad3812cb27398e2bf`  
**Mode:** Strictly Read-Only Pre-Implementation Inspection & Architecture Audit  

---

## 1. Verified Workspace and Git State

A rigorous, non-destructive audit of the workspace environment was conducted prior to inspecting Phase D requirements.

### 1.1. Repository & Commit Verification
- **Repository Path:** `C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia`
- **Active Git Branch:** `repair/phase-a-persistence-defects`
- **Current HEAD Commit:** `1b28846b35c3e92df3a16a5ad3812cb27398e2bf`  
  *Commit Subject:* `fix(persistence): complete Phase A final defect repairs and verification`
- **Preserved Historical Checkpoint Tags:**
  - `checkpoint-pre-phase-c`
  - `checkpoint-pre-phase-b`
  - `checkpoint-pre-phase-a1-concurrency-repair`
  - `checkpoint-post-final-phase-a-repair`
  - `checkpoint-pre-final-phase-a-repair`
  - `checkpoint-repaired-phase-a-idb`
  - `checkpoint-post-phase-a-idb`
  - `checkpoint-pre-phase-a-idb`
  - `checkpoint-pre-foundation-hardening`
  - `checkpoint-pre-persistence-repair`
  - `checkpoint-e88570f`

### 1.2. Working-Tree Integrity
The working tree contains existing tracked modifications from Phase A, A.1, B, and C repairs, as well as untracked audit artifacts and test suites. All existing working-tree changes were verified and preserved intact:
- **Tracked Modified Files (15 files):**
  - `accounts.html`
  - `docs/interaction-audit.json`
  - `docs/interaction-audit.md`
  - `js/core/app.js`
  - `js/core/config.js`
  - `js/core/state.js`
  - `js/data/importer.js`
  - `js/data/indexeddb.js`
  - `js/data/migration.js`
  - `js/data/storage.js`
  - `js/features/accounts.js`
  - `js/features/dashboard.js`
  - `js/features/reports.js`
  - `js/intelligence/health-score.js`
  - `reports.html`
- **Untracked Modules & Architecture Files:**
  - `js/accounting/` (`chart-of-accounts.js`, `journal-engine.js`, `minor-units.js`, `reconciliation.js`)
  - `js/data/cross-tab.js`
- **Untracked Test Suites:**
  - `tests/phase-a1-closure.mjs`
  - `tests/phase-a1-concurrency.mjs`
  - `tests/phase-b-accounting.mjs`
  - `tests/phase-c-crosstab.mjs`
- **Untracked Acceptance & Repair Documentation:**
  - 18 comprehensive audit reports, repair logs, and defect closure matrices spanning Phases A, A.1, B, and C.

### 1.3. Baseline Regression Verification
All 11 existing test suites were executed sequentially via Node.js v24.18.0 with headless Google Chrome:
```powershell
Set-Location "C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia"; $suites = @("tests/server-security.mjs","tests/integration.mjs","tests/user-journey.mjs","tests/financial-accounting.mjs","tests/foundation-tests.mjs","tests/browser-runtime.mjs","tests/real-idb-persistence.mjs","tests/phase-a1-closure.mjs","tests/phase-a1-concurrency.mjs","tests/phase-b-accounting.mjs","tests/phase-c-crosstab.mjs"); foreach ($s in $suites) { Write-Output "=== $s ==="; node $s; Write-Output "EXIT:$LASTEXITCODE" }
```
- **Total Assertions Executed:** 259
- **Passed:** 259
- **Failed:** 0
- **Exit Codes:** 0 across all 11 suites
- **Page Errors / Unhandled Rejections:** 0
- **Regression Status:** Baseline fully certified.

---

## 2. Architecture Baseline

The application architecture has evolved through three rigorous phases of hardening and auditing. Phase D must strictly preserve and integrate with these foundational layers:

### 2.1. Phase A & A.1: Persistence, Concurrency, and Atomic Rollbacks
- **Authoritative Client Storage:** IndexedDB (`LedgexiaDB`) is the sole system of record. In-memory `Store` acts as a synchronous, reactive cache.
- **Optimistic Mutation & Rollback:** Every entity mutation (`add`, `edit`, `delete`) executes optimistically in memory, acquires persistence sequencing via `_persistenceChain`, and writes to IndexedDB through `storage.persistEntityMutation()` or `storage.deleteEntity()`. If IndexedDB aborts, `handleFailure()` rolls back in-memory fields using `_rollbackEntityFields()`.
- **Intra-Tab Lifecycle Locking:** `_checkLifecycleConflict(storeName, entityId, opType)` rejects concurrent overlapping mutations on the same record while an asynchronous write is inflight.

### 2.2. Phase B: Double-Entry Accounting Foundation & Financial Integrity
- **5-Class Chart of Accounts (COA):** Every balance sheet and nominal account is mapped to one of five classes: `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE` (`js/accounting/chart-of-accounts.js`).
- **Integer Minor-Unit Currency Arithmetic:** Floating-point monetary calculations are strictly prohibited. Minor-unit math (`toMinorUnits`, `fromMinorUnits`, `roundMinorUnits` in `js/accounting/minor-units.js`) eliminates IEEE 754 drift across all supported currencies (USD, EUR, GBP, JPY, INR).
- **Atomic Journal Postings:** All financial transactions, transfers, refunds, balance adjustments, and savings goal contributions generate balanced double-entry journal entries (`sum(debits) === sum(credits)` per currency).
- **Immutable Reversals:** Corrections and deletions never overwrite historical journal entries; they append immutable `REVERSAL` or `ADJUSTMENT` entries (`js/accounting/journal-engine.js`).
- **IndexedDB v3 Schema:** Introduces dedicated stores: `chart_of_accounts`, `journal_entries`, `journal_postings`, and `reconciliations` (`js/data/indexeddb.js`).
- **Three-Stage Rollout Gating:**
  - *Stage 1 (Dual-Write Shadow):* Active. Mutations write to both legacy account records and double-entry stores.
  - *Stage 2 (Reconciliation):* Active. `reconcileWorkspace()` verifies zero discrepancy between journal ledger and account balances.
  - *Stage 3 (Derived Balances Authoritative):* **Disabled by default** (`CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED: false` in `js/core/config.js:42`). Phase D **MUST NOT** enable Stage 3.
- **M1 Backup/Restore Referential Validation:** `Importer.validateBackupPayload()` strictly verifies foreign keys, posting COA references, reversal/replacement referential integrity, and posting ID uniqueness before mutating state (`js/data/importer.js:109-243`).

### 2.3. Phase C: Cross-Tab Concurrency & Consistency
- **Distributed Mutual Exclusion:** Tab write coordination is governed by `js/data/cross-tab.js` using the Web Locks API (`navigator.locks.request('ledgexia_write_lock')`), with an atomic IndexedDB lease fallback (`meta.cross_tab_write_lock`) supporting crashed-tab reclamation after a 10s TTL.
- **Authoritative Version Sequencing:** A monotonic integer counter (`meta.workspace_version`) advances on every committed write.
- **Optimistic Stale-State Rejection:** Before committing, tabs check whether their known version matches IndexedDB. If another tab has committed, the stale mutation is aborted, rolled back locally, refreshed from IndexedDB, and rejected with `{ success: false, staleConflict: true }`.
- **Live State Synchronization:** `BroadcastChannel('ledgexia_sync_v1')` broadcasts commit events (`MUTATION_COMMITTED`), prompting passive tabs to invalidate caches and hydrate fresh data.

---

## 3. Budgeting Engine Requirement Matrix

| Requirement Area | Status | File Citations & Function Names | Analysis, Gaps & Evidence |
|---|---|---|---|
| **3.1. Weekly, Monthly, Quarterly & Custom Periods** | `PARTIALLY IMPLEMENTED` | `js/core/state.js:2123` (`addBudget`), `budgets.html:111-115` (`budget-period-select`), `js/features/budgets.js:63` (`BudgetsFeature.render`) | Stored budget schema accepts a `period` string (defaulting to `'2026-08'`). `budgets.html` contains a hardcoded dropdown for August, July, and June 2026. However, no weekly, quarterly, or custom date-range logic exists. Furthermore, `BudgetsFeature.render()` does not use the selected period when querying transactions. |
| **3.2. Category Allocation** | `ALREADY IMPLEMENTED` | `js/features/budgets.js:96-104` (`openCreateModal`), `js/core/state.js:2119-2121` (`addBudget`), `budgets.html:127-129` | Limits are allocated to specific expense categories (`allocated`, `limit`). Supported default categories: Housing & Rent, Groceries, Dining & Social, Software & Hardware, Utilities, Transportation, General. Persisted to IndexedDB store `budgets`. |
| **3.3. Rollover Policies (Surplus / Deficit Rollover)** | `MISSING` | `js/features/budgets.js:1-207`, `js/core/state.js:2115-2270` | No concept of budget rollover exists. Surplus funds cannot carry over into subsequent months, nor do budget deficits penalize next month's allowance. No policy enum (`none`, `rollover_surplus`, `rollover_deficit`, `rollover_both`) or rollover ledger is implemented. |
| **3.4. Spending Pace / Burn Rate Forecasting** | `MISSING` | `js/features/budgets.js:44-56` (`BudgetsFeature.render`) | Current code calculates only a crude percentage: `Math.round((spent / allocated) * 100)`. It does not calculate calendar pace (days elapsed vs total days), expected burn rate, projected month-end overspend, or velocity warnings. |
| **3.5. Remaining Amount Calculations** | `ALREADY IMPLEMENTED` | `js/features/budgets.js:45, 81` (`BudgetsFeature.render`) | Calculates `remaining = Math.max(0, allocated - spent)` and formats via `CurrencyUtil.format(remaining, currency)`. Note: clamps negative remaining to 0 rather than showing negative overspend debt. |
| **3.6. Goal-Linked Budget Allocations** | `MISSING` | `js/features/budgets.js:1-207`, `js/features/goals.js:1-206` | Budgets and savings goals are completely disconnected. There is no mechanism to set aside recurring budget dollars that automatically fund a savings goal vault. |
| **3.7. Historical Reporting & Multi-Period Comparison** | `MISSING` | `budgets.html:109-130`, `js/features/reports.js:1-120` | No multi-period comparison reports exist. Users cannot view budget performance across consecutive months or compare actual vs budgeted variance over time. |
| **3.8. Cross-Period Transaction Accuracy (Date Filtering)** | `BROKEN` | `js/features/budgets.js:38-40` (`BudgetsFeature.render`) | **CRITICAL DEFECT:** In `BudgetsFeature.render()`, spending is computed by filtering `transactions` matching `tx.category === bgt.category`. It **omits any date or period filtering**. As a result, all historical transactions since inception are summed into the current month's budget card. |
| **3.9. Multi-Currency Budget Handling** | `PARTIALLY IMPLEMENTED` | `js/features/budgets.js:24, 72-73`, `js/utils/currency.js` | Formats display using `state.settings.currency`. However, budgets have no explicit `currency` property. If transactions occur in non-base currencies, their raw face values are summed directly without exchange rate normalization. |

---

## 4. Goals Requirement Matrix

| Requirement Area | Status | File Citations & Function Names | Analysis, Gaps & Evidence |
|---|---|---|---|
| **4.1. Creation & Editing** | `ALREADY IMPLEMENTED` | `js/core/state.js:2273-2401, 2527-2570` (`addGoal`, `editGoal`, `deleteGoal`), `js/features/goals.js:74-152` (`openCreateModal`) | Full CRUD operations exist with async variants (`addGoalAsync`, `editGoalAsync`, `deleteGoalAsync`). Records persist to IndexedDB store `goals`. UI provides creation and deletion; however, an "Edit Goal" UI button is missing from the card view. |
| **4.2. Target Amount & Target Date** | `ALREADY IMPLEMENTED` | `js/core/state.js:2278, 2280`, `js/features/goals.js:46, 56, 83-85, 101-104` | Goals store numeric `targetAmount` and ISO string `targetDate`. Validated and rendered on the goal card and creation form. |
| **4.3. Contribution Planning & Recommended Savings** | `MISSING` | `js/core/state.js:2273-2570`, `js/features/goals.js:1-206` | No contribution scheduling or frequency setting (monthly, bi-weekly) exists. No calculation informs the user of the required monthly savings rate needed to reach `targetAmount` by `targetDate`. |
| **4.4. Contribution History** | `PARTIALLY IMPLEMENTED` | `js/core/state.js:2467-2480` (`contributeGoal`), `js/accounting/journal-engine.js:522-555` | Each contribution creates an audit event (`GOAL_CONTRIBUTION`) and a double-entry journal entry (`je_gol`). However, the `goal` object itself maintains no list of contribution history, and the Goals UI does not display past contributions. |
| **4.5. Progress Calculation & Milestone Tracking** | `PARTIALLY IMPLEMENTED` | `js/features/goals.js:38-40, 49, 60`, `js/core/state.js:2458, 2487-2491` | Computes `percentage = Math.min(100, Math.round((current / target) * 100))`. Renders a styled progress bar and triggers a milestone notification when `percentage >= 100`. Missing: intermediate milestone markers (25%, 50%, 75%) and milestone history. |
| **4.6. Pause / Resume Goal Behavior** | `MISSING` | `goals.html:112-115` (`goal-filter`), `js/features/goals.js:17-72` | The UI HTML includes filter options (`all`, `active`, `completed`), but goals have no `status` attribute in state (`active` vs `paused`), and there is no pause/resume toggle action or method. |
| **4.7. Goal-Linked Budget Allocations** | `MISSING` | `js/features/goals.js:1-206`, `js/features/budgets.js:1-207` | No link exists between savings goals and category budgets. |
| **4.8. Double-Entry Accounting Integration** | `ALREADY IMPLEMENTED` | `js/accounting/journal-engine.js:522-555` (`createGoalContributionJournalEntry`), `js/core/state.js:2436-2480` | `contributeGoal()` generates a balanced journal entry: Debit `Savings Goal Reserves` (`1090`, `ASSET`), Credit `Source Account COA` (`ASSET`). Integer minor units are validated and written atomically to IndexedDB v3 `journal_entries` and `journal_postings`. |

---

## 5. Rules Engine Requirement Matrix

| Requirement Area | Status | File Citations & Function Names | Analysis, Gaps & Evidence |
|---|---|---|---|
| **5.1. If / Then Rule Structure** | `MISSING` | Codebase scan across `js/` | No transaction automation rules engine exists. (Recurring obligations in `js/features/recurring.js` represent recurring bills, not automated classification rules). `MASTER_ARCHITECTURE_ALIGNMENT.md:28` lists "Configurable Automation Rules: MISSING". |
| **5.2. Payee / Description Matching** | `MISSING` | Codebase scan across `js/` | No condition evaluator exists to match transaction descriptions/payees via `contains`, `exact`, `starts_with`, or `regex`. |
| **5.3. Amount & Account Conditions** | `MISSING` | Codebase scan across `js/` | No condition evaluator for transaction amounts (`>`, `<`, `==`, `between`) or source accounts (`accountId == X`). |
| **5.4. Payment Method / Type Conditions** | `MISSING` | Codebase scan across `js/` | No condition evaluator for transaction types (`expense`, `income`, `transfer`, `refund`). |
| **5.5. Auto-Categorization Action** | `MISSING` | Codebase scan across `js/` | No execution action to assign a target `category` based on rule matches. |
| **5.6. Payee Normalization Action** | `MISSING` | Codebase scan across `js/` | No execution action to clean up merchant strings (e.g. `STARBUCKS #19284 -> Starbucks`). |
| **5.7. Priority & Execution Ordering** | `MISSING` | Codebase scan across `js/` | No mechanism for rule priority weighting or short-circuiting (`stopOnMatch`). |
| **5.8. Conflicting Rules Resolution** | `MISSING` | Codebase scan across `js/` | No conflict detection or resolution logic when multiple rules target the same transaction. |
| **5.9. Dry-Run / Preview Mode** | `MISSING` | Codebase scan across `js/` | No simulator to preview rule matching against existing transaction records without mutating data. |
| **5.10. Audit History & Execution Metrics** | `MISSING` | Codebase scan across `js/` | No tracking of rule hit counts (`matchCount`), last applied timestamps, or audit trail entries. |
| **5.11. Duplicate Execution Prevention** | `MISSING` | Codebase scan across `js/` | No guards preventing re-application of rules against already reviewed or manually cleared transactions. |

---

## 6. Transaction Review Inbox Requirement Matrix

| Requirement Area | Status | File Citations & Function Names | Analysis, Gaps & Evidence |
|---|---|---|---|
| **6.1. Review Queue / Triage View** | `MISSING` | `transactions.html:108-150`, `js/features/transactions.js:28-124` | The UI provides only a flat ledger table with category filters and pagination. There is no dedicated triage queue or review inbox for unverified transactions. |
| **6.2. Uncategorized Transaction Queue** | `PARTIALLY IMPLEMENTED` | `transactions.html:114-120`, `js/features/transactions.js:39-41` | Transactions may be created with `category: 'General'`. Users can manually filter by `'General'`. However, there is no automatic funneling of unassigned transactions into a review status. |
| **6.3. Duplicate Detection & Resolution Workflow** | `PARTIALLY IMPLEMENTED` | `js/data/importer.js:364-375` (`Importer.importCSV`) | `Importer` computes an import hash (`date + amount + payee + accountId`) and silently drops duplicates during CSV import. However, there is no interactive resolution UI (Merge, Keep Both, Discard) or duplicate scanning across existing records. |
| **6.4. Suspicious Transaction Review** | `PARTIALLY IMPLEMENTED` | `js/intelligence/anomaly-detection.js:1-120` | `AnomalyDetector` identifies recurring price jumps and spending spikes, but displays them only as informational cards in `intelligence.html`. They cannot be triaged or acted upon from the transaction ledger. |
| **6.5. Categorization Correction Workflow** | `PARTIALLY IMPLEMENTED` | `js/features/transactions.js:240-350` (`openEditModal`), `js/core/state.js:1480-1620` (`editTransaction`) | Users can edit transactions and change their category. However, there is no prompt or workflow to "Remember this categorization" or auto-generate a rule from the correction. |
| **6.6. Rule Application from Review** | `MISSING` | `js/features/transactions.js:1-404` | No UI button or service exists to evaluate rules over pending review items. |
| **6.7. Review Status & History** | `PARTIALLY IMPLEMENTED` | `js/features/transactions.js:104` (`tx.status`), `js/core/state.js:1320-1350` | Transactions possess a `status` field, hardcoded to `'cleared'`. There are no state transitions for `needs_review`, `reviewed`, or `flagged`. |
| **6.8. Journal Entry Sync on Triage / Edit** | `ALREADY IMPLEMENTED` | `js/core/state.js:1530-1620, 1680-1760`, `js/accounting/journal-engine.js:330-450` | When a transaction is edited or deleted, `Store` automatically synchronizes the double-entry accounting stores by creating balanced adjustment or reversal journal entries. This critical accounting integration is already robust. |

---

## 7. Shared Architecture Dependency Analysis

Any Phase D implementation will interact directly with core platform subsystems:

```mermaid
flowchart TD
    subgraph UI_Layer ["Phase D UI Modules"]
        BGT_UI["Budgets View (budgets.html)"]
        GOL_UI["Goals View (goals.html)"]
        RUL_UI["Rules Engine Modal/UI"]
        INB_UI["Transaction Review Inbox"]
    end

    subgraph Store_Layer ["js/core/state.js (Store)"]
        SC["Synchronous State Cache (this.state)"]
        MUT["_executeDurableMutation()"]
        LC["Lifecycle Conflict Check"]
        RB["Rollback Handler (_rollbackEntityFields)"]
    end

    subgraph Concurrency_Layer ["js/data/cross-tab.js"]
        WL["Web Locks (navigator.locks)"]
        IL["IDB Lease Lock Fallback"]
        VER["Monotonic workspace_version Counter"]
        BC["BroadcastChannel ('ledgexia_sync_v1')"]
    end

    subgraph Accounting_Layer ["js/accounting/"]
        MU["minor-units.js (Integer Minor Units)"]
        COA["chart-of-accounts.js (5-Class COA)"]
        JE["journal-engine.js (Atomic Double-Entry)"]
        RC["reconciliation.js (Zero-Drift Reconciler)"]
    end

    subgraph Storage_Layer ["js/data/"]
        ST["storage.js (persistEntityMutation)"]
        IDB["indexeddb.js (Authoritative LedgexiaDB)"]
    end

    BGT_UI --> Store_Layer
    GOL_UI --> Store_Layer
    RUL_UI --> Store_Layer
    INB_UI --> Store_Layer

    MUT --> LC
    MUT --> WL
    WL -.->|fallback| IL
    MUT --> VER
    MUT --> ST
    ST --> IDB
    MUT --> RB
    MUT --> BC
    MUT --> JE
    JE --> COA
    JE --> MU
    JE --> RC
```

### 7.1. State Management & Lifecycle Locking (`js/core/state.js`)
- All mutations to budgets, goals, rules, and review statuses must pass through `_executeDurableMutation()`.
- The synchronous state cache must be updated optimistically so UI interactions feel immediate, while preserving rollback capability if IndexedDB aborts.
- `_checkLifecycleConflict()` must guard against duplicate simultaneous edits or deletions of the same budget, goal, or rule.

### 7.2. IndexedDB Schema & Storage (`js/data/indexeddb.js`, `js/data/storage.js`)
- **Existing Stores:** `budgets` and `goals` already exist in the database with their primary keys indexed.
- **Rules Engine Store:** Adding a rules engine requires determining the persistence target:
  - *Option A (Preferred):* Structured entity store `rules` in IndexedDB. Requires a clean schema upgrade to version 4 (`CONFIG.INDEXED_DB.VERSION = 4`) with an `onupgradeneeded` migration that preserves all v1, v2, and v3 stores.
  - *Option B (Alternative):* Persisting rules inside the `meta` store under key `user_rules`. Avoids schema bump but sacrifices structured query indexing.
- **Review Inbox Store:** Does not require a new store; review metadata (`reviewStatus`, `flagReason`, `matchedRuleId`) attaches directly to records in the existing `transactions` store.

### 7.3. Cross-Tab Concurrency Coordination (`js/data/cross-tab.js`)
- Creating or editing budgets, goals, or rules must acquire `crossTab.withWriteLock(storeName, ...)`.
- Every mutation must advance `meta.workspace_version` and broadcast commit telemetry across tabs via `BroadcastChannel`.
- Stale tabs must detect version skew and reject modifications with `{ success: false, staleConflict: true }` rather than silently overwriting another tab's edits.

### 7.4. Double-Entry Accounting Invariants (`js/accounting/`)
- Savings goal contributions modify asset balances and must strictly maintain balanced postings (`createGoalContributionJournalEntry`).
- Budget allocations are financial plans, not balance movements; they do **not** generate journal entries.
- Transaction triage that recategorizes an expense from "General" to "Dining & Social" must update the linked journal entry's nominal COA account while preserving debit/credit equality.
- **Stage 3 Gating Invariant:** `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` must remain `false`.

### 7.5. Backup, Export, and Import Integrity (`js/data/importer.js`, `js/data/backup.js`)
- `Backup.exportJSON()` must serialize any new rules or review states.
- `Importer.validateBackupPayload()` must validate rule records and reject corrupted formats without breaking backward compatibility for legacy Phase A and B backups.

---

## 8. Existing Functionality Worth Preserving

The pre-implementation inspection identified well-engineered, robust components that **MUST NOT** be rewritten, broken, or regressed during Phase D:

1. **Double-Entry Journal Postings on Goal Contributions:**
   - Function: `createGoalContributionJournalEntry()` in `js/accounting/journal-engine.js:522-555`.
   - Function: `store.contributeGoal()` in `js/core/state.js:2403-2525`.
   - Generates balanced postings to `Savings Goal Reserves` (`1090`, `ASSET`) and decrements source checking accounts.
2. **Durable Budget Persistence & Rollback:**
   - Functions: `addBudgetAsync()`, `editBudgetAsync()`, `deleteBudgetAsync()` in `js/core/state.js:2115-2270`.
   - Successfully rolls back in-memory state on IndexedDB failure. Tested in `tests/phase-a1-closure.mjs:586` and `tests/real-idb-persistence.mjs:408`.
3. **Durable Goal Persistence & Rollback:**
   - Functions: `addGoalAsync()`, `editGoalAsync()`, `deleteGoalAsync()` in `js/core/state.js:2273-2401, 2527-2570`.
   - Tested in `tests/phase-a1-closure.mjs:612` and `tests/phase-a1-concurrency.mjs:563`.
4. **Cross-Tab Web Lock Synchronization:**
   - Functions: `withWriteLock()`, `_withIdbLeaseLock()`, `bumpAuthoritativeVersion()` in `js/data/cross-tab.js`.
   - Guards all mutations across multiple open tabs. Tested in `tests/phase-c-crosstab.mjs:1-239`.
5. **Integer Minor-Unit Currency Formatting:**
   - Modules: `js/accounting/minor-units.js` and `js/utils/currency.js`.
   - Formatting correctly handles USD, EUR, GBP, JPY, and INR (Lakhs/Crores numbering).
6. **M1 Referential Backup Validation:**
   - Function: `Importer.validateBackupPayload()` in `js/data/importer.js:20-200`.
   - Rejects invalid COA references, unlinked reversals, duplicate journal IDs, and duplicate posting IDs. Tested in `tests/phase-b-accounting.mjs:Part 6`.

---

## 9. Missing and Defective Functionality Summary

### 9.1. Defects in Existing Code
1. **Budget Period Spending Leak (Critical Logic Defect):**
   - *Location:* `js/features/budgets.js:38-40`.
   - *Issue:* `transactions.filter(tx => tx.type === 'expense' && (tx.category === bgt.category || ...))` calculates spending across the entire transaction history rather than filtering by `tx.date` within the budget's specified `period`.
2. **Ignored Period Selector in Budgets UI:**
   - *Location:* `budgets.html:111-115`, `js/features/budgets.js:17-89`.
   - *Issue:* The period dropdown is rendered in HTML, but `BudgetsFeature.render()` never reads the selected period value or recalculates spent amounts accordingly.
3. **Missing Edit Goal Action in UI:**
   - *Location:* `js/features/goals.js:50-67`.
   - *Issue:* `Store.editGoalAsync()` exists in core state, but the goal card UI only provides Delete and Transfer Funds buttons.
4. **Unused Goal Filter Selector:**
   - *Location:* `goals.html:112-115`, `js/features/goals.js:17-72`.
   - *Issue:* `goals.html` contains an "Active Vaults / Completed Vaults" dropdown, but `GoalsFeature.render()` does not filter goals based on this selection.

### 9.2. Completely Missing Functional Modules
1. **Configurable Automation Rules Engine (`js/features/rules.js` / `js/intelligence/rules-engine.js`):**
   - Data schema for user-defined if/then rules.
   - String matching evaluators (contains, exact, regex).
   - Numeric and account condition evaluators.
   - Auto-categorization and payee normalization actions.
   - Dry-run preview mode.
   - Priority-based conflict resolution.
2. **Transaction Review Inbox & Triage Queue (`transactions.html`, `js/features/transactions.js`):**
   - Review inbox UI view and navigation tab.
   - Triage queue for uncategorized or flagged transactions.
   - Interactive duplicate resolution dialog (Merge, Keep Both, Discard).
   - "Remember Categorization as Rule" workflow.
   - Review status tracking (`needs_review`, `reviewed`, `cleared`).
3. **Advanced Budgeting Mechanics:**
   - Rollover policies (surplus/deficit rollover).
   - Daily spending pace and month-end overspend projection.
   - Goal-linked budget line items.
   - Weekly, quarterly, and custom period support.
4. **Savings Goal Planning:**
   - Goal contribution planning calculator (target date -> required monthly contribution).
   - Intermediate milestone markers (25%, 50%, 75%).
   - Explicit goal pause/resume status (`active`, `paused`, `completed`).

---

## 10. Required Implementation Sequence

Phase D must be divided into five controlled, non-disruptive stages. Each stage must pass full regression testing before proceeding to the next:

```mermaid
flowchart TD
    D0["Stage D.0: Safety Baseline & Pre-Phase-D Checkpoint"]
    D1["Stage D.1: Budgeting Engine Repair & Period Enhancements"]
    D2["Stage D.2: Goals Enhancement & Contribution Planning"]
    D3["Stage D.3: Rules Engine Architecture & Matching Engine"]
    D4["Stage D.4: Transaction Review Inbox & Triage Workflow"]
    D5["Stage D.5: End-to-End Integration, Backup Validation & Audit"]

    D0 --> D1
    D1 --> D2
    D2 --> D3
    D3 --> D4
    D4 --> D5
```

### Stage D.0: Safety Baseline & Checkpoint Creation
1. Verify working-tree status and baseline test suite pass rate (259/259).
2. Create Git tag `checkpoint-pre-phase-d`.
3. Create a clean backup of current workspace state in the scratch directory.
4. Maintain strict adherence to read-only constraints until user authorization.

### Stage D.1: Budgeting Engine Repair & Period Enhancements
1. **Repair Period Calculation Defect:** Update `js/features/budgets.js` to compute category spending filtered by transaction date within the active budget period.
2. **Wire Up Period Filter Dropdown:** Connect `data-action="budget-period-select"` in `budgets.html` to `BudgetsFeature.render()`, supporting monthly, quarterly, and custom date ranges.
3. **Implement Daily Spending Pace & Burn Rate:** Add formula computing days elapsed in period vs total days, expected burn rate, and visual pace warnings.
4. **Add Rollover Framework:** Extend budget entity to support `rolloverPolicy: 'none' | 'rollover_surplus' | 'rollover_deficit' | 'rollover_both'`, computing carried-over balances.
5. **Regression Verification:** Verify Phase A, A.1, B, and C tests pass without regressions.

### Stage D.2: Goals Enhancement & Contribution Planning
1. **Goal Status & Pause/Resume:** Add `status: 'active' | 'paused' | 'completed'` to the goal model and implement `toggleGoalStatus()` in `Store`.
2. **Contribution Planning Calculator:** Add helper computing recommended monthly savings based on remaining balance and months until `targetDate`.
3. **Milestone Markers:** Enhance `GoalsFeature.render()` to indicate 25%, 50%, and 75% milestone markers on the progress track.
4. **Contribution History Tracking:** Expose contribution history log on the goal card derived from audit events / journal entries.
5. **Goal-Budget Linking:** Allow budget line items to designate a linked `goalId`.

### Stage D.3: Rules Engine Architecture & Matching Engine
1. **Define Rule Schema:** Create structured model:
   ```javascript
   {
     id: 'rul_123',
     name: 'Starbucks Dining Rule',
     priority: 10,
     active: true,
     conditions: [
       { field: 'description', operator: 'contains', value: 'Starbucks' },
       { field: 'amount', operator: 'lt', value: 50 }
     ],
     actions: [
       { type: 'set_category', value: 'Dining & Social' },
       { type: 'normalize_payee', value: 'Starbucks' }
     ],
     createdAt: '2026-11-25T12:00:00Z',
     matchCount: 0
   }
   ```
2. **IndexedDB Persistence & Store:** Integrate rules storage in `js/data/storage.js` and `js/core/state.js`, handling schema evolution cleanly.
3. **Rule Evaluator Module:** Implement `js/features/rules.js` / `js/intelligence/rules-engine.js` with operators (`contains`, `exact`, `starts_with`, `regex`, `>`, `<`, `==`). Ensure regex evaluations are safe from ReDoS.
4. **Dry-Run Preview:** Provide `previewRules(rules, transactions)` to simulate rule application without mutating state.
5. **Execution Integration:** Integrate rule evaluation into `addTransactionAsync()` and CSV import in `importer.js`.

### Stage D.4: Transaction Review Inbox & Triage Workflow
1. **Review Inbox UI Component:** Add a dedicated "Review Inbox" tab or subview in `transactions.html` and `js/features/transactions.js`.
2. **Triage Filter Queues:** Provide views for:
   - *Uncategorized:* Transactions with `category: 'General'` or missing categories.
   - *Duplicates:* Potential duplicates detected by timestamp and amount matching.
   - *Suspicious:* Transactions flagged by `AnomalyDetector`.
3. **Duplicate Resolution Modal:** Interactive comparison allowing the user to Merge, Keep Both, or Discard duplicate candidates.
4. **"Create Rule from Correction" Flow:** Prompt the user when manually editing a transaction category to automatically save a matching rule.
5. **Atomic Journal Sync:** Verify that recategorizing or editing transactions from the inbox triggers existing journal adjustment/reversal logic in `state.js` without drift.

### Stage D.5: End-to-End Integration, Backup Validation & Audit
1. **Backup / Restore Updates:** Update `js/data/backup.js` and `js/data/importer.js` to serialize, restore, and validate rules and review states.
2. **Comprehensive Test Suite:** Create `tests/phase-d-planning.mjs` covering all 4 modules.
3. **Full Regression Execution:** Run all 12 test suites (11 baseline + Phase D) ensuring 100% pass rate.
4. **Independent Acceptance Audit:** Prepare `docs/PHASE_D_IMPLEMENTATION_REPORT.md` and request final acceptance audit.

---

## 11. Proposed Test Plan

A dedicated test suite `tests/phase-d-planning.mjs` will be created using Puppeteer and headless Chrome, verifying:

| Test Group | Test Case Description | Expected Result |
|---|---|---|
| **T1: Budget Period Math** | Filter transactions across August 2026, July 2026, and June 2026. | Spent amounts are strictly isolated to transactions occurring within the target period. Historical transactions outside the period do not leak. |
| **T2: Budget Pace & Alerts** | Simulate day 15 of a 30-day period with 75% budget consumed. | Daily pace calculation returns projected overspend; UI renders Warning/Exceeded alert. |
| **T3: Budget Rollover** | Set surplus rollover policy; end month 1 with \$100 unspent. | Month 2 available budget is incremented by \$100. |
| **T4: Goal Planning Math** | Set goal with \$1,200 target, \$0 current, deadline 12 months out. | Required monthly savings computes to exactly \$100.00/month. |
| **T5: Goal Pause / Resume** | Toggle goal status to `paused`. | Goal status updates in IndexedDB and memory; contributions to paused goals prompt confirmation. |
| **T6: Goal Milestones** | Contribute funds to cross 25%, 50%, 75%, and 100% thresholds. | Milestone audit events are emitted; milestone visual markers update. |
| **T7: Rule Matching Engine** | Test `contains`, `exact`, `starts_with`, and safe `regex` conditions. | Transactions matching condition criteria have actions applied; non-matching records are untouched. |
| **T8: Rule Dry-Run Preview** | Run `previewRules()` on a set of 50 transactions. | Preview returns list of affected transactions and proposed patches without mutating `store.state` or IndexedDB. |
| **T9: Rule Duplicate Guard** | Execute rules twice against the same transaction set. | Transactions already categorized or cleared are not re-processed unnecessarily; hit counters reflect single execution. |
| **T10: Review Inbox Triage** | Import CSV with uncategorized and duplicate rows. | Rows appear in Review Inbox with appropriate triage badges (`uncategorized`, `duplicate_candidate`). |
| **T11: Duplicate Resolution** | User selects "Merge" on two duplicate transactions. | Primary transaction is preserved; duplicate is deleted; linked journal entries are reversed cleanly. |
| **T12: Rule from Correction** | Edit transaction from "General" to "Groceries" and select "Save as Rule". | New rule is created in `rules` store; subsequent matching transactions are auto-categorized. |
| **T13: Concurrency on Phase D** | Execute concurrent budget limit edit and goal contribution from two tabs. | Web Lock sequences operations; both changes persist cleanly without data loss or version skew. |
| **T14: Backup Round-Trip** | Export backup containing budgets, goals, rules, and review statuses, then restore into fresh database. | All rules, budget periods, rollovers, and goal milestones are preserved bit-for-bit. |

---

## 12. Risks and Dependencies

1. **Risk of Regressing Existing Budget/Goal Persistence Tests:**
   - *Description:* Suites `phase-a1-closure.mjs`, `phase-a1-concurrency.mjs`, and `real-idb-persistence.mjs` test `addBudgetAsync()`, `editBudgetAsync()`, `addGoalAsync()`, and `contributeGoalAsync()`.
   - *Mitigation:* The existing parameter signatures, return structures, and ID prefix conventions (`bgt_`, `gol_`) must remain 100% backward compatible. New fields (e.g. `rolloverPolicy`, `status`) must be optional with safe defaults.
2. **IndexedDB Version Upgrade Hazard:**
   - *Description:* Introducing a new `rules` object store requires bumping IndexedDB version to v4. A faulty migration could drop or fail to upgrade existing v3 accounting stores.
   - *Mitigation:* The `onupgradeneeded` handler in `js/data/indexeddb.js` must check `!db.objectStoreNames.contains('rules')` and avoid recreating existing stores. A rollback fallback must be tested.
3. **ReDoS (Regular Expression Denial of Service) in Rules:**
   - *Description:* If users input arbitrary regular expressions for payee matching, complex patterns could freeze the browser main thread.
   - *Mitigation:* Implement strict regex validation, timeout protection, or restrict user input to glob/wildcard patterns converted to safe regexes.
4. **Accounting Ledger Drift on Transaction Recategorization:**
   - *Description:* When the review inbox corrects a transaction's category, failure to update the linked nominal COA posting would cause a discrepancy between the transaction ledger and general ledger.
   - *Mitigation:* Ensure `editTransaction()` in `js/core/state.js` continues to invoke `createAdjustmentJournalEntry()` so nominal revenue/expense COA allocations remain synchronized.
5. **Stage 3 Gating Invariant:**
   - *Description:* Enabling `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` prematurely would switch balance calculations to global journal derivation before final validation.
   - *Mitigation:* Explicitly verify `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED === false` before and after all Phase D changes.

---

## 13. Known Limitations Carried Forward

The following low-priority and non-blocking architectural limitations documented in Phases B and C remain active and carried forward:

1. **L1 — Minor Units Scientific Notation on Numbers $\ge 10^{21}$:**
   - *Reference:* `docs/PHASE_B_FINAL_INDEPENDENT_ACCEPTANCE_AUDIT.md:72-74`, `js/accounting/minor-units.js:29-73`.
   - *Details:* `toMinorUnits()` converts numeric inputs $\ge 1e21$ using exponential string representation (`1e+21`). String scientific inputs are rejected. Real-world monetary values are orders of magnitude below this threshold.
2. **L2 — Reconciliation Single-Store Posting Check:**
   - *Reference:* `docs/PHASE_B_FINAL_INDEPENDENT_ACCEPTANCE_AUDIT.md:74-77`, `js/accounting/reconciliation.js:45-160`.
   - *Details:* `reconcileWorkspace()` validates debit/credit balance from the postings array embedded in `journal_entries` records rather than querying the standalone IndexedDB `journal_postings` store.
3. **L3 — Stage 3 Derived Balances Inactive:**
   - *Reference:* `js/core/config.js:42`.
   - *Details:* `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` is intentionally `false`. Stage 1 dual-write shadow and Stage 2 reconciliation are active.
4. **L4 — Non-Atomic Two-Phase IDB Transaction for Entity Data and Version Counter:**
   - *Reference:* `docs/PHASE_C_FINAL_INDEPENDENT_ACCEPTANCE_AUDIT.md:67-71`.
   - *Details:* In `_executeDurableMutation()`, `persistCall()` commits entity data to IndexedDB, and `bumpAuthoritativeVersion()` increments `workspace_version` in a separate transaction. Both execute within the exclusive Web Lock.
5. **L5 — Static Lease TTL in Cross-Tab Fallback Mode:**
   - *Reference:* `docs/PHASE_C_FINAL_INDEPENDENT_ACCEPTANCE_AUDIT.md:71-74`.
   - *Details:* The IndexedDB lease fallback coordinator uses a static 10-second TTL without an active heartbeat, relying on `navigator.locks` in all standard modern browsers.

---

## 14. Pre-Implementation Audit Verdict

**`AUDIT COMPLETE — READY FOR PHASE D IMPLEMENTATION PLANNING`**

The Ledgexia workspace has been independently inspected. All baseline test suites pass with **259/259** assertions. The implementation status of the four Phase D modules is comprehensively mapped with exact file citations and line numbers. The critical defect in budget period spending calculations has been isolated, and the implementation sequence and test plan are established to prevent any architectural or financial regression.

*No source files, tests, configuration, Git history, or user data were modified during this inspection.*
