# Ledgexia

> **Local-First Personal Finance & Double-Entry Accounting Intelligence Hub (V1.0)**

Ledgexia is a privacy-first, local-first personal finance application built with **HTML5**, **CSS3**, and **Vanilla JavaScript (ES Modules)**, backed by **IndexedDB (v8)** as the sole authoritative financial database.

---

## 1. Project Overview

Ledgexia runs entirely in the browser with zero mandatory cloud services, zero user registration, and zero paid APIs. All financial ledgers, double-entry journals, budgets, goals, recurring schedules, liabilities, EMIs, investments, and net-worth snapshots are stored locally on the user's device.

---

## 2. Key Features

- **Accounts & Double-Entry Accounting (Phase B):** Asset and liability accounts, Chart of Accounts, balanced journal entries & postings in integer minor units, immutable reversals, and Stage 2 reconciliation (`DERIVED_BALANCES_ENABLED === false`).
- **Cross-Tab Concurrency (Phase C):** Web Locks API with IndexedDB fallback leases, `BroadcastChannel` synchronization, and atomic `workspace_version` updates.
- **Financial Planning & Automation (Phase D):** Period-aware budgets (weekly/monthly/quarterly/custom, rollover policies, pace), savings goals with milestones, automation rules engine, and Transaction Review Inbox.
- **Recurring Finance (Phase E1):** Deterministic `recurringId:occurrenceDate` execution, lease ownership, crash recovery, and atomic journal posting.
- **Debt & Liability Management (Phase E2):** Credit cards, personal loans, borrowed money, and custom liabilities with split Principal + Interest + Fees repayments and credit-card purchase accounting.
- **EMI Management (Phase E3):** Reducing-balance and zero-interest amortization schedules, partial payments, early principal payments, and schedule lifecycle controls.
- **Repayment Strategies (Phase E4):** Pure, deterministic Debt Avalanche, Debt Snowball, and Custom Priority simulations without mutating actual balances.
- **Investment Tracking (Phase E5):** Manual portfolio tracking (stocks, mutual funds, ETFs, fixed deposits, bonds, gold), partial/full sales with proportional cost basis, and manual valuation history.
- **Net Worth Management (Phase E6):** Consolidated `Assets - Liabilities` across cash/bank accounts, active E5 investments, E6 other assets, and E2 liabilities (without double-counting E3 EMIs), plus immutable historical snapshots.

---

## 3. Technology Stack

- **Frontend:** HTML5, CSS3 (Dark & Light themes), Vanilla JavaScript ES Modules, Native SVG Charts
- **Persistence:** IndexedDB (`LedgexiaDB` v8, 25 object stores), `localStorage` (theme, preferences, and bootstrap metadata only)
- **Concurrency & Offline:** Web Locks API, `BroadcastChannel`, Service Worker (`service-worker.js`), Web App Manifest (`manifest.json`)
- **Dev Server & Testing:** Node.js static server (`server.mjs`), Puppeteer + headless Chrome

---

## 4. Architecture Overview

- `js/core/`: `app.js` (bootstrap & action dispatcher), `config.js` (IDB v8 config & `ACCOUNTING.DERIVED_BALANCES_ENABLED: false`), `state.js` (reactive store).
- `js/data/`: `indexeddb.js`, `storage.js` (`persistEntityTransaction()` & `exportAuthoritativeData()`), `cross-tab.js`, `backup.js`, `importer.js`.
- `js/accounting/`: `chart-of-accounts.js`, `journal-engine.js`, `reconciliation.js`.
- `js/features/`: Feature controllers and pure engines for `budgets/`, `goals/`, `rules/`, `transactions/`, `recurring-execution.js`, `liabilities/`, `emi/`, `repayment/`, `investments/`, and `networth/`.

---

## 5. Financial Accounting Architecture

- **Integer Minor Units:** All persisted monetary amounts are stored as integer minor units (e.g., cents/paise) to prevent floating-point drift.
- **Double-Entry Invariant:** Every financial transaction validates `debits === credits` before persistence.
- **Immutable History:** Deletions and exclusions append `REVERSAL` journal entries rather than erasing historical records.
- **Derived Balances:** `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` remains `false` in V1.0.

---

## 6. Persistence and Data Management

- **Authoritative Store:** IndexedDB (`LedgexiaDB` v8) is the single source of truth.
- **Atomic Commits:** `StorageEngine.persistEntityTransaction()` enforces declared stores, coordinates Web Locks, and increments `meta.workspace_version` inside the same IndexedDB transaction.
- **localStorage Role:** Limited to UI preferences (`ledgexia_theme`, `ledgexia_preferences`), demo flags, and hypothetical E4 scenario presets.

---

## 7. Feature / Module Overview (15 Main Pages + Entry)

- `index.html` (entry redirect) & `dashboard.html`
- `accounts.html`, `transactions.html`, `budgets.html`, `goals.html`, `recurring.html`
- `liabilities.html`, `emi.html`, `repayment.html`, `investments.html`, `net-worth.html`
- `analytics.html`, `reports.html`, `intelligence.html`, `settings.html`

---

## 8. PWA and Offline Functionality

- `manifest.json`: Standalone display mode, `start_url: "./dashboard.html"`, SVG icon (`assets/icons/icon.svg`).
- `service-worker.js`: Network-First caching with `PRECACHE_ASSETS` covering all 15 main application pages for offline navigation.

---

## 9. Installation and Local Development

```bash
# Install dev/test dependency (Puppeteer)
npm install

# Start the local static server (http://127.0.0.1:8085)
npm start
```

Requires a modern Chromium-based browser (or ES-module + IndexedDB + Web Locks capable browser).

---

## 10. Backup, Export, Import and Restore

- **Export:** `BackupManager.createBackupAsync()` reads all authoritative IndexedDB v8 stores directly after draining pending writes.
- **Import / Restore:** `Importer.validateBackupPayload()` validates schemas, minor-unit integers, duplicate IDs, and foreign-key references before `Importer.restoreBackupObject()` atomically replaces state. Legacy backups remain compatible.

---

## 11. Privacy and Security

- 100% local-first: no external API calls, no analytics, no user accounts.
- `FormatUtil.escapeHTML()` prevents DOM XSS; CSV exports neutralize formula injection (`=`, `+`, `-`, `@`); `server.mjs` blocks path traversal.
- Data is stored unencrypted in browser IndexedDB; users are responsible for device security and exporting JSON backups.

---

## 12. Current Limitations

- `CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED` is `false` (Stage 3 derived balances are gated off).
- Multi-currency totals are strictly isolated per currency (no automatic FX rate feed).
- Investment valuations and other-asset valuations are manually entered.

---

## 13. Testing and Verification

Run suites using Node.js against real Chrome + isolated IndexedDB:

```bash
npm run test:security
npm run test:accounting
npm run test:idb
node tests/phase-e1-step2.mjs
node tests/phase-e2-liabilities.mjs
node tests/phase-e3-emi.mjs
node tests/phase-e4-repayment.mjs
node tests/phase-e5-e6.mjs
npm run certify
```

---

## 14. Project Structure

`index.html`, `*.html` (15 app pages), `css/`, `js/` (`core/`, `data/`, `accounting/`, `features/`, `intelligence/`, `components/`, `utils/`), `assets/`, `scripts/`, `tests/`, `docs/`, `server.mjs`, `manifest.json`, `service-worker.js`.

---

## 15. License

See [LICENSE](LICENSE) in the repository root.
