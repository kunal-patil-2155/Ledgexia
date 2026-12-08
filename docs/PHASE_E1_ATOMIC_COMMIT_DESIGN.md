# Phase E1 Atomic Commit Design

## Executive Summary
Design: include 'meta' store in persistEntityMutation storesToLock and write workspace_version record in same transaction as financial records. Lease verification occurs inside transaction by re-reading recurring_executions record and checking ownerTabId/attemptId/leaseExpiresAt/status. Cross-tab lock wraps entire operation; version bump atomic; broadcast only after commit.

## Existing Findings
persistEntityMutation supports multi-store transaction. Cross-tab version bump currently separate. Lease fields present but not verified at commit.

## Atomic Version-Update Design
Add 'meta' to storesToLock. Within transaction, read current version (tx.objectStore('meta').get('workspace_version')), increment, put updated. All writes commit together. Broadcast after tx.oncomplete.

## Lease Ownership Verification Design
Inside transaction, get recurring_executions record by idempotencyKey. Verify status !== 'completed', ownerTabId===current, attemptId===current, leaseExpiresAt > now. If not, abort. Then write financial records + mark completed.

## Proposed API
executeOccurrence(recurringId, occurrenceDate, ownerTabId, attemptId): prepares tx/journal outside tx; acquires cross-tab lock; opens transaction across 6 stores; verifies lease/idempotency; writes; increments version; commits; broadcasts; hydrates/rolls back.

## Transaction Sequence
1. Prepare tx object + journal entry outside tx.
2. Acquire cross-tab write lock.
3. Open tx over 6 stores.
4. Read execution record; verify lease.
5. Check idempotency (no existing completed).
6. put transaction, journal entry, postings, execution(completed), recurring, meta version.
7. oncomplete: broadcast; hydrate.
8. onabort: rollback in-memory; fail execution.

## Race-Condition Analysis
- Two tabs: cross-tab lock serializes; second sees completed/lease and aborts.
- Lease expiry: verification fails, abort.
- Reassignment: owner mismatch, abort.
- Version increments: serialized by lock + transaction.
- Financial failure: abort all.
- Version failure: abort all.
- Broadcast failure: durable commit remains; later refresh recovers.
- Duplicate request: idempotency check returns existing.
- Browser close before commit: nothing persisted.
- After commit: retry detects completed.

## Test Matrix
Atomic version increment, concurrent increments, lease expiry, reassignment, stale rejection, competing tabs, duplicate key, journal validation failure, version failure, full abort, commit+reload, broadcast failure.

## Compatibility
Preserves Phase A-D, IDB authoritative, journal, minor units, cross-tab, append-only, backup, DERIVED_BALANCES_ENABLED false. Phase E2-6 out of scope.

## Unresolved Questions
- Whether persistEntityMutation supports read operations within the same transaction (it only does puts/deletes; reads would need extension). This is a blocker for in-transaction lease verification via the existing API.

## Git Status
Branch repair/phase-a-persistence-defects, HEAD 1b28846b. No changes.

ATOMIC COMMIT DESIGN INCOMPLETE — FURTHER INVESTIGATION REQUIRED
