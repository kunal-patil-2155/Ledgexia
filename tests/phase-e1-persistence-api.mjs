import assert from 'node:assert/strict';
const { StorageEngine } = await import('../js/data/storage.js');
assert.ok(typeof StorageEngine.prototype.persistEntityTransaction === 'function');
console.log('PASS: persistEntityTransaction exists');
console.log('[Phase E1 Persistence API Test Summary] Passed: 1, Failed: 0');
