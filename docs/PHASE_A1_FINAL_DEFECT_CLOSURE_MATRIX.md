# Phase A.1 Final Defect Closure Matrix

**Reference Audit:** [`docs/PHASE_A1_INDEPENDENT_ACCEPTANCE.md`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/docs/PHASE_A1_INDEPENDENT_ACCEPTANCE.md)  
**Baseline Verdict Prior to Repair:** `ACCEPTED WITH CONDITIONS`  
**Repair Docs:** [`docs/PHASE_A1_FINAL_CONCURRENCY_REPAIR.md`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/docs/PHASE_A1_FINAL_CONCURRENCY_REPAIR.md) | [`docs/PHASE_A1_CONCURRENCY_TEST_RESULTS.md`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/docs/PHASE_A1_CONCURRENCY_TEST_RESULTS.md)

---

## 1. Concurrency & Rollback Defects Tracked in This Repair

| Audit ID | Finding / Condition | Severity | Implementation Change | Verification Evidence | Closure Status |
| --- | --- | --- | --- | --- | --- |
| **New Regression** (`state.js`) | `editRecurring()` rollback only restored `status` instead of the full previous recurring record (`title`, `amount`, `category`, `frequency`, `accountId`, `type`, `nextRun`) | MEDIUM | [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js#L1174-L1328): `_extractPatchAndPrev`, `_rollbackEntityFields`, `_buildEntityForPersist`, and `_checkLifecycleConflict` wired across `editRecurring()` and `toggleRecurringStatus()` | `phase-a1-concurrency.mjs` `R1–R6` (6/6 PASS); `phase-a1-closure.mjs` `F3.editRecurringAsync`, `F3.UI-3`, `F3.UI-4` PASS | **Closed** |
| **Concurrency Boundary A** (`state.js`) | `editAccount()` used `prevState` / skipped safe concurrent balance+metadata composition against concurrent `addTransaction`, `editTransaction`, `deleteTransaction`, `transfer`, `contributeGoal`, and overlapping `editAccount` | MEDIUM | [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js#L981-L1035): Balance deltas separated via `_computeAccountDeltas` / `_applyAccountDeltas`; metadata tracked via `_extractPatchAndPrev` / `_rollbackEntityFields`; pre-commit IDB snapshot stripped via `_buildEntityForPersist` | `phase-a1-concurrency.mjs` `A1–A6` (6/6 PASS); `phase-a1-closure.mjs` `F3.editAccountAsync`, `F3.UI-1`, `F3.UI-2` PASS | **Closed** |
| **Concurrency Boundary B** (`state.js`) | `setState(..., true)` wrote all 5 stores via `persist()`, raced with pending entity mutations, and skipped `prevState` rollback when `_mutationSeq !== seq` | MEDIUM | [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js#L138-L269): Collection-replacing `setState` rejects when `_pendingOps.length > 0`, acquires `_exclusiveStateLock`, rejects overlapping writes, and rolls back unconditionally; metadata-only `setState` (`user`/`settings`/`ui`) writes scoped `app_cache:workspace_meta` and rolls back via `_rollbackMetaFields` | `phase-a1-concurrency.mjs` `S1–S5` (5/5 PASS) | **Closed** |
| **Concurrent Cross-Mutation Guards** | Double concurrent failures risking stale `prevState` fallback; same-ID lifecycle overlaps (`edit` vs `delete`, concurrent same-transaction `edit`); duplicate `pending` toast retention pushing `notifications` over cap | MEDIUM | [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js#L341-L550): Unconditional `rollbackUpdater` invocation; `_checkLifecycleConflict` in browser runtime; removal of temp `durability: 'pending'` notification prior to failure card emission | `phase-a1-concurrency.mjs` `G1–G3` (4/4 PASS); `phase-a1-closure.mjs` `32/32` PASS | **Closed** |

---

## 2. Complete Mutation-Method Matrix (Post-Repair Audit)

All 18 store mutation methods (`17` CRUD/transfer/goal/recurring actions + `importTransactionsBatchAsync`) plus `setState` in [`js/core/state.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js):

| Method | Delta Isolation | Field Patch & Handoff Rollback | Pre-Commit Persist Strip | Same-ID Lifecycle Guard (Browser) | Exclusive Lock Guard |
| --- | --- | --- | --- | --- | --- |
| `setState(partial, true)` (entity collections) | N/A (exclusive full state) | Unconditional `prevState` restore | Exclusive lock prevents overlap | N/A | Acquires `_exclusiveStateLock`; rejects if `_pendingOps.length > 0` |
| `setState(partial, true)` (`user`/`settings`/`ui` meta only) | N/A (metadata only) | `_rollbackMetaFields` | `_buildMetaRecordForPersist` (`app_cache:workspace_meta`) | Keyed on `__meta__` | Rejects if `_exclusiveStateLock` |
| `addTransaction` | `_computeAccountDeltas` / `_applyAccountDeltas` | Filters inserted `id` | `_buildEntityForPersist` + `_buildRelatedAccounts` | `add` | Yes |
| `editTransaction` | `_computeAccountDeltas` / `_applyAccountDeltas` | `_rollbackEntityFields` (`transactions`) | `_buildEntityForPersist` + `_buildRelatedAccounts` | `edit` (blocks concurrent `edit`/`delete` on `tx.id`) | Yes |
| `deleteTransaction` | `_computeAccountDeltas` / `_applyAccountDeltas` | Restores `target` unless active later ops | `_buildRelatedAccounts` + `deleteEntity` | `delete` | Yes |
| `transferBetweenAccounts` | `_computeAccountDeltas` / `_applyAccountDeltas` | Filters synthetic transfer rows | `_buildEntityForPersist` + `_buildRelatedAccounts` | Pair IDs | Yes |
| `addAccount` | Initial balance on created record | Filters inserted `id` | `_buildEntityForPersist` | `add` | Yes |
| `editAccount` | `_computeAccountDeltas` / `_applyAccountDeltas` | `_rollbackEntityFields` (`accounts`, excluding `balance`) | `_buildEntityForPersist` | `edit` | Yes |
| `deleteAccount` | Cascades removed account/txs safely | Restores `target` + `orphanedTxs` | Multi-store atomic delete via `persistEntityMutation` | `delete` | Yes |
| `addRecurring` | N/A | Filters inserted `id` | `_buildEntityForPersist` | `add` | Yes |
| `editRecurring` | N/A | `_rollbackEntityFields` (all edited fields) | `_buildEntityForPersist` | `edit` | Yes |
| `toggleRecurringStatus` | N/A | `_rollbackEntityFields` (`status`) | `_buildEntityForPersist` | `edit` | Yes |
| `deleteRecurring` | N/A | Restores `target` | `deleteEntity` | `delete` | Yes |
| `addBudget` | N/A | Filters inserted `id` | `_buildEntityForPersist` | `add` | Yes |
| `editBudget` | N/A | `_rollbackEntityFields` (all edited fields) | `_buildEntityForPersist` | `edit` | Yes |
| `deleteBudget` | N/A | Restores `target` | `deleteEntity` | `delete` | Yes |
| `addGoal` | N/A | Filters inserted `id` | `_buildEntityForPersist` | `add` | Yes |
| `editGoal` | N/A | `_rollbackEntityFields` (excludes `currentAmount`, restores previous milestone state) | `_buildEntityForPersist` | `edit` | Yes |
| `contributeGoal` | `_computeAccountDeltas` (`accountDeltas`, `-1`) | Reverts `targetGoal.currentAmount` delta & recalculates `completed` | `_buildEntityForPersist` + `_buildRelatedAccounts` | `edit` | Yes |
| `deleteGoal` | N/A | Restores `target` | `deleteEntity` | `delete` | Yes |
| `importTransactionsBatchAsync` (`js/core/state.js#L725-L787`, called by `Importer.importCSV`) | `_computeAccountDeltas` / `_applyAccountDeltas` | Filters batch IDs (`!newIds.has(t.id)`) + `_applyAccountDeltas(..., -1)` | `storage.persistEntityMutation('transactions', newTxs, _buildRelatedAccounts(...))` | Synthetic `batch_*` op entry | Yes (checks `_exclusiveStateLock` before mutating) |

---

## 3. Explicitly Open / Deferred Items (Unchanged by Design)

Per [`docs/PHASE_A1_INDEPENDENT_ACCEPTANCE.md`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/docs/PHASE_A1_INDEPENDENT_ACCEPTANCE.md), the following architectural boundaries and Low-severity items were intentionally preserved without scope creep into Phase B or Phase C:

| Category | Item | Status / Planned Phase |
| --- | --- | --- |
| **Single-Tab Boundary / Phase C** | Missing `beforeunload` warning when `store.persistenceStatus === 'PENDING'` | Open / Phase C or dedicated UI hardening |
| **Single-Tab Boundary / Phase C** | `idbEngine.open()` `onblocked` handler logs warning without timeout/rejection | Open / Phase C |
| **Cross-Tab Concurrency** | Multi-tab locking (`BroadcastChannel` / `navigator.locks`) | Deferred — Phase C (NOT YET APPROVED) |
| **Double-Entry Ledger / Audit** | Double-entry journal & append-only `audit_events` event writing | Deferred — Phase B (NOT YET APPROVED) |
| **Low Items (Prior Audit)** | Inline error banners on `accounts.html`/`recurring.html`; self-transfer guard; CSV raw comma splitting; orphan quarantine recovery UI; HTML escaping in `view-*-detail` | Unchanged LOW items preserved from prior audit |
| **Test Coverage Caveats** | `scripts/certify-interaction.mjs` not re-run here to avoid overwriting tracked `docs/interaction-audit.*`; `F3.14` in `tests/phase-a1-closure.mjs` uses one mocked persistence rejection alongside real `tx.abort()` tests; `tests/integration.mjs`, `user-journey.mjs`, `financial-accounting.mjs`, and `foundation-tests.mjs` run under Node without browser `indexedDB` | Documented honestly in test results |
