# Ledgexia Intelligence 2.0 — Double-Entry Journal Ledger Architecture

**Document Status**: ARCHITECTURAL SPECIFICATION & PROPOSAL (Validated in Test Suite)  
**Target Ledger Model**: Double-Entry General Ledger with Immutable Journal Postings  
**Repository**: [Ledgexia](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia)  
**Related Test Suite**: [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs)

---

## 1. Single-Entry vs. Double-Entry General Ledger

Personal finance applications frequently begin with a **Single-Entry Balance-Adjustment Model**:
- Each bank or card account maintains an independent numerical scalar (`balance: 14250.00`).
- Transactions are entered as single records (`amount: 50.00, type: 'expense'`).
- The system imperatively modifies the scalar: `account.balance += delta`.

### Critical Vulnerabilities of Single-Entry Arithmetic:
1. **No Mathematical Proof of Integrity**: There is no mathematical constraint ensuring money cannot appear from nowhere or vanish into the ether.
2. **Loss of Historical Audit Trail**: Editing an existing transaction destroys the previous historical state unless extensive manual delta math is calculated.
3. **No General Ledger Reconciliation**: If an account balance diverges from transaction history due to a bug or interrupted write, there is no ledger to reconcile back to.

---

## 2. Target Double-Entry Architecture

In the target architecture, Ledgexia adopts the **Standard 5-Class Chart of Accounts**:

$$\text{Assets} + \text{Expenses} = \text{Liabilities} + \text{Equity} + \text{Revenue}$$

### 2.1. Account Classification & Normal Balances

| Account Class | Normal Balance | Increase Action | Decrease Action | Examples in Ledgexia |
|---|---|---|---|---|
| **Asset** | Debit ($+$) | **Debit** | **Credit** | Primary Checking, High-Yield Savings, Emergency Vault, Cash |
| **Liability** | Credit ($-$) | **Credit** | **Debit** | Credit Card, Student Loan, Mortgage, Line of Credit |
| **Equity** | Credit ($-$) | **Credit** | **Debit** | Opening Balance Equity, Retained Surplus |
| **Revenue** | Credit ($-$) | **Credit** | **Debit** | Salary, Dividends, Freelance Income, Interest |
| **Expense** | Debit ($+$) | **Debit** | **Credit** | Groceries, Rent, Utilities, Subscriptions, Dining |

### 2.2. The Fundamental Invariant
Every financial event produces a `JournalEntry` containing two or more `JournalLine` records satisfying:

$$\sum \text{Debits} \equiv \sum \text{Credits}$$

Any entry where $\sum \text{Debits} \neq \sum \text{Credits}$ is **strictly rejected by the ledger engine** before database commit.

---

## 3. Standard Journal Postings Matrix

The table below specifies the exact debit and credit postings for all supported transactions:

| Transaction Archetype | Real-World Event | Debit Line (Account & Meaning) | Credit Line (Account & Meaning) | Net Worth Delta |
|---|---|---|---|---|
| **Asset Expense** | Spent \$120 on Groceries via Checking | `Debit: expense:groceries` (\$120)<br>*(Expense increases)* | `Credit: asset:checking` (\$120)<br>*(Asset decreases)* | $-\$120$ |
| **Asset Income** | Received \$4,250 Salary into Checking | `Debit: asset:checking` (\$4,250)<br>*(Asset increases)* | `Credit: revenue:salary` (\$4,250)<br>*(Revenue increases)* | $+\$4,250$ |
| **Asset Refund** | Returned \$50 shoes to Checking | `Debit: asset:checking` (\$50)<br>*(Cash restored)* | `Credit: expense:shopping` (\$50)<br>*(Contra-expense reduces)* | $+\$50$ |
| **Credit Card Expense** | Bought \$80 gas on Credit Card | `Debit: expense:transportation` (\$80)<br>*(Expense increases)* | `Credit: liability:credit_card` (\$80)<br>*(Debt increases)* | $-\$80$ |
| **Credit Card Payment** | Paid \$150 to Credit Card from Checking | `Debit: liability:credit_card` (\$150)<br>*(Debt decreases)* | `Credit: asset:checking` (\$150)<br>*(Cash decreases)* | $\pm \$0$ (Neutral) |
| **Credit Card Refund** | \$40 merchant refund to Credit Card | `Debit: liability:credit_card` (\$40)<br>*(Debt decreases)* | `Credit: expense:shopping` (\$40)<br>*(Contra-expense reduces)* | $+\$40$ |
| **Internal Transfer** | Transferred \$500 Checking $\to$ Savings | `Debit: asset:savings` (\$500)<br>*(Destination increases)* | `Credit: asset:checking` (\$500)<br>*(Source decreases)* | $\pm \$0$ (Neutral) |
| **Opening Balance** | Connected new account with \$1,000 | `Debit: asset:checking` (\$1,000)<br>*(Asset established)* | `Credit: equity:opening_balance` (\$1,000)<br>*(Equity established)* | $+\$1,000$ |

---

## 4. Reversal Accounting vs. In-Place Mutation

### The Flaw of Destructive In-Place Edits:
When a transaction is edited or deleted in a traditional database, overwriting the record destroys auditability.

### The Immutable Reversal Protocol:
In Ledgexia's Journal architecture:
1. **Journal Entries are Immutable**: Once committed to IndexedDB, an entry is never modified or deleted.
2. **Reversal by Counter-Entry**: To cancel or correct entry `je_101`:
   - An offsetting entry `rev_je_101` is posted.
   - The reversal inverts all debits and credits:
     $$\text{Line}_{\text{rev}} = \{ \text{account}: \text{Line}_{\text{orig}}.\text{account}, \text{debit}: \text{Line}_{\text{orig}}.\text{credit}, \text{credit}: \text{Line}_{\text{orig}}.\text{debit} \}$$
   - The reversal references the original entry ID: `reversalOf: 'je_101'`.
3. **Correction Chain**: To edit an entry from \$80 to \$70:
   - Post Reversal of original \$80 entry.
   - Post new corrected \$70 entry.
   - The audit log retains the entire history of the change.

---

## 5. Non-Destructive Phased Migration Proposal

To guarantee zero disruption to existing users, the transition to double-entry follows a 3-phase rollout:

```
[Phase 1: Dual-Write Shadow] ──► [Phase 2: Automated Reconciliation] ──► [Phase 3: Derived General Ledger]
Existing UI intact               Ledger checks match account scalars     Balances derived from Journal
Journal written in background    Discrepancy alerts surface              Scalar balance columns retired
```

1. **Phase 1: Dual-Write (Non-Breaking Shadow Mode)**:
   - The user interface and `store.addTransaction()` API remain 100% unchanged.
   - Inside `state.js`, whenever a transaction is added, the engine automatically synthesizes and stores the corresponding balanced `JournalEntry`.
   - Existing code continues reading `account.balance` as usual.
2. **Phase 2: Reconciliation & Verification**:
   - During idle moments or on application start, a background reconciliation task computes:
     $$\text{Reconciled Balance} = \sum \text{Journal Lines for Account}$$
   - Compares with `account.balance`. If a deviation is found, flags the account for user review.
3. **Phase 3: General Ledger Authoritative Mode**:
   - `account.balance` becomes a dynamically calculated getter computed from journal lines.
   - The system achieves institutional accounting certification.

---

## 6. Test Verification Evidence

The Journal Ledger engine and reversal integrity were validated in [tests/foundation-tests.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/foundation-tests.mjs):
```
=== 3. Double-Entry Journal Ledger Architecture ===
  ✓ PASS: Balanced expense entry posted successfully
  ✓ PASS: Checking asset correctly decremented to $880: got 880
  ✓ PASS: Groceries expense debited to $120: got 120
  ✓ PASS: Unbalanced entry is rejected with validation error
  ✓ PASS: Balanced liability payment posted
  ✓ PASS: Credit card liability reduced to $100: got 100
  ✓ PASS: Checking balance reduced to $730: got 730
  ✓ PASS: Reversal entry posted successfully
  ✓ PASS: Checking balance fully restored to $850 upon reversal: got 850
  ✓ PASS: Groceries expense restored to $0 upon reversal: got 0
```

All 8 accounting assertions passed. Full implementation is queued for deployment approval.
