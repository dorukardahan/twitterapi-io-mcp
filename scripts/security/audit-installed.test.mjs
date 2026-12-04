import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditExitCode } from './audit-installed.mjs';
const report = overrides => ({ metadata: { vulnerabilities: {
  info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0, ...overrides,
} } });
test('clean and moderate-only scans respect high threshold', () => {
  assert.equal(auditExitCode(report()), 0);
  assert.equal(auditExitCode(report({ moderate: 2, total: 2 })), 0);
});
test('high and critical findings fail the job', () => {
  assert.equal(auditExitCode(report({ high: 1, total: 1 })), 1);
  assert.equal(auditExitCode(report({ critical: 1, total: 1 })), 1);
});
test('registry errors and incomplete reports never pass', () => {
  for (const invalid of [null, {}, { error: {} }, { ...report(), error: {} },
    report({ high: '0' }), report({ high: -1 }), report({ critical: null })]) {
    assert.throws(() => auditExitCode(invalid), /invalid report/);
  }
});
