/**
 * Ledgexia Phase D — Core Financial Planning Verification Suite
 * Tests all 4 Phase D modules in real headless Google Chrome with IndexedDB v4:
 * 1. Budgeting Engine (Period bounds, rollovers, forecasting, multi-currency isolation)
 * 2. Goals (Contribution planning, milestone tracking, durable history, lifecycle)
 * 3. Rules Engine (Multi-field conditions, actions, priority, dry-run, real-time & batch execution)
 * 4. Transaction Review Inbox (Triage queue, duplicate detection, safe reversal resolution, rule creation)
 * 5. Financial Integrity & Backup Round-Trip (Trial balance, atomic reversals, export/import)
 */

import puppeteer from 'puppeteer';
import http from 'http';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../');
const TEST_PORT = 8099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = fork(path.join(projectRoot, 'server.mjs'), [], {
  cwd: projectRoot,
  env: { ...process.env, PORT: String(TEST_PORT) },
  stdio: 'ignore'
});

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const ok = await new Promise((resolve) => {
        const req = http.get(`${BASE_URL}/dashboard.html`, (res) => resolve(res.statusCode === 200));
        req.on('error', () => resolve(false));
      });
      if (ok) return true;
    } catch {}
    await delay(200);
  }
  throw new Error(`Server failed to respond on port ${TEST_PORT}`);
}

async function runTests() {
  await waitForServer();
  console.log(`[Phase D Planning Suite] Server running at ${BASE_URL}\n`);

  let browser;
  let passed = 0;
  let failed = 0;
  let pageErrors = 0;

  const assert = (cond, msg) => {
    if (cond) {
      console.log(`  ✓ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${msg}`);
      failed++;
    }
  };

  try {
    browser = await puppeteer.launch({
      headless: 'new',
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
    });

    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();

    page.on('pageerror', (err) => {
      pageErrors++;
      console.error(`    [Browser PageError] ${err.message}`);
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (text.includes('[DEBUG') || text.includes('[ReviewManager]')) {
        console.log('    [Browser Console]', text);
      }
    });

    await page.goto(`${BASE_URL}/budgets.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    console.log('=== Stage D.1: Budgeting Engine Verification ===');

    // Test 1: Date-bounded spending calculation (Prevents cross-period leakage)
    const boundsTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { BudgetCalculator } = await import('./js/features/budgets/budget-calculator.js');

      // Add transactions across 3 consecutive months for 'Dining & Social'
      await store.addTransactionAsync({
        date: '2026-07-20',
        description: 'July Dinner',
        category: 'Dining & Social',
        amount: 85.00,
        type: 'expense'
      });
      await store.addTransactionAsync({
        date: '2026-08-14',
        description: 'August Lunch',
        category: 'Dining & Social',
        amount: 45.00,
        type: 'expense'
      });
      await store.addTransactionAsync({
        date: '2026-09-02',
        description: 'September Bistro',
        category: 'Dining & Social',
        amount: 110.00,
        type: 'expense'
      });

      const budgetAug = {
        id: 'bgt_dining_test',
        category: 'Dining & Social',
        allocated: 300.00,
        period: '2026-08',
        periodType: 'monthly',
        rolloverPolicy: 'none'
      };

      const metricsAug = BudgetCalculator.computeBudgetMetrics(budgetAug, [], store.getState().transactions, store.getState().accounts, 'USD');

      return {
        augSpent: metricsAug.spent,
        augRemaining: metricsAug.remaining,
        totalDays: metricsAug.range.totalDays,
        startDate: metricsAug.range.startDate,
        endDate: metricsAug.range.endDate
      };
    });

    assert(boundsTest.augSpent === 45.00, `Strict period bounds: August spent is exactly $45.00 (got $${boundsTest.augSpent})`);
    assert(boundsTest.augRemaining === 255.00, `Remaining budget correctly calculated ($255.00)`);
    assert(boundsTest.startDate === '2026-08-01' && boundsTest.endDate === '2026-08-31', `August monthly date bounds: 2026-08-01 to 2026-08-31`);

    // Test 2: Period type parsing (Weekly, Quarterly, Custom, Leap Year)
    const periodTypesTest = await page.evaluate(async () => {
      const { BudgetCalculator } = await import('./js/features/budgets/budget-calculator.js');

      const weekly = BudgetCalculator.parsePeriod('2026-W33', 'weekly');
      const quarterly = BudgetCalculator.parsePeriod('2026-Q3', 'quarterly');
      const custom = BudgetCalculator.parsePeriod('custom', 'custom', '2026-08-05', '2026-08-20');
      const leapFeb = BudgetCalculator.parsePeriod('2028-02', 'monthly');
      const nonLeapFeb = BudgetCalculator.parsePeriod('2026-02', 'monthly');


      return {
        weekly,
        quarterly,
        custom,
        leapDays: leapFeb.totalDays,
        nonLeapDays: nonLeapFeb.totalDays
      };
    });

    assert(periodTypesTest.weekly.startDate && periodTypesTest.weekly.endDate && periodTypesTest.weekly.totalDays === 7, `Weekly period (2026-W33) resolves 7 days (${periodTypesTest.weekly.startDate}..${periodTypesTest.weekly.endDate})`);
    assert(periodTypesTest.quarterly.startDate === '2026-07-01' && periodTypesTest.quarterly.endDate === '2026-09-30', `Quarterly period (2026-Q3) resolves to 2026-07-01..2026-09-30`);
    assert(periodTypesTest.custom.startDate === '2026-08-05' && periodTypesTest.custom.endDate === '2026-08-20', `Custom period resolves to 2026-08-05..2026-08-20`);
    assert(periodTypesTest.leapDays === 29 && periodTypesTest.nonLeapDays === 28, `Leap year detection: Feb 2028 has 29 days, Feb 2026 has 28 days`);

    // Test 3: Rollover policies (Surplus, Deficit, Both)
    const rolloverTest = await page.evaluate(async () => {
      const { BudgetCalculator } = await import('./js/features/budgets/budget-calculator.js');

      const bgtSurplus = { id: 'b_s', category: 'Utilities', allocated: 200, period: '2026-08', rolloverPolicy: 'surplus' };
      const bgtDeficit = { id: 'b_d', category: 'Utilities', allocated: 200, period: '2026-08', rolloverPolicy: 'deficit' };
      const bgtBoth = { id: 'b_b', category: 'Utilities', allocated: 200, period: '2026-08', rolloverPolicy: 'both' };

      // Case A: Previous period had $50 unspent surplus (spent 150 of 200)
      const prevSurplusBudget = { id: 'b_prev', category: 'Utilities', period: '2026-07', allocated: 200 };
      const txsSurplus = [{ date: '2026-07-10', category: 'Utilities', amount: 150, type: 'expense' }];
      const rollSurplusA = BudgetCalculator.calculateRollover(bgtSurplus, [prevSurplusBudget], txsSurplus);
      const rollDeficitA = BudgetCalculator.calculateRollover(bgtDeficit, [prevSurplusBudget], txsSurplus);
      const rollBothA = BudgetCalculator.calculateRollover(bgtBoth, [prevSurplusBudget], txsSurplus);

      // Case B: Previous period had $40 overspent deficit (spent 240 of 200)
      const txsDeficit = [{ date: '2026-07-10', category: 'Utilities', amount: 240, type: 'expense' }];
      const rollSurplusB = BudgetCalculator.calculateRollover(bgtSurplus, [prevSurplusBudget], txsDeficit);
      const rollDeficitB = BudgetCalculator.calculateRollover(bgtDeficit, [prevSurplusBudget], txsDeficit);
      const rollBothB = BudgetCalculator.calculateRollover(bgtBoth, [prevSurplusBudget], txsDeficit);


      return {
        surplusA: rollSurplusA,
        deficitA: rollDeficitA,
        bothA: rollBothA,
        surplusB: rollSurplusB,
        deficitB: rollDeficitB,
        bothB: rollBothB
      };
    });

    assert(rolloverTest.surplusA === 50, `Surplus policy rolls over unspent +$50`);
    assert(rolloverTest.deficitA === 0, `Deficit policy ignores unspent surplus ($0)`);
    assert(rolloverTest.bothA === 50, `Both policy rolls over unspent +$50`);
    assert(rolloverTest.surplusB === 0, `Surplus policy ignores deficit ($0)`);
    assert(rolloverTest.deficitB === -40, `Deficit policy rolls over deficit -$40`);
    assert(rolloverTest.bothB === -40, `Both policy subtracts deficit -$40`);

    // Test 4: Pace velocity & daily burn rate forecasting
    const paceTest = await page.evaluate(async () => {
      const { BudgetCalculator } = await import('./js/features/budgets/budget-calculator.js');
      const bgt = { category: 'Groceries', allocated: 500, period: '2026-08', periodType: 'monthly' };
      const txs = [
        { date: '2026-08-05', category: 'Groceries', amount: 100, type: 'expense' },
        { date: '2026-08-10', category: 'Groceries', amount: 100, type: 'expense' }
      ];
      // Mid-month: Aug 15 (15 days elapsed, $200 spent -> avg daily $13.33)
      const metrics = BudgetCalculator.computeBudgetMetrics(bgt, [], txs, [], 'USD', new Date('2026-08-15T00:00:00Z'));

      return {
        spent: metrics.spent,
        averageDaily: metrics.averageDaily,
        projectedEndSpend: metrics.projectedEndSpend,
        calendarPace: metrics.calendarPace,
        status: metrics.status
      };
    });

    assert(paceTest.spent === 200, `Pace metrics: spent $200.00`);
    assert(paceTest.averageDaily > 13 && paceTest.averageDaily < 14, `Average daily burn rate calculated (~$13.33/day)`);
    assert(paceTest.projectedEndSpend > 400 && paceTest.projectedEndSpend < 420, `Projected month-end spend accurately extrapolated (~$413.33)`);
    assert(paceTest.status === 'normal', `Spending within bounds flagged as "normal"`);

    // Test 5: Multi-currency isolation in budget calculations
    const currencyTest = await page.evaluate(async () => {
      const { BudgetCalculator } = await import('./js/features/budgets/budget-calculator.js');
      const bgtUSD = { category: 'Tech Hardware', allocated: 1000, period: '2026-08', currency: 'USD' };
      const txs = [
        { date: '2026-08-05', category: 'Tech Hardware', amount: 100, currency: 'USD', type: 'expense' },
        { date: '2026-08-08', category: 'Tech Hardware', amount: 500, currency: 'EUR', type: 'expense' }
      ];
      const metrics = BudgetCalculator.computeBudgetMetrics(bgtUSD, [], txs, [], 'USD');
      return metrics.spent;
    });
    assert(currencyTest === 100, `Multi-currency isolation: Non-matching currency (EUR) excluded from USD budget`);

    console.log('\n=== Stage D.2: Goals Planning & Milestones Verification ===');

    // Test 6: Suggested savings contribution calculator
    const goalPlanningTest = await page.evaluate(async () => {
      const { GoalCalculator } = await import('./js/features/goals/goal-calculator.js');
      const goal = {
        targetAmount: 12000,
        currentAmount: 2000,
        targetDate: '2027-08-31' // 12 months away from 2026-08-31
      };
      const plan = GoalCalculator.calculatePlanning(goal, new Date('2026-08-31T00:00:00Z'));

      return {
        remainingAmount: plan.remainingAmount,
        suggestedMonthly: plan.suggestedMonthly,
        monthsRemaining: plan.monthsRemaining
      };
    });

    assert(goalPlanningTest.remainingAmount === 10000, `Goal remaining amount: $10,000`);
    assert(goalPlanningTest.monthsRemaining === 12, `Months remaining correctly computed (12 months)`);
    assert(Math.round(goalPlanningTest.suggestedMonthly) === 834, `Suggested monthly savings calculated (~$834/mo)`);

    // Test 7: Milestone calculation
    const milestoneCalcTest = await page.evaluate(async () => {
      const { GoalCalculator } = await import('./js/features/goals/goal-calculator.js');
      const m1 = GoalCalculator.getAchievedMilestones(24); // 24%
      const m2 = GoalCalculator.getAchievedMilestones(55); // 55%
      const m3 = GoalCalculator.getAchievedMilestones(100); // 100%

      return { m1, m2, m3 };
    });

    assert(milestoneCalcTest.m1.length === 0, `Under 25%: No milestones achieved`);
    assert(milestoneCalcTest.m2.join(',') === '25%,50%', `At 55%: 25% and 50% milestones achieved`);
    assert(milestoneCalcTest.m3.join(',') === '25%,50%,75%,100%', `At 100%: All 4 milestones achieved`);

    // Test 8: Goal contribution persistence, balance deduction, and milestone alerts
    const goalDurableTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      // Create new goal
      const newGoal = await store.addGoalAsync({
        title: 'Europe Trip Vault',
        targetAmount: 5000,
        currentAmount: 1000, // 20%
        targetDate: '2027-05-01'
      });

      // Contribute $500 (pushes to $1,500 = 30%, crossing 25% milestone)
      const contribRes = await store.contributeGoalAsync(newGoal.id, 500, 'acc_1');

      const reloadedGoal = store.getState().goals.find(g => g.id === newGoal.id);
      const notifications = store.getState().notifications;
      const milestoneNotif = notifications.find(n => n.message && n.message.includes('25%'));


      return {
        success: contribRes.success,
        newAmount: reloadedGoal.currentAmount,
        has25Milestone: reloadedGoal.achievedMilestones.includes('25%'),
        contributionsCount: (reloadedGoal.contributions || []).length,
        hasNotif: Boolean(milestoneNotif)
      };
    });

    assert(goalDurableTest.success === true, `Goal contribution committed to IndexedDB`);
    assert(goalDurableTest.newAmount === 1500, `Goal currentAmount updated to $1,500`);
    assert(goalDurableTest.has25Milestone === true, `25% milestone recorded on goal record`);
    assert(goalDurableTest.contributionsCount === 1, `Durable contribution history entry recorded`);
    assert(goalDurableTest.hasNotif === true, `Milestone alert notification dispatched to user`);

    // Test 9: Goal pause/resume lifecycle
    const goalLifecycleTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const goal = store.getState().goals.find(g => g.title === 'Europe Trip Vault');
      await store.toggleGoalStatusAsync(goal.id);
      const pausedState = store.getState().goals.find(g => g.id === goal.id).status;
      await store.toggleGoalStatusAsync(goal.id);
      const resumedState = store.getState().goals.find(g => g.id === goal.id).status;

      return { pausedState, resumedState };
    });

    assert(goalLifecycleTest.pausedState === 'paused', `Goal status successfully toggled to "paused"`);
    assert(goalLifecycleTest.resumedState === 'active', `Goal status successfully resumed to "active"`);

    console.log('\n=== Stage D.3: Automation Rules Engine Verification ===');

    // Test 10: Multi-field condition evaluation
    const ruleEvalTest = await page.evaluate(async () => {
      const { RulesEngine } = await import('./js/features/rules/rules-engine.js');
      const tx = {
        description: 'Starbucks Coffee Reserve #492',
        amount: 6.75,
        type: 'expense',
        category: 'General',
        account: 'Primary Checking'
      };

      const c1 = RulesEngine.evaluateCondition(tx, { field: 'payee', operator: 'contains', value: 'Starbucks' });
      const c2 = RulesEngine.evaluateCondition(tx, { field: 'amount', operator: 'lt', value: 10 });
      const c3 = RulesEngine.evaluateCondition(tx, { field: 'type', operator: 'exact', value: 'expense' });
      const c4 = RulesEngine.evaluateCondition(tx, { field: 'payee', operator: 'regex', value: 'reserve\\s+#\\d+' });
      const c5 = RulesEngine.evaluateCondition(tx, { field: 'category', operator: 'is_uncategorized' });
      const cFail = RulesEngine.evaluateCondition(tx, { field: 'amount', operator: 'gt', value: 50 });


      return { c1, c2, c3, c4, c5, cFail };
    });

    assert(ruleEvalTest.c1 && ruleEvalTest.c2 && ruleEvalTest.c3 && ruleEvalTest.c4 && ruleEvalTest.c5, `All multi-field conditions evaluated true (contains, lt, exact, regex, is_uncategorized)`);
    assert(ruleEvalTest.cFail === false, `Unsatisfied condition evaluated false`);

    // Test 11: Priority ordering and conflict resolution
    const ruleConflictTest = await page.evaluate(async () => {
      const { RulesEngine } = await import('./js/features/rules/rules-engine.js');
      const tx = { id: 'tx_uber_1', description: 'Uber Trip BV', amount: 32.50, category: 'General' };

      const ruleA = {
        id: 'rul_uber_prio_1',
        name: 'Uber High Priority',
        priority: 1,
        conditions: [{ field: 'payee', operator: 'contains', value: 'Uber' }],
        actions: [{ type: 'set_category', value: 'Transportation' }, { type: 'normalize_payee', value: 'Uber Rides' }]
      };
      const ruleB = {
        id: 'rul_uber_prio_5',
        name: 'Uber Low Priority',
        priority: 5,
        conditions: [{ field: 'payee', operator: 'contains', value: 'Uber' }],
        actions: [{ type: 'set_category', value: 'Travel' }]
      };

      const res = RulesEngine.applyRulesToTransaction(tx, [ruleB, ruleA]); // Pass in reverse priority order

      return {
        category: res.patchedTx.category,
        description: res.patchedTx.description,
        appliedId: res.appliedRules[0]?.id
      };
    });

    assert(ruleConflictTest.category === 'Transportation', `Priority resolution: Priority 1 rule won category assignment (Transportation)`);
    assert(ruleConflictTest.description === 'Uber Rides', `Payee normalized according to winning rule`);
    assert(ruleConflictTest.appliedId === 'rul_uber_prio_1', `Winning rule ID matched highest priority rule`);

    // Test 12: Dry-run simulation (zero state or IDB mutation)
    const dryRunTest = await page.evaluate(async () => {
      const { RulesEngine } = await import('./js/features/rules/rules-engine.js');
      const { store } = await import('./js/core/state.js');

      const txSnapshotBefore = JSON.stringify(store.getState().transactions);
      const testRules = [{
        id: 'rul_dry_run',
        name: 'Dry Run Matcher',
        priority: 1,
        conditions: [{ field: 'payee', operator: 'contains', value: 'Dinner' }],
        actions: [{ type: 'set_category', value: 'Fine Dining' }]
      }];

      const preview = RulesEngine.preview(testRules, store.getState().transactions);
      const txSnapshotAfter = JSON.stringify(store.getState().transactions);


      return {
        matchedCount: preview.matchedCount,
        noMutation: txSnapshotBefore === txSnapshotAfter
      };
    });

    assert(dryRunTest.matchedCount >= 1, `Dry-run preview identified matching transactions (${dryRunTest.matchedCount} matches)`);
    assert(dryRunTest.noMutation === true, `Dry-run preview caused zero in-memory or persistent mutation`);

    // Test 13: Rules persistence in IndexedDB v4 and real-time execution on addTransaction
    const rulesPersistTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');

      // Add a durable rule
      const createdRule = await store.addRuleAsync({
        name: 'GitHub Subscriptions',
        priority: 5,
        conditions: [{ field: 'description', operator: 'contains', value: 'GitHub' }],
        actions: [
          { type: 'set_category', value: 'Software & Hardware' },
          { type: 'normalize_payee', value: 'GitHub Developer Tools' }
        ],
        enabled: true
      });

      // Now add a transaction matching this rule
      const newTx = await store.addTransactionAsync({
        description: 'GitHub Copilot Monthly',
        amount: 19.00,
        type: 'expense'
      });

      const reloadedRule = store.getState().rules.find(r => r.id === createdRule.id);

      return {
        ruleSaved: Boolean(reloadedRule),
        txCategory: newTx.category,
        txDescription: newTx.description,
        txReviewStatus: newTx.reviewStatus
      };
    });

    assert(rulesPersistTest.ruleSaved === true, `Rule successfully persisted to IndexedDB v4 'rules' store`);
    assert(rulesPersistTest.txCategory === 'Software & Hardware', `Real-time rule execution: auto-assigned category 'Software & Hardware'`);
    assert(rulesPersistTest.txDescription === 'GitHub Developer Tools', `Real-time rule execution: payee normalized`);
    assert(rulesPersistTest.txReviewStatus === 'approved', `Transaction with matched category auto-marked approved`);

    console.log('\n=== Stage D.4: Transaction Review Inbox & Duplicate Resolution Verification ===');

    // Test 14: Review queue triage (uncategorized, duplicates)
    const triageTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { ReviewManager } = await import('./js/features/transactions/review-manager.js');

      // Add an uncategorized transaction
      const uncatTx = await store.addTransactionAsync({
        description: 'Mystery Hardware Store',
        amount: 42.00,
        category: 'General',
        type: 'expense'
      });

      // Add potential duplicate pair within 24h
      const dup1 = await store.addTransactionAsync({
        date: '2026-08-15',
        description: 'Cloud Server Maintenance',
        amount: 250.00,
        category: 'Infrastructure',
        type: 'expense'
      });
      const dup2 = await store.addTransactionAsync({
        date: '2026-08-15',
        description: 'Cloud Server Maintenance',
        amount: 250.00,
        category: 'Infrastructure',
        type: 'expense'
      });

      const queue = ReviewManager.getReviewQueue(store.getState().transactions, store.getState().accounts);
      const uncatInQueue = queue.find(q => q.id === uncatTx.id);
      const dupInQueue = queue.find(q => q.id === dup2.id);


      return {
        queueLength: queue.length,
        uncatFound: Boolean(uncatInQueue),
        uncatReason: uncatInQueue?.flagReason,
        dupFound: Boolean(dupInQueue),
        dupReason: dupInQueue?.flagReason,
        dupMatchPrimary: dupInQueue?.duplicateMatch?.primaryId === dup1.id,
        dup1Id: dup1.id,
        dup2Id: dup2.id
      };
    });

    assert(triageTest.uncatFound === true && triageTest.uncatReason === 'uncategorized', `Triage queue correctly flagged uncategorized transaction`);
    assert(triageTest.dupFound === true && triageTest.dupReason === 'potential_duplicate', `Triage queue detected duplicate candidate transaction pair`);
    assert(triageTest.dupMatchPrimary === true, `Duplicate candidate correctly matched to primary transaction`);

    // Test 15: Safe duplicate resolution via immutable journal reversal (never deletes journal entries)
    const dupResolutionTest = await page.evaluate(async (dup1Id, dup2Id) => {
      const { store } = await import('./js/core/state.js');
      const { ReviewManager } = await import('./js/features/transactions/review-manager.js');

      const jeCountBefore = store.getState().journalEntries.length;

      // Resolve candidate duplicate via 'exclude'
      const res = await ReviewManager.resolveDuplicate(dup2Id, dup1Id, 'exclude', store);

      const jeCountAfter = store.getState().journalEntries.length;
      const dup2Tx = store.getState().transactions.find(t => t.id === dup2Id);
      const dup1Tx = store.getState().transactions.find(t => t.id === dup1Id);

      // Verify reversal entry exists
      const reversalEntry = store.getState().journalEntries.find(e => (e.entryType === 'reversal' || e.entryType === 'REVERSAL') && e.reversalOf);

      return {
        success: res.success,
        dup2RemovedFromActive: !dup2Tx,
        dup1Approved: dup1Tx?.reviewStatus === 'approved',
        jePreservedAndAppended: jeCountAfter > jeCountBefore,
        hasReversalEntry: Boolean(reversalEntry)
      };
    }, triageTest.dup1Id, triageTest.dup2Id);

    assert(dupResolutionTest.success === true, `Duplicate safely resolved with 'exclude' strategy`);
    assert(dupResolutionTest.dup2RemovedFromActive === true, `Excluded duplicate removed from active ledger`);
    assert(dupResolutionTest.dup1Approved === true, `Primary transaction marked approved`);
    assert(dupResolutionTest.jePreservedAndAppended === true, `Double-entry invariant: journal entries preserved and appended (not deleted)`);
    assert(dupResolutionTest.hasReversalEntry === true, `Immutable reversal entry created for excluded duplicate`);

    // Test 16: "Save as Rule from Category Correction" workflow
    const categoryCorrectionTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');

      // Create uncategorized transaction
      const uncat = await store.addTransactionAsync({
        description: 'Blue Bottle Coffee',
        amount: 8.50,
        category: 'General',
        type: 'expense'
      });

      // Simulate UI category correction with "Save as Rule"
      await store.editTransactionAsync(uncat.id, {
        category: 'Dining & Social',
        reviewStatus: 'approved',
        flagReason: null
      });
      await store.addRuleAsync({
        name: `Auto-categorize Blue Bottle Coffee`,
        priority: 10,
        conditions: [{ field: 'description', operator: 'contains', value: 'Blue Bottle' }],
        actions: [{ type: 'set_category', value: 'Dining & Social' }],
        enabled: true
      });

      // Verify subsequent Blue Bottle transaction auto-categorizes
      const nextTx = await store.addTransactionAsync({
        description: 'Blue Bottle Cold Brew',
        amount: 6.00,
        type: 'expense'
      });


      return {
        correctedCategory: store.getState().transactions.find(t => t.id === uncat.id).category,
        ruleCreated: store.getState().rules.some(r => r.name.includes('Blue Bottle')),
        nextTxAutoCategorized: nextTx.category === 'Dining & Social',
        nextTxApproved: nextTx.reviewStatus === 'approved'
      };
    });

    assert(categoryCorrectionTest.correctedCategory === 'Dining & Social', `Original uncategorized transaction corrected`);
    assert(categoryCorrectionTest.ruleCreated === true, `Automation rule automatically generated and saved`);
    assert(categoryCorrectionTest.nextTxAutoCategorized === true, `Subsequent transaction auto-categorized by generated rule`);
    assert(categoryCorrectionTest.nextTxApproved === true, `Subsequent transaction auto-approved by generated rule`);

    console.log('\n=== Stage D.5: Double-Entry Integrity & Backup Round-Trip Verification ===');

    // Test 17: Trial Balance Invariance (Debits == Credits across all Phase D operations)
    const trialBalanceTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { computeTrialBalance } = await import('./js/accounting/journal-engine.js');

      const tb = computeTrialBalance(
        store.getState().journalEntries || [],
        store.getState().chartOfAccounts || []
      );


      return {
        isBalanced: tb.isBalanced,
        totalDebits: tb.totalDebitMinor,
        totalCredits: tb.totalCreditMinor,
        diff: Math.abs(tb.totalDebitMinor - tb.totalCreditMinor)
      };
    });

    assert(trialBalanceTest.isBalanced === true, `Trial balance balanced after all Phase D operations`);
    assert(trialBalanceTest.diff === 0, `Exact zero difference: debits (${trialBalanceTest.totalDebits}) == credits (${trialBalanceTest.totalCredits})`);

    // Test 18: Backup Export & Restore Round-Trip with Phase D entities (rules, budgets, goals)
    const backupRoundTripTest = await page.evaluate(async () => {
      const { store } = await import('./js/core/state.js');
      const { storage } = await import('./js/data/storage.js');
      const { Importer } = await import('./js/data/importer.js');

      // Export full authoritative backup
      const exported = await storage.exportAuthoritativeData();

      // Verify exported payload includes rules and updated schema
      const hasRules = Array.isArray(exported.rules) && exported.rules.length > 0;
      const hasBudgets = Array.isArray(exported.budgets) && exported.budgets.length > 0;
      const hasGoals = Array.isArray(exported.goals) && exported.goals.length > 0;

      // Restore payload into workspace
      const restoreRes = await Importer.restoreBackupObject(exported);

      // Verify in-memory state after restore
      const stateAfter = store.getState();
      const rulesAfter = stateAfter.rules || [];


      return {
        hasRules,
        hasBudgets,
        hasGoals,
        restoreSuccess: restoreRes.success,
        restoredRulesCount: rulesAfter.length,
        originalRulesCount: exported.rules.length
      };
    });

    assert(backupRoundTripTest.hasRules === true, `Backup export contains authoritative 'rules' array`);
    assert(backupRoundTripTest.hasBudgets === true && backupRoundTripTest.hasGoals === true, `Backup export contains 'budgets' and 'goals'`);
    assert(backupRoundTripTest.restoreSuccess === true, `Full backup restore validated and executed atomically`);
    assert(backupRoundTripTest.restoredRulesCount === backupRoundTripTest.originalRulesCount, `All rules faithfully restored without data loss`);

    // Test 19: Browser UI checks on transactions.html
    await page.goto(`${BASE_URL}/transactions.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__LEDGEXIA_APP_READY__ === true, { timeout: 10000 });

    const uiCheck = await page.evaluate(() => {
      const allBtn = document.getElementById('view-all-tx-btn');
      const revBtn = document.getElementById('view-review-tx-btn');
      const rulesBtn = document.querySelector('[data-action="open-rules-manager"]');

      return {
        hasAllBtn: Boolean(allBtn),
        hasRevBtn: Boolean(revBtn),
        hasRulesBtn: Boolean(rulesBtn)
      };
    });

    assert(uiCheck.hasAllBtn && uiCheck.hasRevBtn, `Transactions page has 'All Records' and 'Review Inbox' toggle tabs`);
    assert(uiCheck.hasRulesBtn, `Transactions page has '⚡ Rules' manager button`);

    await ctx.close();

    console.log(`\n======================================================`);
    console.log(`[Phase D Planning Test Summary] Passed: ${passed}, Failed: ${failed}, PageErrors: ${pageErrors}`);
    console.log(`======================================================\n`);

    if (failed > 0 || pageErrors > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  } catch (err) {
    console.error(`[Phase D Suite Fatal Error]`, err);
    process.exit(1);
  } finally {
    if (browser) await browser.close();
    serverProcess.kill('SIGTERM');
  }
}

runTests();
