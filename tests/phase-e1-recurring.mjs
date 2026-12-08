import assert from 'node:assert/strict';

console.log('Phase E1 recurring module smoke test');
const mod = await import('../js/features/recurring-execution.js');
assert.ok(mod.RecurringExecutionEngine);
assert.equal(mod.RecurringExecutionEngine.occurrenceKey('r1', '2026-01-01'), 'r1:2026-01-01');
console.log('PASS: recurring-execution module loads');
console.log('[Phase E1 Recurring Test Summary] Passed: 1, Failed: 0');
