# Ledgexia

> **Your Personal Finance Intelligence Hub.**

Ledgexia is a production-quality, privacy-first personal finance intelligence hub built using modern native web standards: **HTML5**, **CSS3**, and **Vanilla JavaScript (ES6+ ES Modules)**.

---

## Overview

Ledgexia is designed as a local-first financial command center. Unlike traditional cloud-dependent expense trackers, Ledgexia operates directly inside the browser using zero external dependencies or server runtimes, keeping your private financial telemetry 100% on your device.

---

## Project Goals

1. **Privacy & Data Sovereignty**: All ledger data stays local in browser storage (localStorage / IndexedDB) with full exportability.
2. **Production-Grade Vanilla Architecture**: Demonstrates clean software design, component modularity, and pub/sub reactive state management without heavyweight JS frameworks.
3. **High-Performance UI Shell**: Sub-millisecond rendering times with custom CSS variable design tokens for seamless Dark & Light themes.
4. **Future-Ready Intelligence Engine**: Designed to support financial health scoring, anomaly detection, projections, and decision sandboxes.

---

## Current Status (Intelligence 2.0 — Production Ready)

| Module / Feature | Status | Description |
| :--- | :---: | :--- |
| **Application Shell & Design System** | ✅ **Complete** | Responsive 10-page layout, topbar, sidebar, light/dark theme toggle, toast alerts, modals |
| **Central Reactive State Store** | ✅ **Complete** | Pub/Sub state management with double-entry balance synchronization (`js/core/state.js`) |
| **Unified Storage Abstraction** | ✅ **Complete** | Key-value caching over localStorage with IndexedDB shadow backing (`js/data/storage.js`) |
| **PWA & Offline Capability** | ✅ **Complete** | Web App Manifest (`manifest.json`) and cache-first Service Worker (`service-worker.js`) |
| **Accounts & Portfolio Management** | ✅ **Complete** | Asset & liability tracking, account CRUD, live balance reconciliation (`accounts.html`) |
| **Transaction Ledger CRUD** | ✅ **Complete** | Transaction recording, categorization, filtering, search, and CSV import/export |
| **Budgets & Rollover Rules** | ✅ **Complete** | Category allocation progress, limit warnings, and rollover telemetry (`budgets.html`) |
| **Savings Goals & Vaults** | ✅ **Complete** | Target wealth vaults and automatic account debit contributions (`goals.html`) |
| **Recurring Commitments & Subscriptions** | ✅ **Complete** | Schedule manager, upcoming 7/30-day bill forecasts, pause/resume (`recurring.html`) |
| **Native SVG Multi-Chart Engine** | ✅ **Complete** | Zero-dependency Area, Line, Bar, and Donut SVG rendering (`js/components/chart.js`) |
| **Intelligence Hub Algorithms** | ✅ **Complete** | Health score (0–100), anomaly detector, financial DNA, What-If scenario sandbox |
| **Security Hardening** | ✅ **Complete** | Path-traversal containment in `server.mjs`, CSV injection & XSS sanitization |

---

## Technology Stack

- **Markup**: HTML5 (Semantic elements, `<dialog>`, WAI-ARIA attributes)
- **Styling**: Vanilla CSS3 (Custom properties token architecture, CSS Grid, Flexbox, backdrop filters)
- **Logic**: Vanilla JavaScript ES6+ (ES Modules, Pub/Sub state management, Intl API)
- **Persistence**: `localStorage` + `IndexedDB` native APIs
- **PWA**: Cache-first Service Worker + Web App Manifest

---

## Architecture Overview

```
ledgexia/
├── index.html                  # Entry point / redirect
├── dashboard.html              # Main Financial Dashboard
├── accounts.html               # Account Portfolio & Asset/Liability Management
├── transactions.html           # Ledger Page & Filter Engine
├── budgets.html                # Category Budget Allocation
├── goals.html                  # Savings & Wealth Vaults
├── recurring.html              # Subscriptions & Recurring Commitments
├── analytics.html              # Visual Telemetry & Cashflow Breakdown
├── reports.html                # Financial Reports & Ledger Export
├── intelligence.html           # Financial DNA, Scenarios, Momentum & Anomaly Center
├── settings.html               # App Preferences & Privacy
├── css/                        # Core, Layout, Components, & Page stylesheets
├── js/
│   ├── core/                   # Bootstrap, State, EventBus, Router, Config
│   ├── data/                   # Storage abstraction, IndexedDB, Importer, Exporter
│   ├── components/             # Native SVG Multi-Chart, Modal, Toast
│   ├── utils/                  # Currency, Dates, Formatting, Calculations
│   ├── features/               # Accounts, Transactions, Budgets, Goals, Recurring, etc.
│   └── intelligence/           # Health score, Anomaly detection, DNA, Scenarios, Forecasts
├── docs/                       # FINAL_AUDIT, IMPLEMENTATION_REPORT, TEST_RESULTS, ARCHITECTURE, DESIGN_SYSTEM
├── manifest.json               # Web App Manifest
└── service-worker.js           # PWA Offline Caching
```

---

## Documentation & Verification

For comprehensive engineering specifications and audit reports, refer to:
- [FINAL_AUDIT.md](FINAL_AUDIT.md) — Production audit report and zero-dead-button certification.
- [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md) — 12-phase technical overhaul details.
- [TEST_RESULTS.md](TEST_RESULTS.md) — Complete logs of all 100 automated test assertions.
- [ARCHITECTURE.md](ARCHITECTURE.md) — Decoupled 4-layer architecture and data flow diagrams.
- [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) — CSS token hierarchy, typography, and component specifications.

---

## Privacy Philosophy

- **Zero Cloud Leakage**: Your bank records, income, and transactions never hit external servers.
- **Client-Side Encryption**: Backups are generated locally as standard JSON/CSV files.
- **No Third-Party Analytics**: No tracking scripts, telemetries, or ad beacons.

---

## How to Run Locally

Because Ledgexia uses native **ES Modules**, HTML files must be served over an HTTP web server (file:// URLs block ES module imports for CORS security).

### Option 1: Python HTTP Server (Built-in)
```bash
# Navigate into the ledgexia directory
cd ledgexia

# Launch local server on port 8000
python -m http.server 8000
```
Open your browser at `http://localhost:8000`.

### Option 2: Node.js http-server / serve
```bash
npx http-server -p 8000
```

---

## Development Roadmap

- [x] **Phase 1: Foundation & Application Shell** (Completed)
- [ ] **Phase 2: Core Financial Ledger & Storage Pipeline**
- [ ] **Phase 3: Financial Intelligence & Decision Engine**
- [ ] **Phase 4: Advanced PWA Offline Sync & Security Locks**

---

## License

Distributed under the [MIT License](LICENSE).
