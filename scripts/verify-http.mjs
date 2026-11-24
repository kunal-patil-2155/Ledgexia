import http from 'http';

const ENDPOINTS = [
  '/dashboard.html',
  '/accounts.html',
  '/transactions.html',
  '/budgets.html',
  '/goals.html',
  '/recurring.html',
  '/analytics.html',
  '/reports.html',
  '/intelligence.html',
  '/settings.html',
  '/manifest.json',
  '/service-worker.js',
  '/js/core/app.js',
  '/js/core/config.js',
  '/js/core/state.js',
  '/js/core/router.js',
  '/js/core/events.js',
  '/js/core/action-dispatcher.js',
  '/js/features/accounts.js',
  '/js/features/recurring.js',
  '/js/features/intelligence.js',
  '/js/components/modal.js',
  '/js/components/search.js',
  '/js/components/notifications.js',
  '/js/components/chart.js',
  '/css/core/variables.css'
];

const BASE_URL = 'http://127.0.0.1:8085';

async function checkEndpoint(path) {
  return new Promise((resolve, reject) => {
    http.get(`${BASE_URL}${path}`, (res) => {
      if (res.statusCode === 200) {
        resolve({ path, status: 200, contentType: res.headers['content-type'] });
      } else {
        reject(new Error(`Failed ${path}: Status ${res.statusCode}`));
      }
    }).on('error', (err) => reject(err));
  });
}

async function runHttpVerification() {
  console.log(`[HTTP Check] Verifying endpoints on ${BASE_URL}...`);
  let passedCount = 0;

  for (const path of ENDPOINTS) {
    try {
      const res = await checkEndpoint(path);
      console.log(`[HTTP 200] ${res.path.padEnd(35)} -> ${res.contentType}`);
      passedCount++;
    } catch (err) {
      console.error(`[HTTP FAIL] ${err.message}`);
    }
  }

  console.log(`\n[HTTP Summary] ${passedCount} / ${ENDPOINTS.length} endpoints returned HTTP 200 PASS.`);
  if (passedCount === ENDPOINTS.length) {
    console.log('[HTTP Certification] STATUS: ALL ENDPOINTS CERTIFIED HTTP 200');
  } else {
    process.exit(1);
  }
}

runHttpVerification();
