# Phase E — Advanced Financial Management: Pre-Implementation Plan

## 1. Current Architecture Baseline
- Vanilla JS, IndexedDB v4 authoritative, double-entry journal (chart_of_accounts, journal_entries, journal_postings), rules engine, budgets, goals, recurring, review inbox.
- CONFIG.ACCOUNTING.DERIVED_BALANCES_ENABLED === false (Stage 3 gated).
- Cross-tab coordination via BroadcastChannel; workspace-version conflict detection.
- Integer minor-unit money calculations (js/accounting/minor-units.js).

## 2. Existing Capability Inventory
- Recurring: js/features/recurring.js + recurring store; basic recurring transactions.
- Net-worth: js/features/net-worth/ directory exists.
- Subscriptions: js/features/subscriptions/.
- Accounts, budgets, goals, rules, transactions, review inbox all implemented in Phase A-D.
- No debt/liability, EMI, investment tracking, or debt strategy modules exist.

## 3. Feature-by-Feature Gap Analysis

### E.1 Advanced Recurring Finance
Existing: recurring store + recurring.js (basic). Missing: robust frequency/schedule, missed occurrence handling, execution history, duplicate prevention, safe generation. Reuse: recurring store, transactions, journal engine. Dependencies: Phase A-D. Accounting conflict: scheduled tx must post journal entries idempotently.

### E.2 Debt and Liability Management
Existing: none. Missing entirely. Reuse: accounts, journal engine, minor units. Dependencies: Phase B accounting. Conflict: liability balances must reconcile with journal postings.

### E.3 EMI Management
Existing: none. Missing entirely. Depends on E.2. Conflict: principal/interest split must post correctly.

### E.4 Debt Repayment Strategies
Existing: none. Pure projection; must not mutate balances.

### E.5 Investment Tracking
Existing: none. Missing entirely. Reuse: accounts, minor units. Conflict: valuations must not be treated as cash.

### E.6 Net-Worth Management
Existing: net-worth directory (basic). Missing: historical snapshots, multi-currency conversion assumptions, no double counting. Depends on E.2/E.5.

## 4. Proposed Phase E Architecture
Add feature modules under js/features/ (debt, emi, investments, net-worth-snapshot) reusing shared finance services (journal-engine, minor-units, storage, cross-tab). Avoid duplicated formulas. New IndexedDB stores only where necessary: liabilities, emi_schedules, investment_accounts, investment_holdings, investment_transactions, net_worth_snapshots, recurring_executions.

## 5. Data Model and Migration Strategy
- Migration from v4 to v5 adds new stores/indexes only when approved.
- Backup/restore extended to include new stores.
- All money in integer minor units; currency per record.
- No migration of existing data required for Phase E (additive only).

## 6. Accounting and Financial-Integrity Safeguards
- All mutations through shared services; journal entries balanced; reversals append-only.
- IndexedDB authoritative; cross-tab coordination; workspace-version checks.
- Derived balances remain disabled (Stage 3).
- Projections (E.4) never alter balances; stored separately or computed on demand.

## 7. Implementation Stages

### Stage E1 — Advanced Recurring Finance (foundation)
Scope: frequency/schedule, next occurrence, missed handling, pause/resume/cancel, safe generation, duplicate prevention, execution history.
Complexity: Medium. Migration risk: Low. Integrity risk: Medium. Acceptance: recurring generation idempotent, no duplicate postings.

### Stage E2 — Debt & Liability Management
Scope: liabilities, principal/interest/fees, payment history, reconciliation.
Complexity: High. Migration risk: Medium. Integrity risk: High.

### Stage E3 — EMI Management
Scope: schedules, due dates, principal/interest breakdown, payments, closure.
Complexity: High. Depends on E2.

### Stage E4 — Debt Repayment Strategies
Scope: snowball/avalanche, allocation, projections (non-mutating).
Complexity: Medium. Depends on E2/E3.

### Stage E5 — Investment Tracking
Scope: accounts, holdings, transactions, valuations, gains/losses, allocation.
Complexity: High. Migration risk: Medium.

### Stage E6 — Net-Worth Management
Scope: assets minus liabilities, historical snapshots, multi-currency.
Complexity: Medium. Depends on E2/E5.

## 8. Test and Acceptance Strategy
- Unit tests for minor-unit calculations, schedules, strategies.
- Integration tests for journal balance after debt/EMI/investment mutations.
- Cross-tab concurrency tests for review/payment races.
- Backup/restore round-trip including new stores.
- Browser-runtime interaction certification.

## 9. Risks and Mitigations
- Accounting conflicts: mitigate via shared journal engine and idempotency keys.
- Migration risk: additive stores only; versioned migration with rollback.
- Scope creep: strict out-of-scope list.

## 10. Explicit Out-of-Scope
- AI intelligence, localization, calendar redesign, UI redesign, release-readiness, cloud sync, external market data services, Stage 3 activation.

## 11. Recommended First Implementation Stage
Stage E1 — Advanced Recurring Finance.

STATUS: PLANNING COMPLETE — IMPLEMENTATION NOT AUTHORIZED
