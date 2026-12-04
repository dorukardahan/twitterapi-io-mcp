import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('./semantic-release.sh', import.meta.url));
function runRelease(log, status) {
  const dir = mkdtempSync(join(tmpdir(), 'release-control-'));
  try {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    writeFileSync(join(dir, 'npx'), '#!/usr/bin/env bash\nprintf "%s\\n" "$TEST_LOG"\nexit "$TEST_STATUS"\n', { mode: 0o755 });
    const result = spawnSync('bash', [script], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output, TEST_LOG: log, TEST_STATUS: String(status) },
    });
    return { ...result, outputs: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('failed release keeps diagnostics and original exit code', () => {
  const result = runRelease('plugin failed', 42);
  assert.equal(result.status, 42);
  assert.match(result.stdout, /plugin failed/);
  assert.equal(result.outputs, '');
});
test('failure after a success-looking log never enables upload', () => {
  const result = runRelease('Published release 1.8.0 on default channel\nplugin failed', 1);
  assert.equal(result.status, 1);
  assert.equal(result.outputs, '');
});
test('successful no-release run explicitly skips upload', () => {
  const result = runRelease('There are no relevant changes', 0);
  assert.equal(result.status, 0);
  assert.equal(result.outputs, 'new_release_published=false\n');
});
test('successful stable release exports the version', () => {
  const result = runRelease('[semantic-release] Published release 1.8.0 on default channel', 0);
  assert.equal(result.status, 0);
  assert.equal(result.outputs, 'new_release_published=true\nnew_release_version=1.8.0\n');
});
test('unrecognized release text cannot produce a partial version', () => {
  const result = runRelease('Published release 1.8.0-beta.1 on beta channel', 0);
  assert.equal(result.status, 0);
  assert.equal(result.outputs, 'new_release_published=false\n');
});
