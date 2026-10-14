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

## Current Status (Foundation Phase)

| Module / Feature | Status | Description |
| :--- | :---: | :--- |
| **Application Shell & Design System** | ✅ **Complete** | Responsive multi-page layout, topbar, sidebar, light/dark theme toggle, toast alerts, modals |
| **Central Reactive State Store** | ✅ **Complete** | Pub/Sub state management (`js/core/state.js`) |
| **Unified Storage Abstraction** | ✅ **Complete** | Key-value caching over localStorage with IndexedDB backing (`js/data/storage.js`) |
| **PWA & Offline Capability** | ✅ **Complete** | Web App Manifest (`manifest.json`) and cache-first Service Worker (`service-worker.js`) |
| **Transaction Ledger CRUD** | ⏳ *Phase 2* | Transaction recording, categorization, and CSV/OFX import |
| **Budgets & Rollover Rules** | ⏳ *Phase 2* | Category allocation engines and velocity alerts |
| **Intelligence Hub Algorithms** | ⏳ *Phase 3* | Financial DNA profiling, cashflow projections, anomaly detection |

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
├── transactions.html           # Ledger Page
├── budgets.html                # Category Budget Allocation
├── goals.html                  # Savings & Wealth Vaults
├── analytics.html              # Telemetry & Trends
├── reports.html                # Financial Reports
├── settings.html               # App Preferences & Privacy
├── css/                        # Core, Layout, Components, & Page stylesheets
├── js/
│   ├── core/                   # Bootstrap, State, EventBus, Router, Config
│   ├── data/                   # Storage abstraction, IndexedDB, Importer, Exporter
│   ├── components/             # Modal, Toast, Dropdown, DataTable, Charts
│   ├── utils/                  # Currency, Dates, Formatting, Calculations
│   ├── settings/               # Theme, Preferences, Notifications
│   ├── features/               # Transactions, Budgets, Goals feature stubs
│   └── intelligence/           # Health score, Anomaly detection, DNA stubs
├── docs/                       # Architecture, Features, & Development guides
├── manifest.json               # Web App Manifest
└── service-worker.js           # PWA Offline Caching
```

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
