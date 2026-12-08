/**
 * Ledgexia Phase C — Cross-Tab Concurrency & Data Consistency Coordinator
 * - BroadcastChannel change notifications (graceful fallback when unavailable)
 * - Web Locks API write coordination with IndexedDB-backed lease fallback
 * - Monotonic workspace_version in IndexedDB meta store for stale-state detection
 */

import { idbEngine } from './indexeddb.js';

const CHANNEL_NAME = 'ledgexia_sync_v1';
const LOCK_NAME = 'ledgexia_write_lock';
const VERSION_META_KEY = 'workspace_version';
const FALLBACK_LOCK_META_KEY = 'cross_tab_write_lock';
const DEFAULT_LOCK_TIMEOUT_MS = 10000;
const DEFAULT_LEASE_TTL_MS = 10000;

export class CrossTabCoordinator {
  constructor() {
    this.tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.channel = null;
    this.knownVersion = 0;
    this.onRemoteChange = null;
    this.lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS;
    this.leaseTtlMs = DEFAULT_LEASE_TTL_MS;
    this._initialized = false;
  }

  /**
   * Initialize BroadcastChannel listener (gracefully degrades if unavailable).
   */
  init({ onRemoteChange = null, initialVersion = 0 } = {}) {
    this.onRemoteChange = typeof onRemoteChange === 'function' ? onRemoteChange : this.onRemoteChange;
    if (Number.isFinite(initialVersion) && initialVersion > this.knownVersion) {
      this.knownVersion = initialVersion;
    }

    if (this._initialized) return;
    this._initialized = true;

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event) => {
          const msg = event && event.data;
          if (!msg || msg.type !== 'STATE_COMMITTED') return;
          if (msg.tabId === this.tabId) return;
          if (typeof msg.version === 'number' && msg.version <= this.knownVersion) return;

          if (this.onRemoteChange) {
            Promise.resolve(this.onRemoteChange(msg)).catch((err) => {
              console.warn('[CrossTabCoordinator] Remote refresh handler error:', err?.message || err);
            });
          }
        };
      }
    } catch (err) {
      console.warn('[CrossTabCoordinator] BroadcastChannel unavailable, continuing without live push:', err?.message || err);
      this.channel = null;
    }
  }

  close() {
    try {
      if (this.channel) {
        this.channel.close();
      }
    } catch {}
    this.channel = null;
    this._initialized = false;
  }

  setKnownVersion(version) {
    if (Number.isFinite(version) && version >= 0) {
      this.knownVersion = version;
    }
  }

  async readAuthoritativeVersion() {
    if (!idbEngine.isAvailable()) return this.knownVersion;
    try {
      const rec = await idbEngine.get('meta', VERSION_META_KEY);
      return rec && typeof rec.version === 'number' ? rec.version : 0;
    } catch {
      return this.knownVersion;
    }
  }

  async bumpAuthoritativeVersion(domain = 'workspace') {
    const nextVersion = this.knownVersion + 1;
    if (idbEngine.isAvailable()) {
      await idbEngine.put('meta', {
        key: VERSION_META_KEY,
        version: nextVersion,
        lastTabId: this.tabId,
        lastDomain: domain,
        updatedAt: new Date().toISOString()
      });
    }
    this.knownVersion = nextVersion;
    return nextVersion;
  }

  broadcastCommit(domain = 'workspace', version = this.knownVersion, opType = 'mutation') {
    if (!this.channel) return false;
    try {
      this.channel.postMessage({
        type: 'STATE_COMMITTED',
        tabId: this.tabId,
        domain,
        version,
        opType,
        timestamp: Date.now()
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Acquire cross-tab write lock using Web Locks API, or IndexedDB lease fallback.
   */
  async withWriteLock(domain, taskFn) {
    const useWebLocks = typeof navigator !== 'undefined' &&
      navigator.locks &&
      typeof navigator.locks.request === 'function';

    if (useWebLocks) {
      return this._withWebLock(taskFn);
    }
    return this._withIdbLeaseLock(taskFn);
  }

  async _withWebLock(taskFn) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { controller.abort(); } catch {}
    }, this.lockTimeoutMs);

    try {
      return await navigator.locks.request(
        LOCK_NAME,
        { mode: 'exclusive', signal: controller.signal },
        async () => {
          clearTimeout(timer);
          return await taskFn();
        }
      );
    } catch (err) {
      clearTimeout(timer);
      if (timedOut || err?.name === 'AbortError') {
        throw new Error(`Cross-tab write lock timeout after ${this.lockTimeoutMs}ms`);
      }
      throw err;
    }
  }

  async _withIdbLeaseLock(taskFn) {
    const deadline = Date.now() + this.lockTimeoutMs;
    let acquired = false;

    while (!acquired) {
      if (!idbEngine.isAvailable()) {
        // Fallback when IDB itself is unavailable (e.g. non-browser unit tests)
        return await taskFn();
      }

      const now = Date.now();
      const db = await idbEngine.open();
      acquired = await new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(['meta'], 'readwrite');
          const store = tx.objectStore('meta');
          const getReq = store.get(FALLBACK_LOCK_META_KEY);
          let won = false;

          getReq.onsuccess = () => {
            const cur = getReq.result;
            if (!cur || cur.ownerTabId === this.tabId || (cur.expiresAt || 0) <= now) {
              won = true;
              store.put({
                key: FALLBACK_LOCK_META_KEY,
                ownerTabId: this.tabId,
                acquiredAt: now,
                expiresAt: now + this.leaseTtlMs
              });
            }
          };
          tx.oncomplete = () => resolve(won);
          tx.onerror = () => reject(tx.error || new Error('IDB lock transaction failed'));
          tx.onabort = () => reject(tx.error || new Error('IDB lock transaction aborted'));
        } catch (err) {
          reject(err);
        }
      });

      if (!acquired) {
        if (Date.now() >= deadline) {
          throw new Error(`Cross-tab IDB lease lock timeout after ${this.lockTimeoutMs}ms`);
        }
        await new Promise(r => setTimeout(r, 25));
      }
    }

    try {
      return await taskFn();
    } finally {
      try {
        if (idbEngine.isAvailable()) {
          const db = await idbEngine.open();
          await new Promise((resolve) => {
            const tx = db.transaction(['meta'], 'readwrite');
            const store = tx.objectStore('meta');
            const getReq = store.get(FALLBACK_LOCK_META_KEY);
            getReq.onsuccess = () => {
              if (getReq.result && getReq.result.ownerTabId === this.tabId) {
                store.delete(FALLBACK_LOCK_META_KEY);
              }
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          });
        }
      } catch {}
    }
  }
}

export const crossTab = new CrossTabCoordinator();
