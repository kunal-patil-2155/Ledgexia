/**
 * Ledgexia Phase E1 Step 1 - Durable-State Persistence API Test Suite
 * Verifies persistEntityTransaction() against real Chrome + real IndexedDB (LedgexiaDB v5).
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8094;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(TEST_PORT) },
  stdio: 'ignore'
});

async function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForServer(retries = 20) {
  for (let i = 0; i < retries; i++) {
    try {
      const isUp = await new Promise((resolve) => {
        const req = http.get(`${BASE_URL}/dashboard.html`, (res) => {
          resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
      });
      if (isUp) return true;
    } catch {}
    await delay(250);
  }
  throw new Error(`Server failed to respond on port ${TEST_PORT}`);
}

(async () => {
  await waitForServer();
  console.log(`[Phase E1 Durable Suite] Server running at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;
  let pageErrors = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✓ PASS: ${message}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
    });

    const page = await browser.newPage();
    page.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [PageError] ${err.message}`);
    });

    await page.goto(`${BASE_URL}/dashboard.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    // 1. Multi-store atomic commit & ctx.tx removal check
    const s1 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      let hasRawTx = true;
      const res = await storage.persistEntityTransaction({
        stores: ['accounts', 'transactions'],
        operation: (ctx) => {
          hasRawTx = ('tx' in ctx);
          ctx.put('accounts', { id: 'acc_e1_s1', name: 'E1 Checking', type: 'checking', balance: 500, currency: 'USD' });
          ctx.put('transactions', { id: 'tx_e1_s1', description: 'E1 Tx', amount: 25, type: 'expense', accountId: 'acc_e1_s1', date: '2026-12-08', category: 'General' });
        }
      });
      const acc = await idbEngine.get('accounts', 'acc_e1_s1');
      const tx = await idbEngine.get('transactions', 'tx_e1_s1');
      return { res, hasRawTx, accOk: acc?.balance === 500, txOk: tx?.amount === 25 };
    });
    assert(!s1.hasRawTx, '1a. ctx.tx is not exposed on transaction context');
    assert(s1.res.success && s1.res.committed && s1.accOk && s1.txOk, '1b. Multi-store atomic commit persisted both records to IndexedDB');

    // 2. Read-dependent writes
    const s2 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: (ctx) => {
          ctx.get('accounts', 'acc_e1_s1', (err, acc) => {
            if (err) throw err;
            ctx.put('accounts', { ...acc, balance: acc.balance + 150 });
          });
        }
      });
      const acc = await idbEngine.get('accounts', 'acc_e1_s1');
      return { res, balance: acc?.balance };
    });
    assert(s2.res.committed && s2.balance === 650, `2. Read-dependent write updated balance atomically in IDB (got ${s2.balance})`);

    // 3. Declared-store enforcement
    const s3 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: (ctx) => {
          ctx.put('budgets', { id: 'bgt_e1_undeclared', category: 'Hack', limit: 100 });
        }
      });
      const bgt = await idbEngine.get('budgets', 'bgt_e1_undeclared');
      return { res, bgt };
    });
    assert(s3.res.success === false && s3.res.committed === false && !s3.bgt, '3. Undeclared store access strictly rejected with zero IDB write');

    // 4. Missing meta rejection when versionUpdate: true
    const s4 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      return await storage.persistEntityTransaction({
        stores: ['accounts'],
        versionUpdate: true,
        operation: (ctx) => {
          ctx.put('accounts', { id: 'acc_e1_nometa', name: 'NoMeta', type: 'checking', balance: 10, currency: 'USD' });
        }
      });
    });
    assert(s4.success === false && s4.committed === false && /meta/i.test(s4.error || ''), '4. Missing meta store rejected when versionUpdate: true');

    // 5. Atomic workspace-version increment
    const s5 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const beforeMeta = await idbEngine.get('meta', 'workspace_version');
      const beforeVer = beforeMeta?.version || 0;
      const res = await storage.persistEntityTransaction({
        stores: ['accounts', 'meta'],
        versionUpdate: true,
        operation: (ctx) => {
          ctx.put('accounts', { id: 'acc_e1_s5', name: 'Ver Acc', type: 'checking', balance: 100, currency: 'USD' });
        }
      });
      const afterMeta = await idbEngine.get('meta', 'workspace_version');
      return { beforeVer, res, afterVer: afterMeta?.version };
    });
    assert(s5.res.committed && s5.res.version === s5.beforeVer + 1 && s5.afterVer === s5.beforeVer + 1,
      `5. Atomic workspace_version incremented (${s5.beforeVer} -> ${s5.afterVer})`);

    // 6. Concurrent version increments
    const s6 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const startVer = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;
      const results = await Promise.all([
        storage.persistEntityTransaction({
          stores: ['accounts', 'meta'],
          versionUpdate: true,
          operation: (ctx) => ctx.put('accounts', { id: 'acc_e1_c1', name: 'C1', type: 'checking', balance: 1, currency: 'USD' })
        }),
        storage.persistEntityTransaction({
          stores: ['accounts', 'meta'],
          versionUpdate: true,
          operation: (ctx) => ctx.put('accounts', { id: 'acc_e1_c2', name: 'C2', type: 'checking', balance: 2, currency: 'USD' })
        }),
        storage.persistEntityTransaction({
          stores: ['accounts', 'meta'],
          versionUpdate: true,
          operation: (ctx) => ctx.put('accounts', { id: 'acc_e1_c3', name: 'C3', type: 'checking', balance: 3, currency: 'USD' })
        })
      ]);
      const endVer = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;
      return { startVer, endVer, allCommitted: results.every(r => r.committed) };
    });
    assert(s6.allCommitted && s6.endVer === s6.startVer + 3,
      `6. Concurrent version increments serialized without lost updates (${s6.startVer} -> ${s6.endVer})`);

    // 7. Explicit abort and full rollback
    const s7 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const verBefore = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;
      const res = await storage.persistEntityTransaction({
        stores: ['accounts', 'transactions', 'meta'],
        versionUpdate: true,
        operation: (ctx) => {
          ctx.put('accounts', { id: 'acc_e1_abort', name: 'Aborted', type: 'checking', balance: 999, currency: 'USD' });
          ctx.put('transactions', { id: 'tx_e1_abort', description: 'Aborted', amount: 999, type: 'expense', accountId: 'acc_e1_abort', date: '2026-12-08', category: 'General' });
          ctx.abort('Intentional test abort');
        }
      });
      const acc = await idbEngine.get('accounts', 'acc_e1_abort');
      const tx = await idbEngine.get('transactions', 'tx_e1_abort');
      const verAfter = (await idbEngine.get('meta', 'workspace_version'))?.version || 0;
      return { res, acc, tx, verBefore, verAfter };
    });
    assert(s7.res.success === false && s7.res.committed === false && !s7.acc && !s7.tx && s7.verAfter === s7.verBefore,
      '7. Explicit ctx.abort() rolled back all stores and workspace_version');

    // 8. Duplicate add() rejection
    const s8 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const res = await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: (ctx) => {
          ctx.add('accounts', { id: 'acc_e1_s1', name: 'Duplicate', type: 'checking', balance: 0, currency: 'USD' });
        }
      });
      return res;
    });
    assert(s8.success === false && s8.committed === false, '8. Duplicate add() rejected cleanly and aborted transaction');

    // 9. Post-commit notification failure handling
    const s9 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const hadCoord = 'crossTabCoordinator' in window;
      const origCoord = window.crossTabCoordinator;
      window.crossTabCoordinator = {
        withWriteLock: (_k, fn) => fn(),
        broadcastCommit: () => { throw new Error('Simulated Broadcast Failure'); }
      };
      const res = await storage.persistEntityTransaction({
        stores: ['accounts'],
        notification: true,
        operation: (ctx) => {
          ctx.put('accounts', { id: 'acc_e1_notif', name: 'NotifFail', type: 'checking', balance: 77, currency: 'USD' });
        }
      });
      if (hadCoord) window.crossTabCoordinator = origCoord;
      else delete window.crossTabCoordinator;
      const acc = await idbEngine.get('accounts', 'acc_e1_notif');
      return { res, accOk: acc?.balance === 77 };
    });
    assert(s9.res.committed === true && s9.res.notificationSent === false && Boolean(s9.res.notificationError) && s9.accOk,
      '9. Post-commit notification failure preserved committed IDB state and reported notificationSent=false');

    // 10. persistEntityMutation() compatibility
    const s10 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const res = await storage.persistEntityMutation('accounts', { id: 'acc_e1_compat', name: 'Compat', type: 'checking', balance: 333, currency: 'USD' });
      const acc = await idbEngine.get('accounts', 'acc_e1_compat');
      return { res, accOk: acc?.balance === 333 };
    });
    assert(s10.res.success === true && s10.accOk, '10. Legacy persistEntityMutation() remains 100% compatible');

    // 11. Empty-request transaction lifecycle
    const s11 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      return await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: () => { /* no-op */ }
      });
    });
    assert(s11.success === true && s11.committed === true, '11. Empty-request transaction lifecycle settles cleanly');

    // 12. Delete + error handling lifecycle
    const s12 = await page.evaluate(async () => {
      const { storage } = await import('./js/data/storage.js');
      const { idbEngine } = await import('./js/data/indexeddb.js');
      const delRes = await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: (ctx) => { ctx.delete('accounts', 'acc_e1_compat'); }
      });
      const deletedAcc = await idbEngine.get('accounts', 'acc_e1_compat');
      const throwRes = await storage.persistEntityTransaction({
        stores: ['accounts'],
        operation: () => { throw new Error('Operation threw'); }
      });
      return { delRes, deletedAcc, throwRes };
    });
    assert(s12.delRes.committed && !s12.deletedAcc && s12.throwRes.success === false && s12.throwRes.committed === false,
      '12. Delete committed and synchronous operation throw rolled back cleanly');

    assert(pageErrors === 0, `13. Zero uncaught browser page errors (observed=${pageErrors})`);

    console.log('\n======================================================');
    console.log(`[Phase E1 Durable Suite Summary] Passed: ${passed}, Failed: ${failed}`);
    console.log('======================================================');
  } catch (err) {
    console.error('[Phase E1 Durable Suite] Fatal error:', err);
    failed++;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
