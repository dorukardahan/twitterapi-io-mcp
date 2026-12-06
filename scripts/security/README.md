# Release and secret controls

`release.py` is the only upload entry. Local execution is prepare-only.
It clones a clean, fixed commit, verifies the repository identity, compares the
real package against an exact file allowlist, scans content, and records a digest.
CI uploads that exact checked artifact, never a new pack. Scanner errors fail closed.

Automatic npm releases for the two TwitterAPI packages retain their main push
trigger and do not need per-version owner approval. Gate failure stops upload and
opens an owner notification. Never bypass a blocked gate; owner review is required.
Manual npm and ClawHub uploads run only in the `owner-approved-release` environment;
configure a required owner reviewer before enabling the workflow. The artifact
manifest is prepared before approval. The environment marker is not itself an
authorization boundary: GitHub environment protection and credential separation are.

Use `python3 scripts/security/release.py prepare --package PACKAGE --output OUTSIDE_CHECKOUT`
(add `--clawhub-root PATH` for ClawHub). Review manifest.json and its digest.
Do not run npm/clawhub publish directly. Do not publish from a workspace.

`secret_guard.py staged` scans full staged blobs, not unstaged worktree content.
`secret_guard.py message FILE` scans commit messages. `test_guards.py` generates
synthetic fixtures at runtime; never use real credentials in tests.

The scanner is Gitleaks 8.30.1 from its official release, with a pinned SHA-256
and official checksum comparison. Only filenames, line numbers and rule IDs are
reported. Do not store password/key/token/private-key/seed values in memory,
notes, reports or commits (including temporary or chat-supplied credentials).
Use a secret-store reference. Stop on suspected leaks; do not test or rotate them.

Hooks are bypassable and pattern detectors cannot identify every arbitrary
password. These controls do not claim universal secret detection or enforce
branch protection. No branch protection is needed for daily main pushes.

## Automatic release recovery
An open `Release blocked: package safety check` issue is a recovery latch.
After both checks pass, the workflow summary gives an `approve-release` command
bound to the source commit and both tarball SHA-256 digests. The repository owner
must post that exact comment on each open blocking issue before a retry can upload.
Normal automatic releases have no such issue and require no per-version approval.
Do not close blocking issues to bypass review; successful approved upload closes them.

## Dependency visibility

Security Audit runs on pushes, pull requests, daily schedule and manual dispatch.
Separate jobs scan runtime dependencies, all project dependencies, and the npm CLI
itself. Every audit fails at high severity; a failed scan is never a clean result.
Project installation uses the committed lockfile with scripts disabled.

Semantic-release and its plugins have been removed from the project. This removes
their dependency graph; it does not patch the npm CLI used to install and publish.
The CLI is pinned independently in `.npm-version`. Its bundled dependencies can
still have upstream advisories even when the project audit is clean. The toolchain
job remains visibly failing for high findings; there are no advisory suppressions.
This independent audit is not a new approval gate for automatic releases.

`node scripts/security/audit-installed.mjs` audits the actual installed npm CLI
resolved from PATH. Use `--npm-root /path/to/npm` for an isolated installation.
The identity/version must match the pin. The script uses npm's internal Arborist
and AuditReport APIs with `loadActual({ forceActual: true })`; lockfile/ideal-tree
audits can omit bundles. Missing bundles/transitive dependencies, registry errors,
and malformed reports fail closed. When upgrading npm, verify the internal API
and actual bundled package coverage again.

## Dependency-free automatic releases

`scripts/release.mjs` replaces semantic-release using Node built-ins, Git, and the
GitHub CLI already provided by Actions. Main pushes remain automatic. Conventional
`fix`/`perf` commits bump patch, `feat` bumps minor, and `!` or a `BREAKING CHANGE:`
footer bumps major. New releases synchronize root package/lockfile, server.json,
and the legacy wrapper's version and exact dependency on the main package.
The changelog is generated from release-relevant commit subjects.

The controller scans staged release content and its commit message, then pushes
the release commit and tag atomically without force. Workflow concurrency prevents
parallel releases; a stale checkout does not publish. Outputs enabling downstream
publication are written only after the GitHub release succeeds. Retrying a tagged
release re-enters the existing artifact and recovery gates. A new release's wrapper
must not continue pointing to a historical main-package version.

The checked npm upload path remains `release.py`; manifests, content scans, exact
artifact verification, OIDC publishing and recovery approvals are unchanged.
The controller must not be used for local publication. Test offline without any
remote writes:

```sh
npm test
node --test scripts/security/auto-release.test.mjs scripts/security/audit-installed.test.mjs scripts/security/recovery.test.mjs
python3 scripts/security/test_guards.py
```

## npm toolchain mitigation

Use the exact upstream npm version in `.npm-version`; do not force incompatible
major overrides into npm's private bundled dependency tree. An upstream CLI upgrade
can reduce affected dependents without fixing the underlying advisories. Compare
actual installed trees, not only the top-level npm version or advisory totals.

Release installs disable lifecycle scripts; tests and the guarded prepublish check
still run explicitly. Release job permissions are scoped: version/tag creation gets
contents write after read-only validation. Package preparation runs on a separate
read-only runner; npm upload gets contents read, issues read and OIDC. Issue
notifications use a separate issues-write job, and registry upload gets contents
read and OIDC. Audit checkouts do not persist Git credentials.
Jobs have time limits to bound hangs. None of these measures patches archive
extraction vulnerabilities or makes a malicious tarball safe; lockfile integrity
also does not establish that the originally locked package is benign.

For upstream follow-up, inspect the npm CLI release notes and actual bundled
versions against the current advisory ranges, including:
- https://github.com/npm/cli/releases
- https://github.com/advisories/GHSA-mhqm-9wj8-w7r4 (tar symlink containment)
- https://github.com/advisories/GHSA-7c32-79xj-j3jp (tar resource exhaustion)
- https://github.com/advisories/GHSA-c6wh-w8c3-cv3g (glob ignore handling)
- https://github.com/advisories/GHSA-c859-jr93-m5j4 (minimatch escaping)

The daily toolchain audit remains enabled and fails on high findings. Successful
project audits and publication are not evidence that the CLI is vulnerability-free.

## Isolated release jobs

Dependency installation, application tests and package preparation execute without
OIDC or repository write permissions. The release controller runs only dependency-free
code after validation of the triggering commit. Its exact checkout and freshness check
prevent releasing an unvalidated newer main commit.

The npm publisher receives same-run checked artifacts on a fresh runner. It does not
install project dependencies, pack source, or run project lifecycle scripts. Both
artifacts are verified before either upload, then each upload rechecks its artifact.
Commit, identity, exact allowlist, digest and secret checks remain mandatory. Recovery
still requires an owner comment bound to the exact commit and both digests. Preparation
or publication failure is reported by the separate issue-management job.

The official pinned npm CLI bootstrap still occurs in the publisher. This leaves an
upstream toolchain extraction surface; isolation is not a claim that npm is patched.
The Python package verifier limits compressed size and total declared extracted size
to 64 MiB, individual members to 32 MiB and members to 1,000. These bounds protect
our artifact verification, not npm dependency extraction, and are not a general
sandbox or an absolute memory/CPU bound for every malformed archive header.
