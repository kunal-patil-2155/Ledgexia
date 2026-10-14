/**
 * Ledgexia Reactive Vanilla JS SVG Chart Component
 */

import { store } from '../core/state.js';
import { CurrencyUtil } from '../utils/currency.js';
import { FormatUtil } from '../utils/formatting.js';

export class ChartComponent {
  static init() {
    this.activePeriod = '30d';
    this.activeMode = 'bar';

    this.render('dashboard-chart-container');
    this.render('analytics-chart-container');

    // Subscribe to state store changes
    store.subscribe(() => {
      this.render('dashboard-chart-container');
      this.render('analytics-chart-container');
    });
  }

  static setPeriod(period) {
    this.activePeriod = period;
    this.render('dashboard-chart-container');
    this.render('analytics-chart-container');
  }

  static setMode(mode) {
    this.activeMode = mode;
    this.render('dashboard-chart-container');
    this.render('analytics-chart-container');
  }

  static render(containerId) {
    const container = containerId ? document.getElementById(containerId) : document.querySelector('.chart-container');
    if (!container) return;

    const dataPoints = this.getDataForPeriod(this.activePeriod);
    const width = 600;
    const height = 240;
    const padding = 40;
    const currency = store.getState().settings.currency || 'USD';
    let maxVal = Math.max(...dataPoints.map(d => Math.max(d.income, d.expense)), 1000);

    let svgHtml = `<svg class="svg-chart-svg" viewBox="0 0 ${width} ${height}" aria-label="Interactive Financial Chart" style="width:100%;height:100%;">`;
    
    // Draw grid lines
    for (let i = 0; i <= 4; i++) {
      const y = padding + (i * (height - 2 * padding)) / 4;
      svgHtml += `<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="var(--border-subtle)" stroke-width="1" stroke-dasharray="2 2"/>`;
    }

    if (this.activeMode === 'area') {
      const incomePolygon = dataPoints.map((d, i) => {
        const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
        const y = height - padding - (d.income / maxVal) * (height - 2 * padding);
        return `${x},${y}`;
      });
      incomePolygon.push(`${width - padding},${height - padding}`);
      incomePolygon.unshift(`${padding},${height - padding}`);

      const expensePolygon = dataPoints.map((d, i) => {
        const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
        const y = height - padding - (d.expense / maxVal) * (height - 2 * padding);
        return `${x},${y}`;
      });
      expensePolygon.push(`${width - padding},${height - padding}`);
      expensePolygon.unshift(`${padding},${height - padding}`);

      svgHtml += `<polygon points="${incomePolygon.join(' ')}" fill="var(--color-success)" opacity="0.2"/>`;
      svgHtml += `<polygon points="${expensePolygon.join(' ')}" fill="var(--color-warning)" opacity="0.2"/>`;

      // Outline
      const incomePoints = dataPoints.map((d, i) => `${padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1)},${height - padding - (d.income / maxVal) * (height - 2 * padding)}`).join(' ');
      const expensePoints = dataPoints.map((d, i) => `${padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1)},${height - padding - (d.expense / maxVal) * (height - 2 * padding)}`).join(' ');
      svgHtml += `<polyline points="${incomePoints}" fill="none" stroke="var(--color-success)" stroke-width="2" stroke-linecap="round"/>`;
      svgHtml += `<polyline points="${expensePoints}" fill="none" stroke="var(--color-warning)" stroke-width="2" stroke-linecap="round"/>`;
    } else if (this.activeMode === 'line') {
      const incomePoints = dataPoints.map((d, i) => {
        const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
        const y = height - padding - (d.income / maxVal) * (height - 2 * padding);
        return `${x},${y}`;
      }).join(' ');

      const expensePoints = dataPoints.map((d, i) => {
        const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
        const y = height - padding - (d.expense / maxVal) * (height - 2 * padding);
        return `${x},${y}`;
      }).join(' ');

      svgHtml += `<polyline points="${incomePoints}" fill="none" stroke="var(--color-success)" stroke-width="3" stroke-linecap="round"/>`;
      svgHtml += `<polyline points="${expensePoints}" fill="none" stroke="var(--color-warning)" stroke-width="2.5" stroke-dasharray="4 2" stroke-linecap="round"/>`;

      dataPoints.forEach((d, i) => {
        const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
        const yIncome = height - padding - (d.income / maxVal) * (height - 2 * padding);
        svgHtml += `
          <circle cx="${x}" cy="${yIncome}" r="5" fill="var(--color-success)">
            <title>${FormatUtil.escapeHTML(d.label)}: Income ${CurrencyUtil.format(d.income, currency)}</title>
          </circle>
        `;
      });
    } else {
      // Draw Bar Chart
      const barGroupWidth = (width - 2 * padding) / dataPoints.length;
      const barWidth = Math.min(16, barGroupWidth / 3);

      dataPoints.forEach((d, i) => {
        const xBase = padding + i * barGroupWidth + (barGroupWidth / 2) - barWidth;
        const hIncome = (d.income / maxVal) * (height - 2 * padding);
        const hExpense = (d.expense / maxVal) * (height - 2 * padding);

        svgHtml += `
          <rect class="svg-bar" x="${xBase}" y="${height - padding - hIncome}" width="${barWidth}" height="${hIncome}" rx="2" fill="var(--color-success)">
            <title>${FormatUtil.escapeHTML(d.label)}: Income ${CurrencyUtil.format(d.income, currency)}</title>
          </rect>
          <rect class="svg-bar" x="${xBase + barWidth + 2}" y="${height - padding - hExpense}" width="${barWidth}" height="${hExpense}" rx="2" fill="var(--color-warning)">
            <title>${FormatUtil.escapeHTML(d.label)}: Expense ${CurrencyUtil.format(d.expense, currency)}</title>
          </rect>
        `;
      });
    }

    // X Axis Labels
    dataPoints.forEach((d, i) => {
      const x = padding + (i * (width - 2 * padding)) / Math.max(dataPoints.length - 1, 1);
      svgHtml += `<text x="${x}" y="${height - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="12" font-family="sans-serif">${d.label}</text>`;
    });

    svgHtml += `</svg>`;
    container.innerHTML = svgHtml;
  }

  static getDataForPeriod(period) {
    const transactions = store.getState().transactions || [];
    const now = new Date();
    let dataMap = new Map();

    transactions.forEach(tx => {
      const date = new Date(tx.date);
      let groupKey = '';
      let label = '';

      if (period === '30d') {
        if ((now - date) / (1000 * 60 * 60 * 24) <= 30) {
          const week = Math.ceil(date.getDate() / 7);
          groupKey = `W${week}-${date.getMonth()}`;
          label = `W${week}`;
        }
      } else if (period === 'qtd') {
        if ((now - date) / (1000 * 60 * 60 * 24) <= 90) {
          groupKey = `${date.toLocaleString('default', { month: 'short' })}`;
          label = groupKey;
        }
      } else if (period === 'ytd') {
        if (date.getFullYear() === now.getFullYear()) {
          const quarter = Math.ceil((date.getMonth() + 1) / 3);
          groupKey = `Q${quarter}`;
          label = groupKey;
        }
      } else if (period === '7d') {
         if ((now - date) / (1000 * 60 * 60 * 24) <= 7) {
           groupKey = date.toISOString().split('T')[0];
           label = date.toLocaleString('default', { weekday: 'short' });
         }
      }

      if (groupKey) {
        if (!dataMap.has(groupKey)) dataMap.set(groupKey, { label, income: 0, expense: 0, dateOrder: date });
        const val = dataMap.get(groupKey);
        if (tx.type === 'income') val.income += tx.amount;
        if (tx.type === 'expense') val.expense += tx.amount;
      }
    });

    const results = Array.from(dataMap.values()).sort((a, b) => a.dateOrder - b.dateOrder);
    
    // Empty state safeguard
    if (results.length === 0) {
      return [
        { label: 'Start', income: 0, expense: 0 },
        { label: 'End', income: 0, expense: 0 }
      ];
    }
    return results;
  }
}
