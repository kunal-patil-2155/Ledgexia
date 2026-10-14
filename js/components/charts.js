/**
 * Ledgexia Native SVG Chart Renderer Component
 */

export class ChartComponent {
  /**
   * Render SVG Bar Chart into container
   * @param {HTMLElement} container 
   * @param {Array} data [{ label: string, value: number }]
   */
  static renderBarChart(container, data = []) {
    if (!container) return;
    if (!data.length) {
      container.innerHTML = `<div class="text-muted text-center py-8">No chart data available</div>`;
      return;
    }

    const maxValue = Math.max(...data.map(d => d.value), 1);
    const height = 200;
    const barWidth = 36;
    const gap = 20;

    const svgBars = data.map((item, idx) => {
      const barHeight = (item.value / maxValue) * (height - 40);
      const x = idx * (barWidth + gap) + 20;
      const y = height - barHeight - 20;

      return `
        <rect class="svg-bar" x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" />
        <text x="${x + barWidth / 2}" y="${height - 4}" text-anchor="middle" fill="var(--text-muted)" font-size="11">${item.label}</text>
      `;
    }).join('');

    container.innerHTML = `
      <div class="chart-container">
        <svg class="svg-chart-svg" viewBox="0 0 ${data.length * (barWidth + gap) + 40} ${height}">
          <line x1="0" y1="${height - 20}" x2="100%" y2="${height - 20}" stroke="var(--border-subtle)" />
          ${svgBars}
        </svg>
      </div>
    `;
  }
}
