# Phase E1 — Advanced Recurring Finance: Technical Specification

## 1. Existing Recurring Architecture Assessment
Current `js/features/recurring.js` is a UI controller over `state.recurring` (IndexedDB `recurring` store). It supports frequency (weekly/biweekly/monthly/quarterly/yearly), amount, type (income/expense), nextDate, status (active/paused). No execution engine, no execution history, no idempotency keys, no journal integration for generated transactions. Storage via `storage.js`/`indexeddb.js` v4.

## 2. Functional Requirements
E1.1 Schedule management: daily/weekly/monthly/quarterly/yearly + custom interval (justified by existing frequency enum extension). Start/end dates, next occurrence, timezone/date semantics, monthly 29/30/31 handling (clamp to last day), leap-year, pause/resume/cancel, edit future occurrences only.
E1.2 State machine: scheduled→processing→completed/failed/skipped/cancelled; prohibited reverse transitions; recovery on crash/close/abort.
E1.3 Idempotency: deterministic key `recurringId:occurrenceDate`; prevent duplicate tx/journal entries across retry/tabs/crash/partial failure. Atomic commit only if IndexedDB transaction spans all stores; otherwise recoverable two-stage protocol.
E1.4 Missed occurrences: default skip-with-review (never silently batch-generate historical tx).
E1.5 Execution history: occurrenceDate, executedAt, transactionId, journalEntryId, result, failureReason, retryCount, skipReason.
E1.6 Reuse transaction creation + journal engine + minor units + validation + cross-tab coordination. Exactly one tx + balanced journal entry per success. Corrections via reversals.

## 3. Execution State Machine
States: scheduled, processing, completed, failed, skipped, cancelled. Valid: scheduled→processing; processing→completed/failed/skipped; scheduled→skipped/cancelled; failed→processing (retry). Prohibited: completed→*, cancelled→*.

## 4. Idempotency and Crash-Recovery Protocol
Key = `${recurringId}:${occurrenceDate}`. Execution record created in `processing` before tx creation. If crash, on reload detect processing records and retry or mark failed. Idempotency index on execution store prevents duplicate. If IndexedDB multi-store transaction available, commit tx+journal+execution atomically; else two-stage with recovery.

## 5. Missed-Occurrence Policy
Default: mark missed as skipped-pending-review; user opts into generating. Never auto-batch.

## 6. Data Model and IndexedDB Design
New store `recurring_executions` (keyPath idempotencyKey) with indexes: recurringId, scheduledDate, status. Backup/restore/migration upgraded to v5 additive.

## 7. Transaction and Journal Integration
Generated transaction via existing transaction service; journal entry via journal-engine; integer minor units; account/category validation; cross-tab lock.

## 8. Cross-Tab Concurrency Strategy
Use cross-tab coordinator + workspace version; processing state acts as lock; stale tabs receive conflict and refresh.

## 9. UI Changes
Minimal: schedule editor, next occurrence display, pause/resume/cancel, execution history panel, missed-occurrence review, retry feedback, scheduled-vs-posted distinction.

## 10. Migration and Backup Implications
v4→v5 additive store; backup includes new store; restore validates; rollback removes store.

## 11. Detailed Test Matrix
Schedule correctness (29/30/31, leap year, weekly/quarterly, end dates); idempotency (repeat, two tabs, crash recovery, abort retry, duplicate key rejection); accounting (one tx/entry, balanced, no double count, reversals); persistence (reload, backup/restore, migration, interrupted recovery); regression (Phase A-D).

## 12. Acceptance Checklist
- [ ] Exactly one transaction per successful occurrence.
- [ ] Exactly one balanced journal entry.
- [ ] No duplicate on retry/tab/crash.
- [ ] Missed occurrences never auto-batched.
- [ ] DERIVED_BALANCES_ENABLED remains false.
- [ ] All tests pass.

## 13. Risks and Unresolved Questions
- Atomicity across stores depends on IndexedDB transaction scope; verify during implementation.
- Timezone semantics require decision (UTC vs local).

## 14. Exact Implementation File List
js/features/recurring.js, js/features/recurring-execution.js (new), js/data/indexeddb.js, js/data/migration.js, js/data/storage.js, js/data/backup.js, js/core/state.js, tests/phase-e1-recurring.mjs (new).

## 15. Recommended Implementation Sequence
1. Add execution store + migration.
2. Implement idempotency key + state machine.
3. Integrate transaction/journal creation.
4. Add cross-tab lock + recovery.
5. UI minimal changes.
6. Tests.

STATUS: SPECIFICATION COMPLETE — IMPLEMENTATION NOT AUTHORIZED


