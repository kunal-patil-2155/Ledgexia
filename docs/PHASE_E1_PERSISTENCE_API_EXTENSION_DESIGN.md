# Phase E1 Persistence API Extension Design

## Executive Summary
Design a sibling method persistEntityTransaction in StorageEngine that opens one readwrite transaction over declared stores, exposes a restricted transaction context for reads/writes/deletes, increments workspace version in same transaction, resolves only on oncomplete, and broadcasts after commit. Prefer sibling over modifying persistEntityMutation to preserve compatibility.

## Existing API Behavior
persistEntityMutation(primaryStore, record, relatedRecords, deletedRecords): opens db.transaction(storesToLock,'readwrite'); puts/deletes; resolves on oncomplete/onerror/onabort. No reads. _enqueueWrite serializes. CrossTabCoordinator.withWriteLock wraps.

## Proposed API
persistEntityTransaction({ stores, operation, versionUpdate=true, notification=true }):
- validate stores subset of objectStoreNames.
- acquire withWriteLock.
- open db.transaction(stores,'readwrite').
- context: tx, get(store,key), put(store,record), delete(store,key).
- operation(ctx) must be synchronous (no await) and return writes queued.
- include 'meta' in stores if versionUpdate; read current version, increment, put.
- await oncomplete; on abort/error resolve failure.
- release lock; broadcast if success and notification; hydrate state.

## Transaction Lifecycle
validate stores -> acquire lock -> open tx -> reads/writes sync -> version increment -> oncomplete -> release -> broadcast -> hydrate. No async inside tx.

## Workspace-Version Strategy
Read meta workspace_version within tx, increment, put in same transaction. Broadcast after commit. Failed tx no increment.

## Lease-Verification Compatibility
operation can read recurring_executions record via ctx.get and validate lease/idempotency before writes. Abort by throwing.

## Error Handling
Unknown store -> reject before tx. Missing record -> operation throws -> abort. Validation rejection -> abort. ConstraintError -> abort+fail. Request error -> fail. Explicit abort -> fail. oncomplete resolves success.

## Phase A-D Compatibility
Existing persistEntityMutation unchanged. New method additive. No caller affected.

## Test Matrix
Tx-scoped read+write, multi-store, multiple records, atomic version, concurrent increments, validation rejection, duplicate abort, explicit abort, request failure, broadcast after commit, broadcast failure, persistEntityMutation regression.

## Risks
- Ensuring operation is synchronous; document contract.
- meta store must be in stores list.

## Git Status
Branch repair/phase-a-persistence-defects, HEAD 1b28846b. No changes.

PERSISTENCE API DESIGN VERIFIED — READY FOR IMPLEMENTATION REVIEW
