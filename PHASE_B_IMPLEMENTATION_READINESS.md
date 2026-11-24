# Ledgexia Intelligence 2.0 — Phase B Implementation Readiness: Double-Entry Journal Engine

**Document Status**: CONDITIONALLY APPROVED DESIGN & IMPLEMENTATION SPECIFICATION  
**Execution State**: PROPOSED & STAGED (Awaiting Final Phase B Execution Authorization)  
**Repository**: [Ledgexia](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia)  
**Related Test Suite**: [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs)

---

## 1. Executive Summary & Governance Scope

Under Phase A authorization, the double-entry general ledger is **NOT yet activated in production source code**. This document establishes the complete, production-ready architectural design, mathematical invariants, schema definitions, and migration protocols required to deploy Phase B seamlessly without downtime or risk to existing user transactions.

---

## 2. Standard 5-Class Chart of Accounts

The Phase B ledger introduces a canonical Chart of Accounts adhering to GAAP and IFRS principles:

$$\text{Assets} + \text{Expenses} = \text{Liabilities} + \text{Equity} + \text{Revenue}$$

```
Chart of Accounts Hierarchy
├── 1000-1999: ASSETS (Normal Balance: DEBIT)
│   ├── 1010: Checking Accounts (e.g. Primary Checking)
│   ├── 1020: Savings Accounts (e.g. High-Yield Savings)
│   ├── 1030: Cash on Hand
│   └── 1040: Investment Portfolios
├── 2000-2999: LIABILITIES (Normal Balance: CREDIT)
│   ├── 2010: Credit Cards (e.g. Sapphire Reserve Card)
│   ├── 2020: Personal & Auto Loans
│   └── 2030: Mortgages & Real Estate Debt
├── 3000-3999: EQUITY (Normal Balance: CREDIT)
│   ├── 3010: Opening Balance Equity
│   └── 3020: Retained Surplus / Net Worth Baseline
├── 4000-4999: REVENUE (Normal Balance: CREDIT)
│   ├── 4010: Salary & Wages
│   ├── 4020: Freelance & Consulting
│   ├── 4030: Dividends & Capital Gains
│   └── 4040: Miscellaneous Income
└── 5000-5999: EXPENSES (Normal Balance: DEBIT)
    ├── 5010: Housing & Rent
    ├── 5020: Groceries & Supermarkets
    ├── 5030: Dining & Social
    ├── 5040: Utilities & Infrastructure
    ├── 5050: Subscriptions & Software
    └── 5090: General Uncategorized Expenses
```

---

## 3. Database Schema: `journal_entries` Object Store

In IndexedDB `LedgexiaDB` v2, journal entries will be housed in a dedicated store:

```typescript
interface JournalLine {
  accountId: string;       // e.g. "acc_1" or "cat_groceries" or "coa_5020"
  accountClass: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  debit: number;           // Must be >= 0
  credit: number;          // Must be >= 0
  memo?: string;
}

interface JournalEntry {
  id: string;              // Primary key: "je_{timestamp}_{random}"
  date: string;            // ISO format "YYYY-MM-DD"
  description: string;
  referenceTransactionId?: string; // Foreign key to transactions.id
  reversalOf?: string;     // Foreign key to previous journal_entry.id if reversing
  lines: JournalLine[];    // Must contain >= 2 lines
  totalAmount: number;     // Sum of debits (equals sum of credits)
  createdAt: string;       // ISO 8601 timestamp
  status: 'POSTED' | 'REVERSED';
}
```

### 3.1. Balanced-Entry Mathematical Invariant
Before any `JournalEntry` is committed to IndexedDB, the engine executes the strict balancing assertion:

$$\left| \sum_{i=1}^{n} \text{line}_i.\text{debit} - \sum_{i=1}^{n} \text{line}_i.\text{credit} \right| < 0.001$$

If this condition evaluates to false, the write operation is immediately rejected and an error is returned.

---

## 4. Canonical Postings Specification

Every user-facing transaction translates automatically to balanced postings:

```
1. Asset Expense ($120 Groceries via Checking):
   [DEBIT]  5020 Groceries (Expense)   $120.00
   [CREDIT] 1010 Checking (Asset)                $120.00

2. Asset Income ($4,250 Stripe Payout):
   [DEBIT]  1010 Checking (Asset)     $4,250.00
   [CREDIT] 4010 Salary (Revenue)              $4,250.00

3. Credit Card Expense ($80 Dining on Credit Card):
   [DEBIT]  5030 Dining (Expense)       $80.00
   [CREDIT] 2010 Credit Card (Liability)          $80.00

4. Credit Card Bill Payment ($150 paid from Checking to Card):
   [DEBIT]  2010 Credit Card (Liability) $150.00
   [CREDIT] 1010 Checking (Asset)                $150.00

5. Transfer ($500 Checking to High-Yield Savings):
   [DEBIT]  1020 Savings (Asset)        $500.00
   [CREDIT] 1010 Checking (Asset)                $500.00

6. Merchant Refund ($40 refund to Credit Card):
   [DEBIT]  2010 Credit Card (Liability)  $40.00
   [CREDIT] 5030 Dining (Contra-Expense)          $40.00
```

---

## 5. Immutable Reversal Protocol

To preserve audit history, Ledgexia forbids in-place modification or physical deletion of posted journal entries.

### Reversal Procedure:
1. To modify or cancel transaction `tx_123` linked to journal entry `je_456`:
2. The engine generates counter-entry `rev_je_456`:
   ```javascript
   const reversalEntry = {
     id: `rev_je_456`,
     date: new Date().toISOString().split('T')[0],
     description: `Reversal of [je_456]: Transaction Cancelled`,
     reversalOf: 'je_456',
     lines: originalEntry.lines.map(line => ({
       accountId: line.accountId,
       accountClass: line.accountClass,
       debit: line.credit,   // Inverted
       credit: line.debit    // Inverted
     })),
     status: 'POSTED'
   };
   ```
3. If the user edited the amount, a new forward entry `je_457` is posted immediately following the reversal.
4. The general ledger preserves a complete, unforgeable audit trail.

---

## 6. Dual-Write Reconciliation & Rollout Strategy

```
Phase B1: Dual-Write Shadow Mode
├── UI remains unchanged
├── addTransaction() creates both tx record and shadow JournalEntry
└── Account balances still updated via current arithmetic delta logic

Phase B2: Automated Background Reconciliation
├── Reconciliation worker sums all journal lines per account
├── Compares: Computed Ledger Balance vs. Stored Account Balance
└── Discrepancy > $0.00 triggers telemetry alert for user review

Phase B3: Authoritative General Ledger Promotion
├── Account balances become dynamic views computed from journal lines
├── Raw mutable balance columns retired
└── Application is certified compliant with double-entry general ledger
```

---

## 7. Rollback & Contingency Plan

If dual-write reconciliation reports deviations during Phase B shadow testing:
1. Deactivate journal synthesis flag: `CONFIG.LEDGER_DUAL_WRITE = false`.
2. Existing transaction records and account balances remain unaffected.
3. Clean `journal_entries` store without affecting user transactions.
