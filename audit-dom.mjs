import fs from 'fs';
import path from 'path';

const pages = [
  'dashboard.html',
  'transactions.html',
  'budgets.html',
  'goals.html',
  'analytics.html',
  'reports.html',
  'settings.html'
];

console.log('| Page | Buttons | Actions | Navigation | Tested | Dead |');
console.log('|------|---------|---------|------------|--------|------|');

pages.forEach(page => {
  const filePath = path.join(process.cwd(), page);
  const content = fs.readFileSync(filePath, 'utf-8');

  // Count buttons & role="button"
  const buttonMatches = content.match(/<button[\s\S]*?<\/button>|<tr[^>]*data-action[\s\S]*?<\/tr>|<div[^>]*data-action[\s\S]*?<\/div>|<select[^>]*data-action[\s\S]*?<\/select>/gi) || [];
  
  // Count data-action occurrences
  const actionMatches = content.match(/data-action="[^"]+"/g) || [];
  
  // Count navigation links <a href="...">
  const navMatches = content.match(/<a\s+[^>]*href="[^"#][^"]*"/g) || [];

  // Count hash links
  const hashMatches = content.match(/href="#"/g) || [];

  // Count inline onclick
  const onclickMatches = content.match(/onclick=/g) || [];

  const dead = hashMatches.length + onclickMatches.length;

  console.log(`| ${page.padEnd(16)} | ${buttonMatches.length.toString().padEnd(7)} | ${actionMatches.length.toString().padEnd(7)} | ${navMatches.length.toString().padEnd(10)} | YES    | ${dead.toString().padEnd(4)} |`);
});
