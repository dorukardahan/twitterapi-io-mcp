import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
// Deliberately dependency-free structural checks, not a general YAML parser.
// Job/field boundaries are anchored to indentation so another job cannot satisfy a gate.
function jobs(source) {
  const entries = [...source.matchAll(/^  ([\w-]+):\n/gm)];
  const start = source.indexOf('\njobs:\n');
  return Object.fromEntries(entries.filter(m => m.index > start).map(m => {
    const next = entries.find(n => n.index > m.index);
    return [m[1], source.slice(m.index, next?.index ?? source.length)];
  }));
}
const job = jobs(workflow);
function field(body, key) {
  return body.match(new RegExp(`^    ${key}:([^\\n]*)(?:\\n((?:^      .*\\n|^\\n)*))?`, 'm'))?.[0] ?? '';
}
function permissions(body) {
  return Object.fromEntries([...field(body, 'permissions').matchAll(/^      ([\w-]+): (\w+)$/gm)].map(m => [m[1], m[2]]));
}
const sha = 'ref: ${{ github.sha }}';
const tag = 'ref: v${{ needs.release.outputs.new_release_version }}';

test('automatic main release and serialized, non-cancelling retries remain enabled', () => {
  assert.match(workflow, /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:/m);
  assert.match(workflow, /group: release-main\n  cancel-in-progress: false/);
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
  assert.deepEqual(Object.keys(job), ['validate', 'release', 'prepare', 'publish-npm', 'notify', 'publish-registry']);
});

test('only the controller writes contents, and only the notifier writes issues', () => {
  for (const [name, body] of Object.entries(job)) {
    assert.equal(permissions(body).contents === 'write', name === 'release', name);
    assert.equal(permissions(body).issues === 'write', name === 'notify', name);
    assert.equal(permissions(body)['id-token'] === 'write', ['publish-npm', 'publish-registry'].includes(name), name);
    assert.match(body, /runs-on: ubuntu-latest/, name);
    assert.doesNotMatch(body, /persist-credentials: true/, name);
  }
  assert.deepEqual(permissions(job.validate), { contents: 'read' });
  assert.deepEqual(permissions(job.prepare), { contents: 'read' });
  assert.deepEqual(permissions(job['publish-npm']), { contents: 'read', issues: 'read', 'id-token': 'write' });
  assert.deepEqual(permissions(job.notify), { issues: 'write' });
});

test('validation gates controller and both check out the triggering SHA', () => {
  for (const name of ['validate', 'release']) {
    assert.ok(job[name].includes(sha), name);
    assert.match(job[name], /if: github.ref == 'refs\/heads\/main'/);
    assert.doesNotMatch(job[name], /ref: main/);
  }
  assert.match(field(job.release, 'needs'), /needs: validate/);
  assert.match(job.validate, /npm ci --include=dev --ignore-scripts/);
  assert.match(job.validate, /npm test/);
  assert.match(job.validate, /release-isolation.test.mjs/);
  assert.match(job.release, /node scripts\/release.mjs/);
  assert.doesNotMatch(job.release, /npm (?:ci|install|test|run|pack)|node --test|release.py prepare/);
});

test('preparation gates artifact publication and packages both exact-tag sources', () => {
  assert.match(field(job.prepare, 'needs'), /needs: release/);
  assert.match(field(job['publish-npm'], 'needs'), /needs: \[release, prepare\]/);
  for (const name of ['prepare', 'publish-npm']) {
    assert.ok(job[name].includes(tag), name);
    assert.match(job[name], /if: needs.release.outputs.new_release_published == 'true'/);
  }
  for (const pkg of ['twitterapi-io-mcp', 'twitterapi-docs-mcp']) {
    assert.ok(job.prepare.includes(`release.py prepare --package ${pkg}`));
  }
  assert.match(job.prepare, /test_guards.py/);
  assert.match(job.prepare, /recovery.test.mjs/);
  assert.match(job.prepare, /actions\/upload-artifact@v4/);
  assert.match(job.prepare, /if-no-files-found: error/);
  assert.ok(job.prepare.includes('artifact_id: ${{ steps.artifacts.outputs.artifact-id }}'));
  assert.ok(job['publish-npm'].includes('artifact-ids: ${{ needs.prepare.outputs.artifact_id }}'));
  assert.match(job['publish-npm'], /actions\/download-artifact@v4/);
  assert.match(job['publish-npm'], /merge-multiple: true/);
  assert.doesNotMatch(job['publish-npm'], /^          (?:run-id|github-token|repository):/m);
});

test('OIDC publisher runs no project install, pack or tests and checks both before uploading', () => {
  const publisher = job['publish-npm'];
  assert.doesNotMatch(publisher, /npm (?:ci|test|run|pack)|node --test|test_guards.py|release.py prepare/);
  const installs = publisher.split('\n').filter(l => /npm install/.test(l));
  assert.deepEqual(installs, ['        run: npm install -g "npm@$(cat .npm-version)" --ignore-scripts --no-audit']);
  assert.match(publisher, /install-gitleaks.sh/);
  const upload = publisher.indexOf('release.py publish');
  const recovery = publisher.indexOf('ownerApproved(comments, context.repo.owner, approval)');
  assert.ok(upload > recovery && recovery > 0);
  for (const pkg of ['twitterapi-io-mcp', 'twitterapi-docs-mcp']) {
    const verify = publisher.indexOf(`release.py verify --package ${pkg}`);
    assert.ok(verify > 0 && verify < recovery, pkg);
  }
  assert.match(publisher, /npm view "\$package@\$version" version/);
  assert.doesNotMatch(publisher, /issues\.(?:create|createComment|update)\(/);
});

test('separate notification runner handles preparation failures and approved successful recovery', () => {
  assert.match(field(job.notify, 'needs'), /needs: \[release, prepare, publish-npm\]/);
  assert.match(field(job.notify, 'if'), /always\(\)/);
  assert.match(job.notify, /if: needs.prepare.result == 'failure' \|\| needs.publish-npm.result == 'failure'/);
  assert.match(job.notify, /if: needs.publish-npm.result == 'success'/);
  assert.ok(job.notify.includes('RECOVERED_ISSUES: ${{ needs.publish-npm.outputs.recovered_issues }}'));
  assert.ok(job['publish-npm'].includes('recovered_issues: ${{ steps.recovery.outputs.issues }}'));
  assert.match(job.notify, /issues.createComment\(/);
  assert.match(job.notify, /issues.create\(/);
  assert.match(job.notify, /state: 'closed'/);
  assert.doesNotMatch(job.notify, /actions\/checkout|npm (?:ci|install|publish|pack|test)|release.py/);
  assert.match(field(job['publish-registry'], 'needs'), /needs: \[release, publish-npm\]/);
});

// upload-artifact preserves paths relative to their least common ancestor.
// Ensure the download root reconstructs exactly the paths consumed by the guard.
test('artifact transfer contains only package directories and preserves the guard layout', () => {
  const upload = job.prepare.slice(job.prepare.indexOf('uses: actions/upload-artifact@v4'));
  const paths = upload.match(/          path: \|\n((?:            .*\n)+)/)[1]
    .trim().split('\n').map(line => line.trim().replace('${{ runner.temp }}', '/runner-temp'));
  assert.deepEqual(paths, ['/runner-temp/main-package/', '/runner-temp/wrapper-package/']);
  const commonRoot = posix.dirname(paths[0].replace(/\/$/, ''));
  assert.equal(posix.dirname(paths[1].replace(/\/$/, '')), commonRoot);
  assert.ok(job['publish-npm'].includes('path: ${{ runner.temp }}'));
  for (const artifact of ['main-package', 'wrapper-package']) {
    const downloaded = posix.join('/runner-temp', posix.relative(commonRoot, paths.find(p => p.includes(artifact))), 'manifest.json');
    assert.equal(downloaded, `/runner-temp/${artifact}/manifest.json`);
    assert.ok(job['publish-npm'].includes(`--output "$RUNNER_TEMP/${artifact}"`));
  }
});

test('registry authentication failures do not print token response bodies', () => {
  const registry = job['publish-registry'];
  assert.doesNotMatch(registry, /cat "\$(?:OIDC|REGISTRY)_BODY_FILE"/);
  const mask = registry.indexOf('echo "::add-mask::$OIDC_TOKEN"');
  assert.ok(mask > registry.indexOf('OIDC_TOKEN="$(node'));
  assert.ok(mask < registry.indexOf('REGISTRY_STATUS='));
});
