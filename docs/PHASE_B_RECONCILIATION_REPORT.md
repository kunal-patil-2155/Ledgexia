# Ledgexia Phase B — Reconciliation Architecture & Verification Report

**Module:** [`js/accounting/reconciliation.js`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/js/accounting/reconciliation.js)  
**Verified By:** [`tests/phase-b-accounting.mjs`](file:///C:/Users/Lenovo/.gemini/antigravity/scratch/ledgexia/tests/phase-b-accounting.mjs) (Real Chrome + `LedgexiaDB v3`)

---

## 1. Stage 2 Reconciliation Design

`reconcileWorkspace(state)` executes strictly read-only integer minor-unit comparison (`toMinorUnits`, `computeLedgerBalancesMinor`, `computeTrialBalance`) and **never silently alters user balances**:

1. **Per-Account Balance Reconciliation:** For each account in `accounts`, computes:
   - `existingBalance` / `existingMinor` (stored scalar balance in account's currency)
   - `journalDerivedBalance` / `derivedMinor` (sum of committed `journal_postings` for `coa_acc_{id}` applying normal balance sign: `debit - credit` for `asset`/`expense`, `credit - debit` for `liability`/`equity`/`revenue`)
   - `difference` / `differenceMinor` (`existingMinor - derivedMinor`)
   - `transactionHistoryMinor` cross-check and unjournaled transaction count per account
   - Deterministic classification (`MATCHED`, `DISCREPANCY`, `MISSING_COA`, `UNJOURNALED_TRANSACTIONS`), plain-English `explanation`, and actionable `recommendedResolution`
2. **General Ledger Structural Invariants:**
   - Counts unbalanced entries (`unbalancedEntriesCount`), `< 2`-posting entries (`underPostedEntriesCount`), duplicate reversals (`duplicateReversalsCount`), orphaned reversals (`orphanedReversalsCount`), per-currency Trial Balance + accounting equation check (`Assets + Expenses == Liabilities + Equity + Revenue`), and unjournaled active transactions.
3. **Safe Stage-3 Promotion Gate (`safeToActivateStage3`):**
   - Evaluates to `true` **only when** `overallStatus === 'PASSED'`, `accountDiscrepancies === 0`, and `invariantViolations === 0`.

---

## 2. Observed Verification Scenarios (Real IndexedDB v3)

| Scenario | Accounts & Currencies Verified | Stored vs. Derived Result | Observed Verdict |
| --- | --- | --- | --- |
| **Full Transaction Lifecycle** (Opening, Income, Expense, Refund, Transfer, CC Expense, CC Payment Transfer, Direct CC Payment, CC Refund, Overdraft+Del, Goal Contribution, Twice-Edited Tx, Deleted Tx, Adjustment, Inactive Account Closure) | `acc_b_chk` (`650.00 USD`), `acc_b_sav` (`700.00 USD`), `acc_b_cc` (`200.00 USD`) | `differenceMinor === 0` across all active accounts | `PASSED` (`safeToActivateStage3 = true`) |
| **Concurrent Multi-Tx + Partial `tx.abort()`** (`-50` commit, `-200` abort, `-30` commit) | `acc_b_atom` (`1020.00 USD`) | Stored `1020.00` === Derived `1020.00` | `PASSED` (`diff = 0`) |
| **Multi-Currency Workspace + FX Transfer** | `acc_usd` (`884.25 USD`), `acc_inr` (`60800.25 INR`), `acc_jpy` (`12050 JPY`) | Per-currency Trial Balances DR === CR (`USD`, `INR`, `JPY` isolated); all 3 accounts matched | `PASSED` (`diff = 0`) |
| **Injected Post-v3 Discrepancy + Reload** (`acc_usd.balance` tampered in IDB from `884.25` -> `9999.00`) | `acc_usd` (`9999.00` vs `884.25 USD`) | `difference = 9114.75 USD`; user balance untouched (`9999.00`); Stage 3 activation blocked (`success: false`); UI warning rendered | `DISCREPANCY_DETECTED` (`safeToActivateStage3 = false`) |
| **Legacy v2 -> v3 Backfill Upgrade** (`acc_v2_legacy` `2500.00 USD`, `tx_v2_1` `-150.00 USD`) | `acc_v2_legacy` (`2500.00 USD`) | Implied opening balance `+2650.00` + tx `-150.00` = Derived `2500.00`; balance preserved | `PASSED` on boot |

---

## 3. Operational Status of Stage 3 Rollout

Per Phase B governance constraints, **Stage 3 (`derivedBalancesEnabled`) defaults to `false`** so existing UI and balances remain in non-breaking Stage 1 dual-write shadow + Stage 2 reconciliation mode until independent Phase B acceptance completes. When enabled cleanly after passing reconciliation, `DashboardFeature`, `AccountsFeature`, and `HealthScoreEngine` consume derived ledger balances uniformly and support immediate revert via `deactivateDerivedBalancesAsync()`.
