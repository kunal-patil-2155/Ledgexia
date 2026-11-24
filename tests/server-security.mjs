import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fork } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const TEST_PORT = 8099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

console.log('[Server Security Test] Initializing test suite on port', TEST_PORT);

// Setup harmless temporary fixtures outside project root
const parentDir = path.resolve(projectRoot, '..');
const outsideFixturePath = path.join(parentDir, 'temp-outside-fixture.txt');
const siblingDirPath = path.join(parentDir, 'ledgexia_sibling_fixture');
const siblingFixturePath = path.join(siblingDirPath, 'sibling-secret.txt');

const CANARY_SECRET = 'LEDGEXIA_TEST_CANARY_OUTSIDE_SECRET_98765';
fs.writeFileSync(outsideFixturePath, CANARY_SECRET, 'utf-8');
if (!fs.existsSync(siblingDirPath)) fs.mkdirSync(siblingDirPath, { recursive: true });
fs.writeFileSync(siblingFixturePath, 'SIBLING_CANARY_SECRET_54321', 'utf-8');

function cleanupFixtures() {
  try { if (fs.existsSync(outsideFixturePath)) fs.unlinkSync(outsideFixturePath); } catch {}
  try { if (fs.existsSync(siblingFixturePath)) fs.unlinkSync(siblingFixturePath); } catch {}
  try { if (fs.existsSync(siblingDirPath)) fs.rmdirSync(siblingDirPath); } catch {}
}

function makeRequest(method, reqPath) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: reqPath,
      method: method
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data
        });
      });
    });

    req.on('error', err => reject(err));
    req.end();
  });
}

async function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    failed++;
  }
}

(async () => {
  let serverProcess;
  try {
    serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
      cwd: projectRoot,
      env: { ...process.env, PORT: String(TEST_PORT) },
      stdio: 'ignore'
    });

    await delay(1000); // Give server time to bind

    console.log('\n=== 1. Legitimate Asset Tests ===');
    
    // 1. Root URL
    const rootRes = await makeRequest('GET', '/');
    assert(rootRes.statusCode === 200 && rootRes.body.includes('Dashboard'), 'GET / returns 200 OK and serves dashboard.html');
    assert(rootRes.headers['content-type'].includes('text/html'), 'GET / has text/html content-type');

    // 2. Direct dashboard page
    const dashRes = await makeRequest('GET', '/dashboard.html');
    assert(dashRes.statusCode === 200 && dashRes.body.includes('Ledgexia'), 'GET /dashboard.html returns 200 OK');

    // 3. CSS Asset
    const cssRes = await makeRequest('GET', '/css/core/variables.css');
    assert(cssRes.statusCode === 200 && cssRes.headers['content-type'].includes('text/css'), 'GET /css/core/variables.css returns 200 and text/css');

    // 4. JS Module
    const jsRes = await makeRequest('GET', '/js/core/app.js');
    assert(jsRes.statusCode === 200 && jsRes.headers['content-type'].includes('text/javascript'), 'GET /js/core/app.js returns 200 and text/javascript');

    // 5. Manifest JSON
    const manifestRes = await makeRequest('GET', '/manifest.json');
    assert(manifestRes.statusCode === 200 && manifestRes.headers['content-type'].includes('application/json'), 'GET /manifest.json returns 200 and application/json');

    // 6. HEAD request
    const headRes = await makeRequest('HEAD', '/dashboard.html');
    assert(headRes.statusCode === 200 && headRes.body === '', 'HEAD /dashboard.html returns 200 with empty body');

    console.log('\n=== 2. Missing & Method Tests ===');

    // 7. Nonexistent file
    const missingRes = await makeRequest('GET', '/nonexistent-asset-12345.html');
    assert(missingRes.statusCode === 404 && missingRes.body.includes('404 Not Found'), 'GET /nonexistent returns 404 Not Found');

    // 8. Directory request (should return 404, not 500 EISDIR)
    const dirRes = await makeRequest('GET', '/css/');
    assert(dirRes.statusCode === 404, 'GET /css/ (directory) returns 404 Not Found without crashing');

    // 9. Method not allowed
    const postRes = await makeRequest('POST', '/dashboard.html');
    assert(postRes.statusCode === 405 && postRes.headers['allow'] === 'GET, HEAD', 'POST / returns 405 Method Not Allowed with Allow header');

    console.log('\n=== 3. Security & Path Traversal Tests ===');

    // 10. Basic traversal attempt
    const travRes1 = await makeRequest('GET', '/../temp-outside-fixture.txt');
    assert(travRes1.statusCode === 403 && !travRes1.body.includes(CANARY_SECRET), 'GET /../temp-outside-fixture.txt returns 403 Forbidden and blocks secret leak');

    // 11. Deep traversal attempt
    const deepTravRes = await makeRequest('GET', '/../../../../../../Windows/win.ini');
    assert(deepTravRes.statusCode === 403, 'GET deep traversal returns 403 Forbidden');

    // 12. URL-encoded dot-dot traversal (%2e%2e)
    const encTravRes1 = await makeRequest('GET', '/%2e%2e/temp-outside-fixture.txt');
    assert(encTravRes1.statusCode === 403 && !encTravRes1.body.includes(CANARY_SECRET), 'GET /%2e%2e/ (encoded dot-dot) returns 403 Forbidden');

    // 13. Fully encoded traversal (%2e%2e%2f)
    const encTravRes2 = await makeRequest('GET', '/%2e%2e%2ftemp-outside-fixture.txt');
    assert(encTravRes2.statusCode === 403 && !encTravRes2.body.includes(CANARY_SECRET), 'GET /%2e%2e%2f returns 403 Forbidden');

    // 14. Alternate backslash traversal (/..\)
    const bslashTravRes1 = await makeRequest('GET', '/..\\temp-outside-fixture.txt');
    assert(bslashTravRes1.statusCode === 403 && !bslashTravRes1.body.includes(CANARY_SECRET), 'GET /..\\ (backslash traversal) returns 403 Forbidden');

    // 15. Encoded backslash traversal (/..%5c)
    const bslashTravRes2 = await makeRequest('GET', '/..%5ctemp-outside-fixture.txt');
    assert(bslashTravRes2.statusCode === 403 && !bslashTravRes2.body.includes(CANARY_SECRET), 'GET /..%5c returns 403 Forbidden');

    // 16. Traversal to similarly named sibling directory
    const siblingRes = await makeRequest('GET', '/../ledgexia_sibling_fixture/sibling-secret.txt');
    assert(siblingRes.statusCode === 403 && !siblingRes.body.includes('SIBLING_CANARY_SECRET'), 'GET sibling directory traversal returns 403 Forbidden');

    // 17. Malformed percent encoding
    const malformedRes1 = await makeRequest('GET', '/%ff/test');
    assert(malformedRes1.statusCode === 400 && malformedRes1.body.includes('400 Bad Request'), 'GET /%ff (malformed URI) returns 400 Bad Request');

    const malformedRes2 = await makeRequest('GET', '/%c0%af/test');
    assert(malformedRes2.statusCode === 400 && malformedRes2.body.includes('400 Bad Request'), 'GET /%c0%af (invalid UTF-8 sequence) returns 400 Bad Request');

    // 18. Null byte injection
    const nullByteRes = await makeRequest('GET', '/dashboard.html%00.png');
    assert(nullByteRes.statusCode === 400 && nullByteRes.body.includes('400 Bad Request'), 'GET null byte injection returns 400 Bad Request');

    console.log(`\n[Summary] Total Passed: ${passed}, Failed: ${failed}`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('Fatal test runner error:', err);
    process.exitCode = 1;
  } finally {
    cleanupFixtures();
    if (serverProcess) {
      serverProcess.kill();
    }
  }
})();
