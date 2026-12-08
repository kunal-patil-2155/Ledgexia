# Ledgexia

### Your Personal Finance & Accounting Intelligence Hub

**A privacy-first, local-first personal finance application built with Vanilla JavaScript.**

[![Live Demo](https://img.shields.io/badge/Live-Demo-success)](https://ledgexia.vercel.app)
[![Version](https://img.shields.io/badge/Version-1.0-blue)](https://github.com/kunal-patil-2155/Ledgexia)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
[![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-yellow)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)

**Live Application:** https://ledgexia.vercel.app

---

## Overview

Ledgexia is a local-first personal finance application designed to help individuals manage their financial activities through a unified interface.

It combines personal finance management with double-entry accounting principles, financial planning, debt management, investment tracking, and net-worth analysis.

Built using HTML5, CSS3, and Vanilla JavaScript ES Modules, Ledgexia uses IndexedDB as its authoritative financial database.

### Core Principles

- **Privacy-first:** Financial records remain on the user's device.
- **Local-first:** No mandatory cloud services or user registration.
- **Accounting integrity:** Financial transactions follow double-entry accounting principles.
- **Offline support:** Progressive Web App functionality supports offline access.
- **Dependency-conscious:** The application uses native browser technologies instead of a frontend framework.

---

## Features

### 1. Personal Finance Management
- Financial account management.
- Income and expense tracking.
- Transaction categorization.
- Transaction review inbox.
- Recurring financial transactions.

### 2. Double-Entry Accounting
- Chart of Accounts.
- Asset and liability accounts.
- Balanced journal entries and postings.
- Integer minor-unit monetary storage.
- Immutable reversal entries.
- Accounting reconciliation support.

### 3. Budgeting and Financial Planning
- Weekly, monthly, quarterly, and custom-period budgets.
- Budget rollover policies.
- Budget pace tracking.
- Savings goals and milestones.
- Financial automation rules.

### 4. Debt and EMI Management
- Credit card management.
- Personal loans and borrowed money.
- Custom liabilities.
- Principal, interest, and fee separation.
- Reducing-balance EMI schedules.
- Zero-interest amortization schedules.
- Partial and early principal repayments.

### 5. Debt Repayment Strategies
- Debt Avalanche.
- Debt Snowball.
- Custom Priority.
- Deterministic repayment simulations.

### 6. Investment Tracking
- Stocks.
- Mutual funds.
- ETFs.
- Fixed deposits.
- Bonds.
- Gold.
- Partial and full investment sales.
- Manual valuation history.

### 7. Net-Worth Management
- Consolidated asset tracking.
- Liability tracking.
- Net-worth calculations.
- Historical net-worth snapshots.

### 8. Analytics and Intelligence
- Financial analytics.
- Reports.
- Financial intelligence interface.
- Native SVG charts.

---

## Application Pages

Ledgexia includes the following primary application pages:

| Page | Purpose |
|---|---|
| Dashboard | Financial overview |
| Accounts | Account management |
| Transactions | Income and expense tracking |
| Budgets | Budget planning |
| Goals | Savings goals |
| Recurring | Recurring transactions |
| Liabilities | Debt management |
| EMI | EMI schedules |
| Repayment | Debt repayment strategies |
| Investments | Investment tracking |
| Net Worth | Net-worth management |
| Analytics | Financial analysis |
| Reports | Financial reports |
| Intelligence | Financial intelligence |
| Settings | Application preferences |

---

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure |
| CSS3 | Styling and responsive interface |
| Vanilla JavaScript | Application logic |
| ES Modules | Modular architecture |
| IndexedDB | Authoritative financial storage |
| localStorage | UI preferences and metadata |
| Web Locks API | Cross-tab coordination |
| BroadcastChannel | Cross-tab synchronization |
| Service Worker | Offline functionality |
| Native SVG | Charts and visualizations |
| Node.js | Local development server |
| Puppeteer | Browser-based testing |

### Architecture

Ledgexia follows a modular architecture without requiring a frontend framework.

```text
Ledgexia/
│
├── index.html
├── dashboard.html
│
├── css/
│   ├── components/
│   └── layout/
│
├── js/
│   ├── core/
│   ├── data/
│   ├── accounting/
│   ├── features/
│   ├── intelligence/
│   ├── components/
│   └── utils/
│
├── assets/
├── scripts/
├── tests/
├── docs/
│
├── server.mjs
├── service-worker.js
├── manifest.json
└── package.json
```

### Important Architectural Decisions

**IndexedDB as the source of truth**

Financial records are stored in `LedgexiaDB` version 8, containing 25 object stores.

**Integer minor-unit accounting**

Persisted monetary amounts use integer minor units, such as paise, to avoid floating-point precision problems.

**Double-entry validation**

Financial transactions validate debit and credit equality before persistence.

**Immutable financial history**

Deletions and exclusions use reversal journal entries instead of erasing historical records.

**Cross-tab synchronization**

Web Locks API, fallback leases, BroadcastChannel, and atomic workspace-version updates coordinate application state across browser tabs.

---

## Privacy and Security

Ledgexia follows a local-first data architecture.

- No mandatory user accounts.
- No mandatory cloud database.
- No external API dependency for core financial functionality.
- No analytics service.
- Financial data stored locally in browser IndexedDB.
- HTML output escaping to reduce DOM-based XSS risks.
- CSV formula-injection neutralization.
- Path-traversal protection in the local development server.

**Important:** Browser IndexedDB data is not encrypted by the application. Users should protect their devices and maintain exported backups.

---

## Backup and Recovery

Ledgexia provides JSON backup and restoration functionality.

- Export authoritative IndexedDB data.
- Validate backup schemas.
- Validate monetary values and duplicate identifiers.
- Validate foreign-key references.
- Restore validated backups through atomic state replacement.
- Maintain compatibility with supported legacy backups.

---

## Progressive Web App

Ledgexia includes Progressive Web App capabilities:

- Web App Manifest.
- Standalone display configuration.
- Service Worker.
- Network-first caching strategy.
- Precached application pages.
- Offline navigation support.

---

## Getting Started

### Requirements

- Node.js
- npm
- Modern Chromium-based browser

### Installation

Clone the repository:

```bash
git clone https://github.com/kunal-patil-2155/Ledgexia.git
```

Navigate into the project:

```bash
cd Ledgexia
```

Install development and testing dependencies:

```bash
npm install
```

Start the local server:

```bash
npm start
```

Open:

```text
http://127.0.0.1:8085
```

---

## Testing

Ledgexia includes automated testing for application functionality, accounting logic, browser behavior, persistence, and security.

Available commands:

```bash
npm run test:security
npm run test:accounting
npm run test:idb
npm run test:browser
npm run test:foundation
npm run certify
```

Additional test suites are available in the `tests/` directory.

---

## Current Limitations

The current V1.0 release has the following limitations:

- Derived accounting balances remain disabled.
- Multi-currency totals are isolated by currency.
- Automatic foreign-exchange rate feeds are not implemented.
- Investment and other-asset valuations require manual updates.
- Financial data is stored locally and is not automatically synchronized across devices.

These limitations reflect the current application architecture and release scope.

---

## Screenshots

Application screenshots can be added here to demonstrate the actual interface.

Recommended screenshots:
- Dashboard
- Transactions
- Budget management
- Investment tracking
- Net-worth overview

---

## Project Status

**Current Release: V1.0 — Deployed**

The V1.0 application is available through the live deployment.

Further development should be tracked separately from the frozen V1.0 release.

---

## License

This project is distributed under the MIT License.

See [LICENSE](LICENSE) for details.

---

**Built with HTML, CSS, JavaScript, and native browser technologies.**
