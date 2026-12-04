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

## Dependency visibility and release exit status

Security Audit runs on pushes, pull requests, daily schedule and manual dispatch.
Separate matrix jobs report runtime audit and the full installed dependency audit;
a failure in one does not cancel the other. Both fail at high severity. The full
scan includes dev tools and npm's bundled dependencies, using the npm version
pinned by package.json overrides. It installs the lockfile with scripts disabled.

Run `node scripts/security/audit-installed.mjs` after `npm ci --include=dev`.
The script uses the pinned npm's internal Arborist and AuditReport APIs and forces
an actual filesystem scan. Ordinary npm audit uses a virtual lockfile tree;
`--package-lock=false` builds an ideal tree and is not sufficient either. Missing
bundles, registry errors and incompatible report formats fail closed. When bumping
npm, verify that this internal API still works and reports bundled packages.
Existing upstream vulnerabilities are reported, not suppressed or fixed by this
change. This independent visibility job does not add a release approval gate or
change the main-push release trigger.

`semantic-release.sh` preserves logs and the original nonzero exit status before
writing any publish outputs. A successful no-release run explicitly skips upload.
Test without publishing:
`node --test scripts/security/semantic-release.test.mjs scripts/security/audit-installed.test.mjs`.
