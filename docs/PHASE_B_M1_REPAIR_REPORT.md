# Ledgexia — Phase B M1 Repair Report

## 1. Executive Summary
- **Defect Repaired:** **M1** (Accounting Backup and Restore Data Loss) from `docs/PHASE_B_INDEPENDENT_ACCEPTANCE_AUDIT.md`.
- **Root Cause:** `Importer.restoreBackupObject()` in `js/data/importer.js` validated `backup.journalEntries` in `validateBackupPayload()` but omitted `chartOfAccounts` and `journalEntries` when constructing the payload passed to `store.setState(..., true)`. Because `store.setState()` only preserves accounting history when both `Array.isArray(partialState.chartOfAccounts)` and `Array.isArray(partialState.journalEntries)` are true, restoring an authoritative Phase B backup triggered `backfillWorkspaceAccounting()`, regenerating synthetic journal entries and losing original entry IDs, `REVERSAL` chains, `replacesEntryId` links, `ADJUSTMENT` entries, and inactive `chartOfAccounts` records.
- **Resolution:** Updated `validateBackupPayload()` and `restoreBackupObject()` in `js/data/importer.js` to validate `chartOfAccounts` and journal entry ID uniqueness, and to forward `journalEntries` and `chartOfAccounts` into `store.setState(restorePayload, true)` while preserving legacy Phase A backup fallback behavior. Added M1 regression coverage in `tests/phase-b-accounting.mjs` (Part 5).
- **Verification Outcome:** All 10 test suites passed (`247 Passed, 0 Failed`), with zero uncaught browser page errors.

## 2. Git Baseline and Scope Confirmation
- **Workspace:** `C:\Users\Lenovo\.gemini\antigravity\scratch\ledgexia`
- **Branch:** `repair/phase-a-persistence-defects`
- **HEAD Commit:** `1b28846b35c3e92df3a16a5ad3812cb27398e2bf` (unchanged; no commits, amends, rebases, merges, or tags were created)
- **Checkpoint Tag:** `checkpoint-pre-phase-b` (preserved)
- **Scope Boundaries Respected:**
  - Only **M1** was repaired.
  - **L1** (`toMinorUnits()` scientific notation) and **L2** (`reconcileWorkspace()` separate `journal_postings` check) were **not** modified.
  - Stage 3 global journal-derived balances (`CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED`) remain **disabled (`false`) by default**.
  - Phase C was **not** started.
  - Existing audit reports were **not** modified or overwritten.

## 3. Root Cause Analysis
1. In `js/data/importer.js`, `Importer.restoreBackupObject()` previously passed only `{ transactions, accounts, budgets, goals, recurring, settings }` to `await store.setState(..., true)`.
2. In `js/core/state.js`, `store.setState(partialState, true)` checks whether both `Array.isArray(partialState.chartOfAccounts)` and `Array.isArray(partialState.journalEntries)` are true. When either is omitted (as occurred on Phase B backup restore), `store.setState()` falls back to `backfillWorkspaceAccounting()`, which synthesizes new `je_tx_*` entries and opening adjustments from the restored transactions/accounts.
3. Additionally, `validateBackupPayload()` in `js/data/importer.js` did not validate `backup.chartOfAccounts` structure or duplicate `je.id` values within `backup.journalEntries`.

## 4. Implemented Changes
### `js/data/importer.js`
- **`validateBackupPayload()` (`L109-L156`):**
  - Added structural validation when `backup.chartOfAccounts !== undefined`: requires an array where every item is a non-null object with a non-empty string `id`.
  - Added duplicate `je.id` detection (`seenJeIds`) when iterating `backup.journalEntries`, alongside the existing posting-count, minor-unit integer, and per-currency balance checks.
- **`restoreBackupObject()` (`L174-L192`):**
  - Constructs `restorePayload` with `{ transactions, accounts, budgets, goals, recurring, settings }`.
  - When `Array.isArray(backup.journalEntries)` is true, attaches `restorePayload.journalEntries = backup.journalEntries` and `restorePayload.chartOfAccounts = Array.isArray(backup.chartOfAccounts) ? backup.chartOfAccounts : []` so `store.setState(restorePayload, true)` takes the authoritative accounting preservation branch instead of synthetic backfill.
  - When `backup.journalEntries` is omitted but `Array.isArray(backup.chartOfAccounts)` is true, attaches `restorePayload.chartOfAccounts = backup.chartOfAccounts`.
  - When neither is present (legacy Phase A backups), omits both so `store.setState()` continues to run `backfillWorkspaceAccounting()`.

### `tests/phase-b-accounting.mjs`
- **Part 5 (M1) Regression Tests (`assertions 20-22`):**
  - Exports an authoritative Phase B backup via `BackupManager.createBackupAsync()` containing an active account, a closed/deleted account (`active: false` COA + `ACCOUNT_CLOSURE`), an edited transaction (`REVERSAL` + replacement with `replacesEntryId`), a deleted transaction (`REVERSAL`), and an explicit balance `ADJUSTMENT`.
  - Restores into a clean isolated Chrome `BrowserContext` via `Importer.restoreBackupObject(snap)` and verifies:
    - Exact original `journalEntries` IDs are preserved with zero duplicates and zero synthetic `je_tx_tx_m1*` replacements.
    - `REVERSAL` entries, `replacesEntryId` links, `ADJUSTMENT` entries, inactive COA records, and `journal_postings` counts survive export/restore.
    - Restored workspace reconciles `PASSED` across a full page reload, rejects invalid backup payloads (duplicate `je.id`, non-array `chartOfAccounts`, unbalanced `journalEntries`), and keeps Stage 3 disabled (`derivedBalancesEnabled !== true && DERIVED_BALANCES_ENABLED !== true`).

## 5. Verification Results (Post-Final-Edit)
All 10 test suites were executed sequentially after the final edit:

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

## 6. Stage 3 & Phase C Status Confirmation
- **Stage 3 (`DERIVED_BALANCES_ENABLED`):** Confirmed `false` by default in `js/core/config.js` and verified disabled post-restore and post-reload in `tests/phase-b-accounting.mjs` assertion 22.
- **Phase C:** Not started.
