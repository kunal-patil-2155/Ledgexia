# Phase E1 Integration Analysis

## 1. Executive Summary
Read-only inspection of transaction workflow, persistence, journal, recurring execution. Atomic multi-store execution is feasible via persistEntityMutation. Integration not yet wired.

## 2. Manual Transaction Call Flow
- js/features/transactions.js: addTransaction constructs tx, validates account/category.
- js/accounting/journal-engine.js: validateAndCreateJournalEntry builds entry+postings, idempotency guard.
- js/data/storage.js: persistEntityMutation(primaryStore='transactions', record, relatedRecords=[journal_entries, journal_postings], deletedRecords) opens one readwrite transaction across storesToLock; writes put/delete; resolves on tx.oncomplete/onerror/onabort.
- js/core/state.js: store update/rollback.

## 3. Persistence Findings
persistEntityMutation signature: persistEntityMutation(primaryStore, record=null, relatedRecords=[], deletedRecords=[]). Stores selected from primary + related + deleted. Writes synchronous within tx. Awaits oncomplete. On failure resolves {success:false}. _enqueueWrite serializes writes. Cross-tab coordinator wraps workspace version.

## 4. Journal Engine Findings
validateAndCreateJournalEntry(params, existingEntries, coaAccounts) validates >=2 postings, balance, duplicate idempotencyKey. Returns entry with postings. Does not persist. Integration point: pass as relatedRecords to persistEntityMutation.

## 5. Recurring Engine Findings
recurring-execution.js manages execution records only. No tx/journal generation. claimExecution checks completed/lease. completeExecution/failExecution update record. Lease fields present.

## 6. Integration Gaps
- No function orchestrates claim -> prepare tx/journal -> persist atomically -> complete execution.
- No occurrence identity on transaction/journal records yet.
- No schedule state update.
- No backup extension.

## 7. Minimal Proposed Architecture
New method executeOccurrence(recurring, occurrenceDate, tabId):
1. claimExecution (atomic record).
2. Build transaction object + validate.
3. validateAndCreateJournalEntry with idempotencyKey=occurrence key.
4. persistEntityMutation('transactions', tx, [{store:'journal_entries',record:je},{store:'journal_postings',record:postings...},{store:'recurring_executions',record:completedExec},{store:'recurring',record:updatedSchedule}], []).
5. On success complete; on failure failExecution.

All writes in one transaction.

## 8. Atomicity/Concurrency
Feasible without major changes. Duplicate rejection via unique index + authoritative check before retry. Lease protects concurrency.

## 9. Required Tests
Successful execution, journal balance, duplicate rejection, two-tab, lease expiry, stale rejection, abort rollback, reload, Phase A-D regression.

## 10. Risks
- persistEntityMutation relatedRecords for journal_postings requires flattened array of postings; verify store name.
- Cross-tab version update must be in same transaction or coordinated.

## 11. Recommended Sequence
1. Wire executeOccurrence.
2. Add occurrence identity fields.
3. Update backup.
4. Tests.

## 12. Files Inspected
js/features/recurring-execution.js, recurring.js, data/storage.js, data/indexeddb.js, data/cross-tab.js, core/state.js, accounting/journal-engine.js, features/transactions.js.

## 13. Git Status
Branch repair/phase-a-persistence-defects, HEAD 1b28846b. Uncommitted changes preserved. No files changed by this task.

INTEGRATION PATH VERIFIED — READY FOR IMPLEMENTATION PLANNING
