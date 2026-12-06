import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pinFile = fileURLToPath(new URL('../../.npm-version', import.meta.url));
const jsonFile = path => JSON.parse(readFileSync(path, 'utf8'));

export function auditExitCode(report) {
  const counts = report?.metadata?.vulnerabilities;
  const levels = ['info', 'low', 'moderate', 'high', 'critical'];
  if (report?.error || !counts || ![...levels, 'total']
    .every(key => Number.isSafeInteger(counts[key]) && counts[key] >= 0) ||
    levels.reduce((sum, key) => sum + counts[key], 0) !== counts.total) {
    throw new Error('Installed dependency audit failed or returned an invalid report');
  }
  return counts.high + counts.critical > 0 ? 1 : 0;
}

export function discoverNpmRoot() {
  // Resolve the executable symlink, not a project-local dependency or npm prefix.
  const executable = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
  return dirname(dirname(realpathSync(executable)));
}

export function parseArgs(args) {
  if (args.length === 0) return {};
  if (args.length === 2 && args[0] === '--npm-root' && args[1] && !args[1].startsWith('--')) {
    return { npmRoot: resolve(args[1]) };
  }
  throw new Error('Usage: node scripts/security/audit-installed.mjs [--npm-root PATH]');
}

export async function auditInstalled({ npmRoot = discoverNpmRoot() } = {}, engines) {
  const expectedVersion = readFileSync(pinFile, 'utf8').trim();
  if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) throw new Error('Invalid exact npm version pin');
  const root = realpathSync(npmRoot);
  const pkg = jsonFile(join(root, 'package.json'));
  if (pkg.name !== 'npm' || pkg.version !== expectedVersion) {
    throw new Error(`Expected npm CLI ${expectedVersion} at --npm-root`);
  }
  const bundles = pkg.bundleDependencies ?? pkg.bundledDependencies;
  if (!Array.isArray(bundles) || !bundles.length) throw new Error('Missing npm bundle declarations');
  for (const name of bundles) {
    if (typeof name !== 'string' || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name) || name === '.' || name === '..') {
      throw new Error('Invalid npm bundle declaration');
    }
    let bundled;
    try { bundled = jsonFile(join(root, 'node_modules', name, 'package.json')); } catch {
      throw new Error(`Missing npm bundled dependency: ${name}`);
    }
    if (bundled.name !== name || !bundled.version) throw new Error(`Invalid npm bundled dependency: ${name}`);
  }
  const require = createRequire(join(root, 'package.json'));
  const Arborist = engines?.Arborist ?? require('@npmcli/arborist');
  const AuditReport = engines?.AuditReport ?? require(join(dirname(require.resolve('@npmcli/arborist')), 'audit-report.js'));
  const options = { path: root, omit: [], registry: 'https://registry.npmjs.org' };
  const tree = await new Arborist(options).loadActual({ forceActual: true });
  if (tree.package?.name !== 'npm' || tree.package?.version !== expectedVersion ||
      bundles.some(name => !tree.inventory.get(`node_modules/${name}`))) {
    throw new Error('Incomplete npm CLI actual dependency tree');
  }
  // Missing transitive dependencies must not produce an apparently clean audit.
  for (const node of tree.inventory.values()) {
    if (node.errors?.length || [...node.edgesOut.values()].some(edge => !edge.valid && !edge.optional && !edge.dev)) {
      throw new Error('Invalid or missing dependency in npm CLI actual tree');
    }
  }
  const report = await AuditReport.load(tree, options);
  if (report.error) throw new Error('Installed dependency audit registry request failed', { cause: report.error });
  const json = report.toJSON();
  auditExitCode(json);
  return json;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  auditInstalled(parseArgs(process.argv.slice(2))).then(json => {
    console.log(JSON.stringify(json, null, 2));
    process.exitCode = auditExitCode(json);
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
