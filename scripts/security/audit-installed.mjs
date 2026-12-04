import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function auditExitCode(report) {
  const counts = report?.metadata?.vulnerabilities;
  if (report?.error || !counts || !['info', 'low', 'moderate', 'high', 'critical', 'total']
    .every(key => Number.isSafeInteger(counts[key]) && counts[key] >= 0)) {
    throw new Error('Installed dependency audit failed or returned an invalid report');
  }
  return counts.high + counts.critical > 0 ? 1 : 0;
}

async function main() {
  // Use the repository-pinned npm's own audit engine. npm audit normally uses
  // the virtual lockfile tree; --package-lock=false builds an ideal tree, which
  // can also omit bundled dependencies. Neither is the installed tree.
  const require = createRequire(resolve('node_modules/npm/package.json'));
  const Arborist = require('@npmcli/arborist');
  const AuditReport = require(join(dirname(require.resolve('@npmcli/arborist')), 'audit-report.js'));
  const options = { path: process.cwd(), omit: [], registry: 'https://registry.npmjs.org' };
  const tree = await new Arborist(options).loadActual({ forceActual: true });
  // Fail closed on incomplete installs instead of reporting a clean empty tree.
  const npmNode = tree.inventory.get('node_modules/npm');
  const bundles = npmNode?.package.bundleDependencies;
  if (!Array.isArray(bundles) || !bundles.length ||
      bundles.some(name => !tree.inventory.get(`node_modules/npm/node_modules/${name}`))) {
    throw new Error('Missing npm bundled dependencies; run npm ci --include=dev first');
  }
  const report = await AuditReport.load(tree, options);
  if (report.error) throw new Error('Installed dependency audit registry request failed', { cause: report.error });
  const json = report.toJSON();
  process.exitCode = auditExitCode(json);
  console.log(JSON.stringify(json, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
