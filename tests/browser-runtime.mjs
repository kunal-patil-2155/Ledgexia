import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8092;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

console.log(`[Real Browser Verification Suite] Launching HTTP server on port ${TEST_PORT} & headless Chrome...`);

// Start local server on dedicated test port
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

async function navigateAndReady(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
}

(async () => {
  await waitForServer();
  console.log(`[Real Browser Verification Suite] HTTP server verified live at ${BASE_URL}`);

  let browser;
  let passed = 0;
  let failed = 0;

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
    
    // Capture console output
    page.on('console', msg => {
      console.log(`    [Browser Console] ${msg.text()}`);
    });
    page.on('pageerror', err => {
      console.error(`    [Browser Page Error] ${err.message}`);
    });

    console.log('\n--- 1. Page Navigation & Header Verification (All 10 Pages) ---');
    const pagesToTest = [
      'dashboard.html',
      'accounts.html',
      'transactions.html',
      'budgets.html',
      'goals.html',
      'recurring.html',
      'analytics.html',
      'reports.html',
      'intelligence.html',
      'settings.html'
    ];

    for (const p of pagesToTest) {
      console.log(`[Testing Navigation] Loading ${p}...`);
      await navigateAndReady(page, `${BASE_URL}/${p}`);
      const version = await page.evaluate(() => window.__LEDGEXIA_RUNTIME_VERSION__);
      const title = await page.title();
      assert(version === '1.0.0', `Loaded ${p} with active runtime v1.0.0 (Title: "${title}")`);
    }

    console.log('\n--- 2. Theme Switching & Persistence ---');
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);
    const initialTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'dark');
    await page.click('#theme-toggle-btn');
    await delay(300);
    const toggledTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert(toggledTheme !== initialTheme, `Theme toggled physically from ${initialTheme} to ${toggledTheme}`);

    console.log('\n--- 3. Real Transaction Workflow in DOM ---');
    await navigateAndReady(page, `${BASE_URL}/transactions.html`);
    const prevCount = await page.evaluate(() => document.querySelectorAll('#transactions-table-body tr').length);
    
    // Open modal
    await page.click('button[data-action="add-transaction"]');
    await delay(400);
    
    // Fill form
    await page.type('#tx-description', 'Real Chrome Runtime Expense');
    await page.select('#tx-type', 'expense');
    await page.type('#tx-amount', '150');
    await page.select('#tx-category', 'Groceries');
    
    // Submit
    await page.click('#add-transaction-form button[type="submit"]');
    await delay(500);
    
    const newCount = await page.evaluate(() => document.querySelectorAll('#transactions-table-body tr').length);
    assert(newCount > prevCount, `Transaction row added to real DOM: was ${prevCount}, now ${newCount}`);

    console.log('\n--- 4. Modal Open, Escape Key & Backdrop Behavior ---');
    await page.click('#notifications-toggle-btn');
    await delay(300);
    const notifOpen = await page.evaluate(() => {
      const dialog = document.getElementById('notifications-modal');
      return dialog && dialog.hasAttribute('open');
    });
    assert(notifOpen === true, 'Notification popover modal opened on click');
    await page.keyboard.press('Escape');
    await delay(200);
    const notifClosed = await page.evaluate(() => {
      const dialog = document.getElementById('notifications-modal');
      return !dialog || !dialog.hasAttribute('open');
    });
    assert(notifClosed === true, 'Notification popover closed on Escape key press');

    console.log('\n--- 5. Native SVG Chart Reactivity & Mode Switch ---');
    await navigateAndReady(page, `${BASE_URL}/analytics.html`);
    await delay(300);

    // Switch period to Year to Date so August 2026 transactions are included
    await page.evaluate(() => {
      const periodBtns = document.querySelectorAll('[data-action="analytics-change-period"]');
      const ytdBtn = Array.from(periodBtns).find(b => b.textContent.includes('Year to Date'));
      if (ytdBtn) ytdBtn.click();
    });
    await delay(300);

    const initialSvg = await page.evaluate(() => document.querySelector('#analytics-chart-container svg')?.innerHTML || '');
    assert(initialSvg.length > 50, 'Analytics rendered native SVG geometry for Year to Date');

    // Switch chart mode to Area Chart
    await page.evaluate(() => {
      const btns = document.querySelectorAll('[data-action="analytics-change-chart"]');
      const targetBtn = Array.from(btns).find(b => b.textContent.includes('Area Chart'));
      if (targetBtn) targetBtn.click();
    });
    await delay(400);
    const updatedSvg = await page.evaluate(() => document.querySelector('#analytics-chart-container svg')?.innerHTML || '');
    assert(initialSvg !== updatedSvg, 'Chart mode switch physically recomputed SVG paths');

    console.log('\n--- 6. Settings & Currency Reconfiguration ---');
    await navigateAndReady(page, `${BASE_URL}/settings.html`);
    await page.select('#settings-currency-select', 'INR');
    await delay(300);
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);
    const inrNetWorth = await page.evaluate(() => document.getElementById('dash-net-worth')?.textContent || '');
    assert(inrNetWorth.includes('₹') || inrNetWorth.includes('INR'), `Dashboard localized to INR symbol (₹): rendered "${inrNetWorth}"`);

    console.log('\n--- 7. Responsive Mobile Viewport Emulation ---');
    await page.setViewport({ width: 375, height: 667, isMobile: true });
    await navigateAndReady(page, `${BASE_URL}/dashboard.html`);
    const bottomNavVisible = await page.evaluate(() => {
      const nav = document.querySelector('.mobile-bottom-nav');
      if (!nav) return false;
      const style = window.getComputedStyle(nav);
      return style.display !== 'none';
    });
    assert(bottomNavVisible === true, 'Mobile bottom navigation is visible on mobile viewport (375px width)');

    console.log('\n--- 8. Real Browser IndexedDB Persistence & Hydration Workflow ---');
    await page.setViewport({ width: 1440, height: 900 });
    await navigateAndReady(page, `${BASE_URL}/transactions.html`);
    const persistenceHealth = await page.evaluate(() => window.__LEDGEXIA_PERSISTENCE_HEALTH__);
    assert(persistenceHealth && persistenceHealth.status === 'HEALTHY', `Persistence health is HEALTHY: status is "${persistenceHealth?.status}"`);

    // Reload page to verify state survives and hydrates authoritatively
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });
    const tableText = await page.evaluate(() => document.getElementById('transactions-table-body')?.textContent || '');
    assert(tableText.includes('Real Chrome Runtime Expense'), 'Persisted transaction successfully survived page reload in real browser');

    console.log(`\n[Real Browser Verification Summary] ${passed} Passed, ${failed} Failed.`);
    if (failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error('Browser Test Error:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
