# Phase E1 IndexedDB Callback Design

## Executive Summary
Design a sibling transaction-scoped API that opens one readwrite transaction, exposes request callbacks via context methods, validates synchronously in onsuccess, queues writes while transaction active, increments version in same transaction, resolves on oncomplete. Choose callback-based context (Option B) because IDB reads are async.

## Existing Implementation Findings
persistEntityMutation opens tx, puts synchronously, resolves on oncomplete. No reads. idbEngine provides get/getAll/open. Cross-tab coordinator withWriteLock.

## Exact Proposed API Contract
persistEntityTransaction({ stores, operation, versionUpdate=true, notification=true }):
- validates stores.
- acquires withWriteLock.
- opens tx.
- ctx = { tx, get(store,key,cb), put(store,record), delete(store,key), abort(reason) }.
- operation(ctx) initiates reads via ctx.get; their onsuccess callbacks queue writes and may call ctx.abort.
- version read/write if versionUpdate.
- resolve on tx.oncomplete; fail on onerror/onabort.

## IndexedDB Request Lifecycle
open tx -> get execution -> onsuccess validate -> get version -> onsuccess validate -> queue puts (tx, journal, postings, exec, recurring, meta) -> tx completes -> resolve.

## Transaction Inactivity Prevention
No await/timers/network between tx creation and writes; all dependent writes queued inside request callbacks while tx active.

## Abort and Error Semantics
Missing record/validation failure/lease expired/ownership changed/completed/version invalid -> ctx.abort -> tx.onabort -> resolve failure. put failure -> tx.onerror -> fail. ConstraintError -> abort. Broadcast failure after commit does not rollback durable commit.

## Workspace-Version Strategy
Read meta within tx, increment, put in same tx. Broadcast after commit.

## Lease-Validation Compatibility
operation reads execution record via ctx.get and validates fields before writes.

## Pseudocode
```
function persistEntityTransaction(opts) {
  validate stores;
  return withWriteLock(async () => {
    const db = await open();
    const tx = db.transaction(stores,'readwrite');
    let settled=false;
    return new Promise((resolve) => {
      const ctx = { tx, get:(s,k,cb)=>{const r=tx.objectStore(s).get(k); r.onsuccess=()=>cb(null,r.result); r.onerror=()=>cb(r.error);}, put:(s,rec)=>tx.objectStore(s).put(rec), delete:(s,k)=>tx.objectStore(s).delete(k), abort:(r)=>{try tx.abort();catch{} } };
      tx.oncomplete = () => { if(!settled){settled=true; resolve({success:true});} };
      tx.onerror = tx.onabort = () => { if(!settled){settled=true; resolve({success:false,error:...});} };
      try { opts.operation(ctx); } catch(e){ ctx.abort(e); }
    });
  });
}
```

## Test Matrix
Read+write, multi-read, validation rollback, lease expiry/ownership, version increment, concurrent versions, multi-write one store, duplicate key, explicit abort, request error, commit+broadcast failure, persistEntityMutation compat.

## Compatibility Risks
- Callers must ensure operation doesn't await.
- meta store must be included.

## Source References
js/data/storage.js persistEntityMutation; js/data/indexeddb.js; js/data/cross-tab.js; js/core/state.js.

## Git Status
Branch repair/phase-a-persistence-defects, HEAD 1b28846b. No changes.

INDEXEDDB CALLBACK DESIGN VERIFIED — READY FOR IMPLEMENTATION REVIEW


