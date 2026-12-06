#!/usr/bin/env node
// No npm release dependencies. Git/gh are invoked with argv, never a shell.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function command(bin, args, options = {}) {
  const result = spawnSync(bin, args, { encoding: 'utf8', ...options });
  if (result.error || result.status !== 0) {
    // Do not echo commit text, credentials, or scanner matches on failure.
    throw new Error(`${bin} failed (exit ${result.status ?? 'spawn error'})`);
  }
  return result.stdout.trim();
}

export function releaseType(messages) {
  let rank = 0;
  for (const message of messages) {
    const header = message.split('\n')[0];
    if (/^[a-zA-Z]+(?:\([^\r\n]+\))?!: /.test(header) || /^BREAKING[ -]CHANGE: /m.test(message)) rank = 3;
    else if (/^feat(?:\([^\r\n]+\))?: /.test(header)) rank = Math.max(rank, 2);
    else if (/^(fix|perf)(?:\([^\r\n]+\))?: /.test(header)) rank = Math.max(rank, 1);
  }
  return [null, 'patch', 'minor', 'major'][rank];
}

export function bump(version, type) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error('Expected stable version');
  const parts = version.split('.').map(Number);
  const index = { major: 0, minor: 1, patch: 2 }[type];
  parts[index]++;
  for (let i = index + 1; i < 3; i++) parts[i] = 0;
  return parts.join('.');
}

export function requireCI(env = process.env) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== 'dorukardahan/twitterapi-io-mcp' || env.GITHUB_REF !== 'refs/heads/main') {
    throw new Error('Release mutation is restricted to the configured main-branch CI');
  }
}

export function runRelease({ cwd = process.cwd(), run = command, output = process.env.GITHUB_OUTPUT } = {}) {
  const exec = (bin, args, extra = {}) => run(bin, args, { cwd, ...extra });
  const git = (...args) => exec('git', args);
  const json = file => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
  const save = (file, value) => writeFileSync(join(cwd, file), JSON.stringify(value, null, 2) + '\n');
  const finish = version => {
    if (output) appendFileSync(output, version
      ? `new_release_published=true\nnew_release_version=${version}\n`
      : 'new_release_published=false\n');
    return version || null;
  };
  if (git('status', '--porcelain', '--untracked-files=all')) throw new Error('Release requires a clean checkout');
  git('fetch', 'origin', 'main', '--tags');
  const head = git('rev-parse', 'HEAD');
  if (head !== git('rev-parse', 'refs/remotes/origin/main')) {
    console.log('Stale checkout: a newer main run owns the release.');
    return finish();
  }
  const tags = git('tag', '--merged', 'HEAD', '--sort=-version:refname').split('\n').filter(t => /^v\d+\.\d+\.\d+$/.test(t));
  const latest = tags[0];
  const pkg = json('package.json');
  const messages = git('log', '--format=%B%x00', latest ? `${latest}..HEAD` : 'HEAD').split('\0').map(m => m.trim()).filter(Boolean);
  const type = releaseType(messages);
  let version;
  let notes;
  if (!type) {
    // Retry the last controller-created release even after subsequent docs/chore
    // commits. Legacy tags lack the controller/npm pin and must not enter this flow.
    if (!latest || !git('ls-tree', latest, '--', 'scripts/release.mjs') || !git('ls-tree', latest, '--', '.npm-version')) return finish();
    version = latest.slice(1);
    const tagged = file => JSON.parse(git('show', `${latest}:${file}`));
    const main = tagged('package.json');
    const lock = tagged('package-lock.json');
    const server = tagged('server.json');
    const wrapper = tagged('packages/twitterapi-docs-mcp/package.json');
    const entries = server.packages.filter(p => p.registryType === 'npm' && p.identifier === main.name);
    if (main.version !== version || lock.version !== version || lock.packages[''].version !== version ||
        server.version !== version || !entries.length || entries.some(p => p.version !== version) ||
        wrapper.version !== version || wrapper.dependencies[main.name] !== version) throw new Error('Tagged release versions are incoherent');
    const changelog = git('show', `${latest}:CHANGELOG.md`);
    const sections = changelog.split(/(?=^## )/m);
    notes = sections.find(section => section.startsWith(`## ${version}\n`));
    if (!notes) throw new Error('Tagged release changelog section missing');
  } else {
    // package.json can legitimately be ahead of historical tags after migration.
    const base = [pkg.version, latest?.slice(1)].filter(Boolean).sort((a, b) => {
      const x = a.split('.').map(Number), y = b.split('.').map(Number);
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    }).at(-1);
    version = bump(base, type);
    const tag = `v${version}`;
    if (git('tag', '--list', tag)) throw new Error('Version tag already exists outside release head');
    const relevant = messages.filter(m => releaseType([m]));
    // Plain text, never executable; secret-scanned with the staged changelog.
    notes = `## ${version}\n\n` + relevant.map(m => `- ${m.split('\n')[0]}`).join('\n') + '\n';
    const lock = json('package-lock.json');
    const server = json('server.json');
    const wrapper = json('packages/twitterapi-docs-mcp/package.json');
    const entries = (server.packages || []).filter(p => p.identifier === pkg.name && p.registryType === 'npm');
    if (!entries.length) throw new Error('Server manifest missing matching npm package');
    pkg.version = lock.version = lock.packages[''].version = server.version = version;
    for (const entry of entries) entry.version = version;
    wrapper.version = version;
    wrapper.dependencies[pkg.name] = version;
    save('package.json', pkg);
    save('package-lock.json', lock);
    save('server.json', server);
    save('packages/twitterapi-docs-mcp/package.json', wrapper);
    const changelog = join(cwd, 'CHANGELOG.md');
    writeFileSync(changelog, notes + '\n' + readFileSync(changelog, 'utf8'));
    git('add', '--', 'package.json', 'package-lock.json', 'server.json', 'packages/twitterapi-docs-mcp/package.json', 'CHANGELOG.md');
    const temp = mkdtempSync(join(tmpdir(), 'release-message-'));
    try {
      const message = join(temp, 'message.txt');
      writeFileSync(message, `chore(release): ${version} [skip ci]\n`);
      exec('python3', ['scripts/security/secret_guard.py', 'staged']);
      exec('python3', ['scripts/security/secret_guard.py', 'message', message]);
      console.log(git('diff', '--cached', '--no-ext-diff'));
      git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '--file', message);
    } finally { rmSync(temp, { recursive: true, force: true }); }
    if (git('status', '--porcelain', '--untracked-files=all')) throw new Error('Release commit left dirty checkout');
    git('tag', tag);
    // No force: branch races fail atomically without leaving an orphan remote tag.
    git('push', '--atomic', 'origin', 'HEAD:refs/heads/main', `refs/tags/${tag}`);
  }
  const tag = `v${version}`;
  const releases = exec('gh', ['api', '--paginate', 'repos/{owner}/{repo}/releases', '--jq', '.[].tag_name']).split('\n');
  if (!releases.includes(tag)) {
    const temp = mkdtempSync(join(tmpdir(), 'release-notes-'));
    try {
      const file = join(temp, 'notes.md');
      writeFileSync(file, notes);
      // Retry content is already committed, but still scan it before publishing.
      exec('python3', ['scripts/security/secret_guard.py', 'scan', temp]);
      exec('gh', ['release', 'create', tag, '--verify-tag', '--title', tag, '--notes-file', file]);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }
  return finish(version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { requireCI(); runRelease(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
