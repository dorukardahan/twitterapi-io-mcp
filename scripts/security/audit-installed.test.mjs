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

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditInstalled, parseArgs, discoverNpmRoot } from './audit-installed.mjs';
const version = readFileSync(new URL('../../.npm-version', import.meta.url), 'utf8').trim();
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'npm-cli-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, data) => writeFileSync(join(root, path), JSON.stringify(data));
  write('package.json', { name: 'npm', version, bundleDependencies: ['example'] });
  mkdirSync(join(root, 'node_modules/example'), { recursive: true });
  write('node_modules/example/package.json', { name: 'example', version: '1.0.0' });
  const node = { errors: [], edgesOut: new Map() };
  const tree = { package: { name: 'npm', version }, inventory: new Map([['node_modules/example', node]]) };
  const calls = [];
  const engines = {
    Arborist: class {
      constructor(options) { calls.push(['constructor', options]); }
      async loadActual(options) { calls.push(['loadActual', options]); return tree; }
    },
    AuditReport: { async load(actual, options) {
      assert.equal(actual, tree);
      calls.push(['audit', options]);
      return { toJSON: () => report() };
    } },
  };
  return { root, write, tree, engines, calls, node };
}
test('CLI arguments are explicit and unknown options fail closed', () => {
  assert.deepEqual(parseArgs([]), {});
  assert.equal(parseArgs(['--npm-root', '/tmp/npm']).npmRoot, '/tmp/npm');
  for (const args of [['--npm-root'], ['--npm-root', '--bad'], ['--other']]) {
    assert.throws(() => parseArgs(args), /Usage/);
  }
});
test('default discovery resolves an installed npm CLI root', () => {
  assert.equal(JSON.parse(readFileSync(join(discoverNpmRoot(), 'package.json'))).name, 'npm');
});
test('uses npm root, forceActual API and AuditReport.load instead of virtual or ideal tree', async t => {
  const f = fixture(t);
  assert.deepEqual(await auditInstalled({ npmRoot: f.root }, f.engines), report());
  assert.deepEqual(f.calls, [
    ['constructor', { path: f.root, omit: [], registry: 'https://registry.npmjs.org' }],
    ['loadActual', { forceActual: true }],
    ['audit', { path: f.root, omit: [], registry: 'https://registry.npmjs.org' }],
  ]);
});
test('missing npm, wrong identity and wrong pinned version fail closed', async t => {
  const f = fixture(t);
  await assert.rejects(auditInstalled({ npmRoot: join(f.root, 'missing') }, f.engines));
  for (const pkg of [{ name: 'other', version }, { name: 'npm', version: '0.0.0' }]) {
    f.write('package.json', pkg);
    await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /Expected npm CLI/);
  }
});
test('absent bundle declarations and physical bundles fail closed', async t => {
  const f = fixture(t);
  rmSync(join(f.root, 'node_modules/example/package.json'));
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /Missing npm bundled/);
  f.write('package.json', { name: 'npm', version });
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /Missing npm bundle declarations/);
});
test('incomplete actual trees and missing transitives fail closed', async t => {
  const f = fixture(t);
  f.node.edgesOut.set('missing', { valid: false, optional: false });
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /Invalid or missing dependency/);
  f.tree.inventory.clear();
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /Incomplete npm CLI actual/);
});
test('registry rejection, error result and malformed report fail closed', async t => {
  const f = fixture(t);
  f.engines.AuditReport.load = async () => { throw new Error('registry unavailable'); };
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /registry unavailable/);
  f.engines.AuditReport.load = async () => ({ error: new Error('registry unavailable') });
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /registry request failed/);
  f.engines.AuditReport.load = async () => ({ toJSON: () => ({}) });
  await assert.rejects(auditInstalled({ npmRoot: f.root }, f.engines), /invalid report/);
});
test('inconsistent vulnerability totals fail closed', () => {
  assert.throws(() => auditExitCode(report({ total: 1 })), /invalid report/);
});
test('unpublished npm development dependencies do not invalidate installed CLI', async t => {
  const f = fixture(t);
  f.node.edgesOut.set('dev-only', { valid: false, optional: false, dev: true });
  assert.deepEqual(await auditInstalled({ npmRoot: f.root }, f.engines), report());
});
