import puppeteer from 'puppeteer';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');

console.log('[Browser Runtime Test] Starting server and headless browser...');

// Start local server
const serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
  cwd: projectRoot,
  stdio: 'ignore'
});

async function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

(async () => {
  await delay(2000); // Wait for server to bind

  let browser;
  try {
    browser = await puppeteer.launch({ 
      headless: 'new',
      executablePath: 'C:\\Users\\Lenovo\\.cache\\puppeteer\\chrome\\win64-152.0.7977.42\\chrome-win64\\chrome.exe'
    });
    const page = await browser.newPage();
    
    // Capture console output
    page.on('console', msg => {
      const text = msg.text();
      if (text.includes('[Ledgexia Runtime]') || text.includes('Error')) {
        console.log(`[Browser Console] ${text}`);
      }
    });

    console.log('[Browser Runtime Test] Navigating to dashboard...');
    await page.goto('http://127.0.0.1:8085/dashboard.html', { waitUntil: 'networkidle0' });

    // 1. Verify JS loaded and __LEDGEXIA_RUNTIME_VERSION__ exists
    const runtimeVersion = await page.evaluate(() => window.__LEDGEXIA_RUNTIME_VERSION__);
    if (runtimeVersion !== '1.0.0') throw new Error('Runtime version mismatch.');
    console.log('✓ PASS: JS loaded and runtime verified.');

    // 2. Test Theme Toggle
    await page.click('[data-action="toggle-theme"]');
    await delay(100);
    const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (theme !== 'light') throw new Error('Theme did not toggle to light.');
    console.log('✓ PASS: Theme toggle physically works.');

    // 3. Test Add Transaction
    const prevNetWorthText = await page.evaluate(() => document.getElementById('dash-net-worth').textContent);
    console.log(`Current Net Worth: ${prevNetWorthText}`);
    
    // Open modal
    await page.click('.btn-primary[data-action="add-transaction"]');
    await delay(300); // Wait for modal animation
    
    // Fill form
    await page.type('#tx-description', 'Browser Runtime Test Transaction');
    await page.select('#tx-type', 'expense');
    await page.type('#tx-amount', '5000');
    await page.select('#tx-category', 'Groceries');
    
    // Submit
    await page.click('button[type="submit"]');
    await delay(300); // Wait for DOM update
    
    const newNetWorthText = await page.evaluate(() => document.getElementById('dash-net-worth').textContent);
    if (prevNetWorthText === newNetWorthText) throw new Error('Net Worth did not reactively change after transaction added.');
    console.log(`✓ PASS: Add transaction physically works & updates state/DOM. Net Worth changed to ${newNetWorthText}`);

    // 4. Test Notification Bell
    await page.click('[data-action="open-notifications"]');
    await delay(200);
    const notifModal = await page.evaluate(() => {
      const dialog = document.getElementById('notifications-modal');
      return dialog && dialog.hasAttribute('open');
    });
    if (!notifModal) throw new Error('Notifications modal did not physically open.');
    console.log('✓ PASS: Notifications physically open.');
    await page.keyboard.press('Escape');

    // 5. Check Analytics Area Chart
    console.log('[Browser Runtime Test] Navigating to analytics...');
    await page.goto('http://127.0.0.1:8085/analytics.html', { waitUntil: 'networkidle0' });
    
    const initialSvg = await page.evaluate(() => document.querySelector('#analytics-chart-container svg').innerHTML);
    
    // Click Area chart mode
    await page.evaluate(() => {
      const btns = document.querySelectorAll('[data-action="analytics-change-chart"]');
      const areaBtn = Array.from(btns).find(b => b.textContent.includes('Area Chart')); 
      if (areaBtn) areaBtn.click();
    });
    await delay(200);
    const newSvg = await page.evaluate(() => document.querySelector('#analytics-chart-container svg').innerHTML);
    if (initialSvg === newSvg) throw new Error('Analytics Chart SVG did not physically change after mode switch.');
    console.log('✓ PASS: Analytics chart SVG dynamically updates.');

    console.log('==============================================');
    console.log('ALL BROWSER RUNTIME TESTS PASSED!');
    console.log('==============================================');
  } catch (err) {
    console.error('FAIL:', err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    serverProcess.kill();
  }
})();
