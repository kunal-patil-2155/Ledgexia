# Ledgexia Phase B — Requirements & Defect Closure Matrix

**Target Specification:** Phase B — Double-Entry Accounting & Financial Integrity  
**Status:** Implementation & Verification Complete — Ready for Independent Phase B Acceptance Audit (`Stage 3 derived balances disabled by default per rollout gate`)

---

## 1. Phase B Requirements Coverage Matrix

| Requirement Area | Implementation Location | Verification Evidence | Status |
| --- | --- | --- | --- |
| **1. Pre-Phase-B Safety & Baseline** | Tag `checkpoint-pre-phase-b` (`1b28846`); backup in scratch; baseline documented in [`docs/PHASE_B_IMPLEMENTATION_REPORT.md`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/docs/PHASE_B_IMPLEMENTATION_REPORT.md) | `git tag`, `git status -sb`, scratch backup verified | **Complete** |
| **2. 5-Class Chart of Accounts & Integer Minor Units** | [`js/accounting/minor-units.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/accounting/minor-units.js), [`js/accounting/chart-of-accounts.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/accounting/chart-of-accounts.js) | `tests/phase-b-accounting.mjs` #1–#4, #14 | **Implemented & Verified** |
| **3. Transaction Integration (All Types + Adjustments)** | [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js), [`js/accounting/journal-engine.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/accounting/journal-engine.js) | `tests/phase-b-accounting.mjs` #6–#8, #11; `tests/financial-accounting.mjs` `20/20` | **Implemented & Verified** |
| **4. Immutable Reversals & Duplicate Guard** | `createReversalEntry`, `reverseJournalEntryAsync`, `editTransaction`, `deleteTransaction` | `tests/phase-b-accounting.mjs` #5, #7 | **Implemented & Verified** |
| **5. Three-Stage Safe Rollout** | [`js/core/config.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/config.js), [`js/accounting/reconciliation.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/accounting/reconciliation.js), [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js) | Stage 1 default `false`; Stage 2 accurate; Stage 3 blocked when dirty, passes when clean (#15–#17) | **Implemented & Verified** |
| **6. IndexedDB v3 Migration & Atomic Writes** | [`js/data/indexeddb.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/data/indexeddb.js), [`js/data/storage.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/data/storage.js), [`js/data/migration.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/data/migration.js), [`js/data/importer.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/data/importer.js) | `tests/phase-b-accounting.mjs` #1, #10, #11, #18; `real-idb-persistence.mjs` `48/48` | **Implemented & Verified** |
| **7. UI Visibility (COA, Journal, Reconciliation, Warnings)** | [`accounts.html`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/accounts.html), [`js/features/accounts.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/features/accounts.js), [`reports.html`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/reports.html), [`js/features/reports.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/features/reports.js), [`js/core/app.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/app.js) | `tests/phase-b-accounting.mjs` #17; `browser-runtime.mjs` `20/20` (ActionDispatcher clean) | **Implemented & Verified** |
| **8. Phase A Regression Preservation** | All Phase A/A.1 persistence & concurrency paths preserved | All 9 Phase A suites (`225/225`) + Phase B (`19/19`) PASS | **Verified** |

---

## 2. Defects Discovered & Resolved During Continuous Cycle

| # | Issue Found During Inspection / Audit | Root Cause | Resolution Applied | Regression Check |
| --- | --- | --- | --- | --- |
| 1 | `_applyTransactionToAccounts` ignored `destinationAmount` / `fxRate` on FX transfers | Transfers added source `tx.amount` directly to destination account balance | Updated `_applyTransactionToAccounts` in `js/core/state.js` to convert in minor units using `destinationAmount` / `fxRate` | `phase-b-accounting.mjs` #13, #14 PASS |
| 2 | `editAccount` computed balance delta via `Math.round(... * 100) / 100` floats | Non-integer float calculation inconsistent with 0/3-decimal currencies | Switched `editAccount` delta math to `toMinorUnits` / `fromMinorUnits` in `js/core/state.js` | `phase-b-accounting.mjs` #6; `phase-a1-concurrency.mjs` `A1–A6` PASS |
| 3 | `Importer.validateBackupPayload` did not validate tampered `journalEntries` in JSON backups | Restoring a manually altered JSON backup could import unbalanced entries | Added per-currency minor-unit & `>= 2` posting validation in `js/data/importer.js` | `phase-b-accounting.mjs` #10 checks tampered JSON rejection (`valid === false`) PASS |
| 4 | Post-v3 discrepancy reload hazard if backfill auto-ran on every boot | Blind backfill on every startup would mask tampered/missing post-v3 entries | Guarded one-time v2->v3 historical backfill behind `meta.accounting_backfill_v3` (`migration.js`) | `phase-b-accounting.mjs` #16 & #18 PASS |
| 5 | `FormatUtil` missing import in `app.js` `view-transaction-detail` | Added `FormatUtil.escapeHTML` usage in modal details | Added explicit `FormatUtil` import in `js/core/app.js` | `browser-runtime.mjs` `20/20` & `phase-b-accounting.mjs` `0` page errors |
| 6 | **M1:** `Importer.restoreBackupObject` omitted `chartOfAccounts` and `journalEntries` on restore | `store.setState(..., true)` fell back to synthetic `backfillWorkspaceAccounting()`, losing original IDs, reversals, adjustments, and inactive COA | Forwarded `journalEntries` & `chartOfAccounts` in `restoreBackupObject()`; added `chartOfAccounts` & duplicate JE ID checks in `validateBackupPayload()` | `phase-b-accounting.mjs` Part 5 (#20–#22) PASS |
| 7 | **M1 Validation Conditions:** `validateBackupPayload` did not verify posting `coaAccountId` refs, `reversalOf`/`replacesEntryId` refs, or posting `id` uniqueness | Incomplete structural/referential validation on imported accounting payloads | Added COA ref resolution, `reversalOf`/`replacesEntryId` referential & duplicate-reversal checks, and global posting `id` presence/uniqueness checks in `js/data/importer.js` | `phase-b-accounting.mjs` Part 6 (#23–#24) PASS (`24/24`) |

---

## 3. Deferred / Excluded Scope (Unchanged per Rules)
- **Phase C (Not Started):** Cross-tab locking, `BroadcastChannel` coordination, `navigator.locks`, multi-device / cloud synchronization.
- **Stage 3 Default Activation:** Intentionally left `false` (`Stage 1 Dual-Write Shadow` + `Stage 2 Reconciliation` active) pending independent acceptance audit.
- **Low-Priority Findings (Unchanged):** L1 (`toMinorUnits()` scientific notation `>= 1e21`) and L2 (`reconcileWorkspace()` separate `journal_postings` store cross-check) remain deferred per scope rules.
- **Excluded Test Command:** `scripts/certify-interaction.mjs` was not executed to preserve tracked `docs/interaction-audit.json` and `docs/interaction-audit.md`.
