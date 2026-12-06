import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command, releaseType, runRelease, requireCI } from '../release.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-fixture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'source'), remote = join(root, 'remote.git'), output = join(root, 'output');
  mkdirSync(cwd);
  const git = (...args) => command('git', args, { cwd });
  git('init', '--initial-branch=main');
  command('git', ['init', '--bare', remote]);
  git('config', 'user.name', 'Release Test');
  git('config', 'user.email', 'release@example.test');
  const write = (file, value) => writeFileSync(join(cwd, file), typeof value === 'string' ? value : JSON.stringify(value));
  mkdirSync(join(cwd, 'packages/twitterapi-docs-mcp'), { recursive: true });
  write('package.json', { name: 'twitterapi-io-mcp', version: '1.2.3' });
  write('package-lock.json', { version: '1.2.3', packages: { '': { version: '1.2.3' }, 'node_modules/example': { version: '9.0.0' } } });
  write('server.json', { version: '1.2.3', packages: [{ identifier: 'twitterapi-io-mcp', registryType: 'npm', version: '1.2.3' }] });
  write('packages/twitterapi-docs-mcp/package.json', { version: '1.0.19', dependencies: { 'twitterapi-io-mcp': '1.0.18' } });
  write('CHANGELOG.md', '# Changelog\n');
  git('add', '.'); git('commit', '-m', 'Initial'); git('tag', 'v1.2.3');
  git('remote', 'add', 'origin', remote); git('push', '-u', 'origin', 'main', '--tags');
  let count = 0;
  const commit = message => {
    mkdirSync(join(cwd, 'scripts'), { recursive: true });
    write('scripts/release.mjs', '// Controller fixture marker\n');
    write('.npm-version', '11.21.3\n');
    write('example.txt', String(count++)); git('add', '.'); git('commit', '-m', message); git('push', 'origin', 'main');
  };
  const calls = [];
  const published = new Set();
  let failure;
  const run = (bin, args, options) => {
    calls.push([bin, ...args]);
    if (failure?.(bin, args)) throw new Error('injected failure');
    if (bin === 'python3') return ''; // Scanner boundary: integration covered by guard tests.
    if (bin === 'gh') {
      if (args[0] === 'api') return [...published].join('\n');
      assert.deepEqual(args.slice(0, 2), ['release', 'create']);
      published.add(args[2]); return '';
    }
    return command(bin, args, options);
  };
  return { cwd, git, commit, calls, output, write, published, fail: fn => { failure = fn; },
    execute: () => runRelease({ cwd, run, output }),
    result: () => existsSync(output) ? readFileSync(output, 'utf8') : '',
    json: file => JSON.parse(readFileSync(join(cwd, file), 'utf8')) };
}

test('conventional commits select the highest bump', () => {
  for (const [message, type] of [
    ['docs: example', null], ['fix(api): bug', 'patch'], ['perf: faster', 'patch'],
    ['feat(api): new', 'minor'], ['feat!: incompatible', 'major'],
    ['refactor(core)!: incompatible', 'major'], ['chore: update\n\nBREAKING CHANGE: incompatible', 'major'],
    ['refactor: update\n\nBREAKING-CHANGE: incompatible', 'major'],
  ]) assert.equal(releaseType([message]), type);
  assert.equal(releaseType(['feat: new', 'fix: bug', 'chore!: break']), 'major');
});
test('no-release run leaves repository untouched and skips publishing', t => {
  const f = fixture(t); f.commit('docs: clarify usage'); const head = f.git('rev-parse', 'HEAD');
  assert.equal(f.execute(), null);
  assert.equal(f.result(), 'new_release_published=false\n');
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.calls.some(c => c[0] === 'gh'), false);
});
for (const [message, expected] of [['fix: bug', '1.2.4'], ['perf: speed', '1.2.4'], ['feat: new', '1.3.0'], ['feat!: break', '2.0.0'], ['chore: update\n\nBREAKING CHANGE: incompatible', '2.0.0']]) {
  test(`offline release: ${message.split('\n')[0]}`, t => {
    const f = fixture(t); f.commit(message);
    assert.equal(f.execute(), expected);
    assert.equal(f.json('package.json').version, expected);
    assert.equal(f.json('package-lock.json').packages[''].version, expected);
    assert.equal(f.json('package-lock.json').packages['node_modules/example'].version, '9.0.0');
    assert.equal(f.json('server.json').packages[0].version, expected);
    assert.equal(f.json('packages/twitterapi-docs-mcp/package.json').version, expected);
    assert.equal(f.json('packages/twitterapi-docs-mcp/package.json').dependencies['twitterapi-io-mcp'], expected);
    assert.equal(f.git('status', '--porcelain'), '');
    assert.equal(f.git('rev-parse', `v${expected}`), f.git('rev-parse', 'origin/main'));
    assert.ok(f.calls.findIndex(c => c[0] === 'python3' && c[2] === 'staged') < f.calls.findIndex(c => c.includes('commit')));
    assert.match(f.result(), /new_release_published=true/);
  });
}
test('commit messages are data, not shell code', t => {
  const f = fixture(t); f.commit('fix: $(touch PWNED) `touch PWNED2`');
  f.execute(); assert.equal(existsSync(join(f.cwd, 'PWNED')), false); assert.equal(existsSync(join(f.cwd, 'PWNED2')), false);
});
test('retry after GitHub failure reuses pushed tag and retries downstream publication', t => {
  const f = fixture(t); f.commit('fix: bug');
  f.fail((bin, args) => bin === 'gh' && args[0] === 'release');
  assert.throws(f.execute, /injected failure/); assert.equal(f.result(), '');
  const head = f.git('rev-parse', 'HEAD');
  f.fail(null); assert.equal(f.execute(), '1.2.4');
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  // Already-existing GitHub release must still emit upload outputs (npm may have failed).
  assert.equal(f.execute(), '1.2.4'); assert.equal(f.published.size, 1);
});
for (const boundary of ['scan', 'push', 'api']) {
  test(`${boundary} failure propagates and never enables upload`, t => {
    const f = fixture(t); f.commit('fix: bug');
    f.fail((bin, args) => boundary === 'scan' ? bin === 'python3' : boundary === 'push' ? bin === 'git' && args[0] === 'push' : bin === 'gh' && args[0] === 'api');
    assert.throws(f.execute, /injected failure/); assert.equal(f.result(), '');
    assert.equal(f.published.size, 0);
  });
}
test('dirty checkout is rejected', t => {
  const f = fixture(t); f.write('untracked', 'content');
  assert.throws(f.execute, /clean checkout/); assert.equal(f.result(), '');
});
test('stale main checkout safely skips without commits or uploads', t => {
  const f = fixture(t); const old = f.git('rev-parse', 'HEAD'); f.commit('fix: newer');
  f.git('checkout', '--detach', old);
  assert.equal(f.execute(), null); assert.equal(f.git('rev-parse', 'HEAD'), old);
  assert.equal(f.published.size, 0);
});

test('retry after non-release commits uses latest controller tag, not main metadata', t => {
  const f = fixture(t); f.commit('fix: bug');
  f.fail((bin, args) => bin === 'gh' && args[0] === 'release');
  assert.throws(f.execute, /injected failure/);
  f.fail(null); f.commit('docs: clarify');
  const head = f.git('rev-parse', 'HEAD');
  assert.equal(f.execute(), '1.2.4');
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  assert.equal(f.published.size, 1);
});
test('legacy tag at HEAD does not enter new-controller recovery', t => {
  const f = fixture(t); assert.equal(f.execute(), null);
  assert.equal(f.published.size, 0);
});

test('CLI release mutation requires exact main-branch CI identity', () => {
  const allowed = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'dorukardahan/twitterapi-io-mcp', GITHUB_REF: 'refs/heads/main' };
  assert.doesNotThrow(() => requireCI(allowed));
  assert.throws(() => requireCI({}), /restricted/);
  for (const key of Object.keys(allowed)) assert.throws(() => requireCI({ ...allowed, [key]: 'wrong' }), /restricted/);
});

test('missing server npm entry fails before any file or git mutation', t => {
  const f = fixture(t);
  f.write('server.json', { version: '1.2.3', packages: [] });
  f.commit('fix: update');
  const head = f.git('rev-parse', 'HEAD');
  assert.throws(f.execute, /missing matching npm package/);
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  assert.equal(f.result(), '');
});
