import fs from 'fs';
import path from 'path';

const PAGES = [
  'dashboard.html',
  'transactions.html',
  'budgets.html',
  'goals.html',
  'analytics.html',
  'reports.html',
  'settings.html'
];

console.log('[SVG Audit] Checking SVG path data across all HTML files...');

PAGES.forEach(page => {
  const filePath = path.join(process.cwd(), page);
  let content = fs.readFileSync(filePath, 'utf-8');

  // Replace concatenated arc flags like 00012 or 0012 with properly spaced flags
  // e.g. "0 0012 21" -> "0 0 0 12 21" or "0 0 1 8.646"
  content = content.replace(/0 0012 21/g, '0 0 0 12 21');
  content = content.replace(/0 008\.354-5\.646z/g, '0 0 0 8.354 -5.646z');
  content = content.replace(/0 018\.646 3\.646/g, '0 0 1 8.646 3.646');
  content = content.replace(/9 9 0 018\.646/g, '9 9 0 0 1 8.646');
  content = content.replace(/9\.003 9\.003 0 0012/g, '9.003 9.003 0 0 0 12');
  content = content.replace(/9\.003 9\.003 0 008\.354/g, '9.003 9.003 0 0 0 8.354');

  fs.writeFileSync(filePath, content, 'utf-8');
});

console.log('[SVG Audit] SVG paths updated and normalized successfully.');
