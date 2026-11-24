# LEDGEXIA INTELLIGENCE 2.0 — DESIGN SYSTEM SPECIFICATION

**Design Token Standard**: Pure CSS Custom Properties (`css/core/variables.css`)  
**Design Philosophy**: Dark-first, high-density, privacy-centric financial dashboard with precision tabular typography.

---

## 1. Color Palette & Elevation Architecture

Ledgexia uses a layered midnight-blue palette that minimizes visual fatigue during deep financial analysis while providing crisp contrast for currency data and telemetry.

### 1.1 Surface Elevation Tokens
| Token | Hex Value | Usage |
| :--- | :--- | :--- |
| `--surface-0` | `#060913` | Deepest canvas background, underlying viewport |
| `--surface-1` | `#0c1322` | Card backgrounds, top navigation bar, sidebar container |
| `--surface-2` | `#131d33` | Elevated card surfaces, table rows, input fields |
| `--surface-3` | `#1a2642` | Hover states, active dropdown items, modal dialogue headers |
| `--surface-modal` | `#0e172a` | Modal dialog body surface |

### 1.2 Accent & Semantic Indicators
| Token | Hex Value | Purpose |
| :--- | :--- | :--- |
| `--accent-emerald` | `#10b981` | Income, positive growth, healthy metric badges, primary buttons |
| `--accent-emerald-hover` | `#059669` | Primary button hover state |
| `--accent-indigo` | `#6366f1` | Brand accents, interactive links, focus rings, line charts |
| `--accent-indigo-hover` | `#4f46e5` | Interactive accent hover |
| `--accent-crimson` | `#ef4444` | Expenses, debt liabilities, danger alerts, negative deltas |
| `--accent-amber` | `#f59e0b` | Warnings, budget rollover limits, pending recurring items |
| `--accent-cyan` | `#06b6d4` | Projections, savings vault highlights, secondary chart series |

### 1.3 Typography & Foreground Colors
| Token | Hex Value | Usage |
| :--- | :--- | :--- |
| `--text-primary` | `#f8fafc` | Main headings, primary monetary amounts, table values |
| `--text-secondary` | `#94a3b8` | Subheadings, navigation links, axis labels |
| `--text-muted` | `#64748b` | Timestamps, metadata, secondary helper text, placeholders |
| `--text-inverted` | `#060913` | Text on solid emerald or white badges |

### 1.4 Borders & Outlines
| Token | Value | Purpose |
| :--- | :--- | :--- |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | Default card borders, table dividers |
| `--border-medium` | `rgba(255, 255, 255, 0.14)` | Hover borders, active input borders |
| `--border-focus` | `#6366f1` | High-visibility accessible focus ring |

---

## 2. Typography & Numerical Precision

Financial applications demand absolute numerical alignment. Ledgexia enforces `font-variant-numeric: tabular-nums` across all metrics.

### 2.1 Font Family Stack
```css
--font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Inter", "Helvetica Neue", Arial, sans-serif;
--font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
```

### 2.2 Numerical Formatting Rules
All financial figures, currency readouts, percentage changes, and timestamps MUST use tabular numerals:
```css
.metric-value,
.stat-amount,
.table-numeric,
.balance-display {
  font-family: var(--font-sans);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
```

### 2.3 Typographic Scale
- **Display 1**: `2.25rem` (`36px`), line-height: `1.15`, weight: `700` — Hero Net Worth
- **Heading 1**: `1.75rem` (`28px`), line-height: `1.2`, weight: `700` — Page Titles
- **Heading 2**: `1.375rem` (`22px`), line-height: `1.25`, weight: `600` — Section Headers
- **Heading 3**: `1.125rem` (`18px`), line-height: `1.3`, weight: `600` — Card Headers
- **Body Regular**: `0.875rem` (`14px`), line-height: `1.5`, weight: `400` — General UI Text
- **Caption / Meta**: `0.75rem` (`12px`), line-height: `1.4`, weight: `500` — Badges, Timestamps

---

## 3. Component Standards & Tokens

### 3.1 Buttons (`css/components/buttons.css`)
- **Primary Button (`.btn-primary`)**:
  - Background: Linear gradient `--accent-emerald` to `#059669`.
  - Text: `#ffffff`, font-weight: `600`.
  - Box-shadow: `0 2px 8px rgba(16, 185, 129, 0.25)`.
- **Secondary Button (`.btn-secondary`)**:
  - Background: `--surface-2`, border: `1px solid var(--border-subtle)`.
  - Text: `--text-primary`.
- **Danger Button (`.btn-danger`)**:
  - Background: `rgba(239, 68, 68, 0.15)`, border: `1px solid var(--accent-crimson)`.
  - Text: `--accent-crimson`.
- **Icon Button (`.btn-icon`)**:
  - Size: 36px × 36px, border-radius: 8px.
  - Centered flexbox SVG icon alignment.

### 3.2 Cards (`css/components/cards.css`)
- Default Border Radius: `--radius-lg: 12px`.
- Box Shadow: `0 4px 16px rgba(0, 0, 0, 0.2)`.
- Hover Elevation: Subtle translate `translateY(-2px)` with increased border luminosity.

### 3.3 Modal Dialogs (`css/components/modals.css`)
- Native HTML5 `<dialog>` implementation.
- Backdrop: `backdrop-filter: blur(8px); background: rgba(6, 9, 19, 0.75);`.
- Keyboard Accessibility: Native `Escape` key close handling, autofocus trap, outside-click dismissal.

### 3.4 Toast Notifications (`css/components/toasts.css`)
- Position: Fixed at bottom-right viewport (`bottom: 24px; right: 24px;`).
- Stacking: Flex column with 8px gap.
- Animations: Slide-in-from-right with 4000ms auto-dismissal.

### 3.5 Native SVG Chart Engine (`css/components/charts.css`)
- Native SVG elements without canvas blur or external script dependencies.
- Curves: Cubic Bézier `<path>` with inline SVG `<defs>` gradients.
- Interactive tooltip: `#chart-global-tooltip` positioning relative to cursor coordinates.

---

## 4. Accessibility & Responsive Breakpoints

### 4.1 Accessibility Standards (WCAG 2.1 AA)
- **Contrast**: All text tokens against surface backgrounds achieve at least `4.5:1` contrast ratio.
- **Focus Rings**:
  ```css
  *:focus-visible {
    outline: 2px solid var(--accent-indigo);
    outline-offset: 2px;
  }
  ```
- **Motion Reduction**:
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }
  ```

### 4.2 Responsive Grid Breakpoints
- **Mobile (`< 640px`)**: Single column stacked cards, drawer navigation sidebar.
- **Tablet (`640px – 1023px`)**: 2-column metric cards, collapsed icon sidebar.
- **Desktop (`1024px – 1439px`)**: Standard 4-column metric cards, expanded sidebar (240px width).
- **Ultrawide (`>= 1440px`)**: Max container width 1400px centered with automatic gutter padding.
