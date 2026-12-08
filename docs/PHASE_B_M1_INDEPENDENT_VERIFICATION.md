# Ledgexia — Phase B M1 Independent Verification Report

**Verdict:** `VERIFIED WITH CONDITIONS`  
**Audit Date:** 2026-11-25  
**Workspace:** `C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia`  
**Branch / HEAD:** `repair/phase-a-persistence-defects` @ `1b28846b35c3e92df3a16a5ad3812cb27398e2bf`  
**Preserved Checkpoint Tag:** `checkpoint-pre-phase-b`  
**Mode:** Strict Read-Only Audit (no source files, tests, or interaction-audit artifacts modified; no commits, merges, pushes, or Phase C work)

---

## 1. M1 Round-Trip Verification

Inspected `js/data/backup.js`, `js/data/storage.js`, `js/data/importer.js`, `js/core/state.js`, `js/data/migration.js`, `js/core/app.js`, and `tests/phase-b-accounting.mjs` (Part 5), and executed both the regression suite and an isolated read-only Puppeteer probe.

- **`BackupManager.createBackupAsync()` (`js/data/backup.js:27-41`)** drains pending writes (`store.waitForPersistence()`) and calls `storage.exportAuthoritativeData()` (`js/data/storage.js:410-486`), which reads `accounts`, `transactions`, `budgets`, `goals`, `recurring`, `meta`, `chart_of_accounts`, `journal_entries`, `reconciliations`, and `audit_events` directly from IndexedDB.
- **`Importer.restoreBackupObject()` (`js/data/importer.js:166-193`)** now forwards `journalEntries` and `chartOfAccounts` into `store.setState(restorePayload, true)`.
- **`store.setState()` (`js/core/state.js:219-232`)** takes the authoritative preservation branch when both `Array.isArray(partialState.chartOfAccounts)` and `Array.isArray(partialState.journalEntries)` are true, running `syncChartOfAccounts()` (preserving inactive `active: false` COA records) and retaining the exact `journalEntries` array without calling `backfillWorkspaceAccounting()`.
- **`storage.persistStateToIndexedDB()` (`js/data/storage.js:178-266`)** writes `chart_of_accounts`, `journal_entries`, and flattened `journal_postings` in one `readwrite` IndexedDB transaction with cursor-based deletion reconciliation.
- **Reload Hydration (`js/core/app.js:107-124`, `js/data/migration.js:477-502`, `533-548`):** On reload, `migrationEngine.hydrateState()` loads `chart_of_accounts` and `journal_entries` from IndexedDB (`_status: 'AUTHORITATIVE'`), and `ensureAccountingBackfill()` returns `{ performed: false }` because `accounting_backfill_v3` is `COMPLETED`.

**Confirmed preserved across export → clean restore → IndexedDB → page reload:**
- All `chartOfAccounts` records, including inactive (`active: false`) closed accounts.
- All `journalEntries` with exact original IDs (zero duplicates, zero synthetic `je_tx_*` replacements).
- All `journal_postings` records and integer minor-unit amounts.
- `REVERSAL` entries and `reversalOf` relationships.
- `replacesEntryId` links.
- `ADJUSTMENT` entries.
- Original transaction references (`referenceTransactionId`).

---

## 2. Backup Validation Audit (`Importer.validateBackupPayload`)

Inspected `js/data/importer.js:20-159` and executed targeted read-only validation probes:

| Check | Status | Observed Behavior |
| --- | --- | --- |
| Missing or malformed accounting fields | **PASS** | Rejects non-array `chartOfAccounts` / `journalEntries`, non-object items, missing/empty string `id`, and `< 2` postings per entry. (Does not check optional COA subfields like `type`/`currency`.) |
| Duplicate journal IDs | **PASS** | Rejects duplicate `je.id` via `seenJeIds` (`L124, L129-L132`). |
| Invalid debit/credit amounts | **PASS** | Rejects non-safe-integer, negative, both-zero, or both-positive `debitMinor`/`creditMinor` (`L139-L143`). |
| Unbalanced entries | **PASS** | Rejects entries where per-currency `debitMinor <= 0` or `debitMinor !== creditMinor` (`L144-L154`). |
| Multi-currency validation | **PASS** | Validates balance independently per normalized currency (`byCur` map). |
| Legacy backups without accounting data | **PASS** | Accepts backups omitting `chartOfAccounts` and `journalEntries`; `restoreBackupObject()` omits both so `store.setState()` runs `backfillWorkspaceAccounting()`. |
| Reject before mutating user data | **PASS** | `restoreBackupObject()` validates before `store.setState()` and returns `{ success: false, error }` without touching memory or IDB. |
| Missing chart-of-accounts references | **GAP (Condition)** | **Not checked.** Probe confirmed a posting referencing `coa_DOES_NOT_EXIST` returned `valid: true`. |
| Invalid reversal references | **GAP (Condition)** | **Not checked.** Probe confirmed an orphaned `REVERSAL` with `reversalOf: 'je_NONEXISTENT'` returned `valid: true`. |
| Duplicate or malformed postings | **GAP (Condition)** | **Partial.** Amounts/balance are checked, but `l.id` presence/uniqueness and `l.coaAccountId` presence are not checked. Probe confirmed duplicate posting ID `jp_same` returned `valid: true` (and missing `l.id` would be silently skipped by `persistStateToIndexedDB` at `storage.js:198`). |

---

## 3. Atomic Restoration & Concurrency Verification

`tests/phase-b-accounting.mjs` Part 5 did not include an IDB `tx.abort()` or repeated-restore test case for `Importer.restoreBackupObject()`, so both were independently verified via an isolated read-only Puppeteer probe against `accounts.html` (`LedgexiaDB v3`):

- **Injected IndexedDB `tx.abort()` during `Importer.restoreBackupObject()`:**
  - `restoreBackupObject()` returned `{ success: false }` (`failedRestoreSuccess: false`).
  - Existing workspace in-memory state (`acc_b1`, balance `6000`) remained intact (`memPreservedOnAbort: true`).
  - Existing IndexedDB `accounts` and `journal_entries` remained intact (`idbAccPreservedOnAbort: true`, `idbJesPreservedOnAbort: true`).
  - `store._exclusiveStateLock` was released cleanly (`lockReleasedAfterAbort: true`).
- **Repeated restore (`Importer.restoreBackupObject(snapA)` called twice):**
  - Both calls returned `{ success: true }`.
  - IndexedDB `journal_entries` and `journal_postings` counts matched `snapA` exactly with zero duplication (`noDupJesAfterRepeat: true`, `noDupPostingsAfterRepeat: true`).
- **Reload & Stage 3:**
  - Confirmed across `tests/phase-b-accounting.mjs` assertions 20–22 that reloaded `journal_entries` and inactive `chart_of_accounts` remain intact and `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` / `derivedBalancesEnabled` remain disabled (`false` / `undefined`).

---

## 4. Regression Test Execution

All 10 regression suites were executed sequentially on 2026-11-25 in the workspace (`Node.js v24.18.0`, headless Google Chrome via Puppeteer on Windows):

Command:
```powershell
Set-Location "C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia"; $suites = @("tests/server-security.mjs","tests/integration.mjs","tests/user-journey.mjs","tests/financial-accounting.mjs","tests/foundation-tests.mjs","tests/browser-runtime.mjs","tests/real-idb-persistence.mjs","tests/phase-a1-closure.mjs","tests/phase-a1-concurrency.mjs","tests/phase-b-accounting.mjs"); foreach ($s in $suites) { Write-Output "=== $s ==="; node $s; Write-Output "EXIT:$LASTEXITCODE" }
```

| Suite | Passed | Failed | Exit Code |
| --- | ---: | ---: | ---: |
| `tests/server-security.mjs` | 20 | 0 | 0 |
| `tests/integration.mjs` | 22 | 0 | 0 |
| `tests/user-journey.mjs` | 12 | 0 | 0 |
| `tests/financial-accounting.mjs` | 20 | 0 | 0 |
| `tests/foundation-tests.mjs` | 30 | 0 | 0 |
| `tests/browser-runtime.mjs` | 20 | 0 | 0 |
| `tests/real-idb-persistence.mjs` | 48 | 0 | 0 |
| `tests/phase-a1-closure.mjs` | 32 | 0 | 0 |
| `tests/phase-a1-concurrency.mjs` | 21 | 0 | 0 |
| `tests/phase-b-accounting.mjs` | 22 | 0 | 0 |
| **Total** | **247** | **0** | **0** |

---

## 5. Reassessment of Existing Low-Priority Findings

1. **L1 — Scientific-notation overflow in `toMinorUnits()` (`js/accounting/minor-units.js:29-73`):**
   - **Still present.** For numeric inputs `>= 1e21`, `value.toFixed(exp)` (`L40`) returns exponential notation (e.g. `"1e+21"`), causing `parseInt("1e+21", 10)` (`L60`, `L65`) to silently parse `1` instead of throwing an overflow error. String inputs with scientific notation are already rejected by `/^[+-]?\d+(?:\.\d+)?$/` (`L43`).
2. **L2 — Reconciliation not cross-checking `journal_postings` (`js/accounting/reconciliation.js:45-160`):**
   - **Still present.** `reconcileWorkspace(state)` reconciles solely against `state.journalEntries` and does not inspect or cross-check IndexedDB's separate `journal_postings` store for missing, orphaned, or divergent posting rows. (During backup restore, `storage.persistStateToIndexedDB()` rebuilds `journal_postings` from `journalEntries` atomically, so M1 restore keeps them aligned on write.)

---

## 6. Conditions for Full Closure

1. **Backup validation hardening (`js/data/importer.js`):** Add checks in `validateBackupPayload()` for posting `id` presence/uniqueness, `coaAccountId` presence and existence against `backup.chartOfAccounts` (or system COA accounts), and `reversalOf` / `replacesEntryId` referential integrity within `backup.journalEntries`.
2. **Regression suite coverage (`tests/phase-b-accounting.mjs`):** Add explicit assertions in Part 5 for IDB `tx.abort()` rollback during `Importer.restoreBackupObject()` and idempotent repeated restore.
