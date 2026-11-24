# Ledgexia Intelligence 2.0 — Financial Ledger Audit

**Document Status**: CERTIFIED & AUDITED  
**Auditor**: Financial Architecture Review  
**Repository**: [Ledgexia](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia)  
**Related Test Suite**: [tests/financial-accounting.mjs](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/financial-accounting.mjs)

---

## 1. Accounting Architecture: Single-Entry vs. Double-Entry General Ledger

In personal finance web applications, systems typically follow either:
1. **Single-Entry Arithmetic**: Transactions are recorded as isolated records, and account balances are mutated via arithmetic increment/decrement (`balance += amount` or `balance -= amount`).
2. **Double-Entry General Ledger**: Every transaction is recorded as balanced debits and credits across two or more accounts (`Debits == Credits`).

### The Ledgexia 2.0 Model
Ledgexia combines the agility of a local-first single-entry transaction list with **strict double-entry balance delta invariants**:
- Accounts are categorized by balance sheet role: **Assets** (`checking`, `savings`, `cash`, `investment`) and **Liabilities** (`credit`, `loan`).
- Net worth is calculated according to the fundamental accounting equation:
  $$\text{Net Worth} = \sum \text{Assets} - \sum \text{Liabilities}$$
- Every transaction mutation calculates an explicit balance delta based on account type, ensuring that credit card debt increases on expenditure, asset accounts decrease on expenditure, and transfers maintain net worth invariance.

---

## 2. Transaction Accounting Matrix

The following matrix documents the accounting postings, net worth impact, and test verification across all supported transaction archetypes.

| Transaction Type | Account Category | Account Sub-Type | Normal Balance | Posting Logic (Delta) | Net Worth Impact | Automated Test Case |
|---|---|---|---|---|---|---|
| **Expense** | Asset | Checking / Savings / Cash | Debit (+) | $-\Delta$ (Balance decrements) | Decreases Net Worth ($-\text{amount}$) | `Asset expense decrements balance` (PASS) |
| **Income** | Asset | Checking / Savings | Debit (+) | $+\Delta$ (Balance increments) | Increases Net Worth ($+\text{amount}$) | `Asset income increments balance` (PASS) |
| **Refund** | Asset | Checking / Savings | Debit (+) | $+\Delta$ (Contra-expense: increments) | Increases Net Worth ($+\text{amount}$) | `Asset refund increments balance` (PASS) |
| **Expense** | Liability | Credit Card / Line of Credit | Credit (-) | $+\Delta$ (Debt balance increments) | Decreases Net Worth ($-\text{amount}$) | `Credit card expense increases liability` (PASS) |
| **Payment (Income)** | Liability | Credit Card | Credit (-) | $-\Delta$ (Debt balance decrements) | Increases Net Worth ($+\text{amount}$) | `Credit card payment reduces liability` (PASS) |
| **Refund** | Liability | Credit Card | Credit (-) | $-\Delta$ (Debt balance decrements) | Increases Net Worth ($+\text{amount}$) | `Credit card refund reduces liability` (PASS) |
| **Transfer (Out)** | Asset | Checking | Debit (+) | $-\Delta$ (Source account debited) | Neutral ($\pm 0$) | `Transfer source decremented` (PASS) |
| **Transfer (In)** | Asset | Savings | Debit (+) | $+\Delta$ (Destination credited) | Neutral ($\pm 0$) | `Transfer destination incremented` (PASS) |
| **Transfer to Card** | Asset $\to$ Liability | Checking $\to$ Credit Card | Mixed | Checking: $-\Delta$; Credit: $-\Delta$ debt | Neutral ($\pm 0$) | `Checking debited for CC payment` (PASS) |
| **Overdraft Expense** | Asset | Checking (Balance: 50, Tx: 100) | Debit (+) | $-\Delta$ (Balance becomes $-50$) | Accurately decreases Net Worth | `Overdraft accurately allowed (-50)` (PASS) |

---

## 3. Account Balance Invariant Formulas

In [js/core/state.js](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/core/state.js), balance transitions are governed by:

```javascript
isLiabilityAccount(type) {
  return type === 'credit' || type === 'loan';
}

calculateAccountDelta(accountType, txType, amount) {
  const isLiability = this.isLiabilityAccount(accountType);
  if (isLiability) {
    // For credit card / loan accounts:
    // Expense increases liability (debt balance increases)
    // Income / payment / refund decreases liability (debt balance decreases)
    return txType === 'expense' ? amount : -amount;
  } else {
    // For asset accounts (checking, savings, cash, investment):
    // Income and refund increase balance
    // Expense decreases balance
    return (txType === 'income' || txType === 'refund') ? amount : -amount;
  }
}
```

### 3.1. Reversibility and Edit Balance Integrity
When a transaction is edited:
1. The **previous transaction delta** is calculated against the original account and subtracted:
   $$\text{balance}_{\text{orig}} \gets \text{balance}_{\text{orig}} - \text{calculateAccountDelta}(\text{oldAccount.type}, \text{oldTx.type}, \text{oldTx.amount})$$
2. The **new transaction delta** is calculated against the target account and added:
   $$\text{balance}_{\text{target}} \gets \text{balance}_{\text{target}} + \text{calculateAccountDelta}(\text{targetAccount.type}, \text{newTx.type}, \text{newTx.amount})$$
3. When deleting a transaction:
   $$\text{balance} \gets \text{balance} - \text{calculateAccountDelta}(\text{account.type}, \text{tx.type}, \text{tx.amount})$$

This guarantees that:
- Changing the amount of an expense from \$800 to \$700 restores \$100 to the account.
- Changing an account from Checking to Credit Card reverses the asset debit and posts a liability credit.
- Deleting a transaction completely restores the exact pre-transaction account balance without residue.

---

## 4. Overdraft and Negative Balance Treatment

Prior to this audit, `js/core/state.js` used:
```javascript
// DEFECTIVE PREVIOUS IMPLEMENTATION:
acc.balance = Math.max(0, acc.balance - amount);
```

### Why this violated financial principles:
1. **Destruction of Overdraft Telemetry**: If a checking account with \$50 suffered an expense of \$100, the balance became \$0 instead of -\$50. The user was never alerted to overdraft penalties.
2. **Artificial Net Worth Inflation**: Clamping balances at zero masked debts, artificially reporting higher net worth.
3. **Reversal Corruption**: If the \$100 transaction was subsequently deleted, adding \$100 to \$0 produced \$100, manufacturing \$50 of counterfeit cash from thin air.

### Audit Remediation:
`Math.max(0, ...)` was completely eliminated. The ledger permits legitimate negative balances, verified by unit test `tests/financial-accounting.mjs`:
```
✓ PASS: Overdraft accurately allowed: expected -50.00, got -50
```

---

## 5. Audit History & Idempotency Safeguards

1. **Transaction UUIDs**: All transactions are assigned immutable identifiers with `tx_` prefix (e.g. `tx_1771938921_abc123`).
2. **Idempotent Imports**: CSV and JSON imports cross-reference existing transaction hashes (`timestamp + amount + payee + accountId`) to prevent duplicate balance postings.
3. **Audit Trail**: Every state mutation increments `state.version` and logs telemetry notifications to `state.notifications`.
