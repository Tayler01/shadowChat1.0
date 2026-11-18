# Build40 native security checkpoint — November 18, 2026

This section supersedes the historical version statements below. The isolated
native dependency repair keeps Expo57, React Native0.86 and all app behavior.
`node-forge` is overridden to upstream1.4.3. Its RSA source remains byte-identical
to reviewed1.4.2 (`6632e195...95a87f`), preserving the malformed DigestInfo and PEM
regressions. The new Ed25519 test verifies honest keys and rejects a forged
identity-key signature. Upstream1.4.3 also fixes TLS/HTTP/name-constraint issues:
https://github.com/digitalbazaar/forge/blob/v1.4.3/CHANGELOG.md

Picomatch has **no published fixed release** for GHSA-fc5q-39xc-vjpf as of this
checkpoint; registry latest is4.0.7 and4.0.8 is absent. Original package names,
versions2.3.2/4.0.5 and lockfile provenance are preserved. The install hook applies
a reviewed local parser backport only to exact known original source hashes;
verification rejects missing, unexpected, changed or unpatched instances across
the complete installed/locked package inventory. See the complete hashes in
`scripts/apply-picomatch-security.cjs`.

The backport marks repeated extglobs containing unescaped wildcard stars as
risky and reuses the existing upstream literal-pattern fallback. It scans in
linear time, honors quoted/escaped/class stars and `nobracket`, and prevents
`maxExtglobRecursion:false` from disabling the existing nested-extglob fence.
Unsafe patterns deliberately lose wildcard interpretation; this is a restricted
glob-parser compatibility contract, not a claim that every valid glob or arbitrary
caller-supplied `toRegex`/`compileRe` regex is safe. Ordinary native path patterns,
quotes, escapes, classes and known safe nesting retain tested matching behavior.

Advisory/source: https://github.com/advisories/GHSA-fc5q-39xc-vjpf and
https://github.com/micromatch/picomatch/blob/4.0.7/lib/parse.js . Bounded isolated
before/after parser checks reproduce catastrophic cases, including default
options, on both installed versions; patched variants finish. Differential
proof covers169 pattern/option cases and16 subjects per version through the
matcher and parse/makeRe/compileRe paths; nested safety optimization under the old
opt-out intentionally changes regex source. Persistent regression tests exercise
all installed copies, dangerous-option cases and actual native matching patterns.

`npm audit --omit=dev` still reports the picomatch advisory and its24 affected
dependency nodes. **Raw audit is not zero.** `audit:release` reports
`passed-with-verified-source-backport` only after exact patched source checks,
bounded regression tests and a narrow classification proving every raw advisory
node belongs to that one reviewed dependency closure. Any other/new advisory,
version, missing copy or source-hash drift fails the release gate. This is an
explicit source mitigation, not an advisory suppression or renamed package.

## Historical native tooling security notes

# Native build tooling security

Reviewed October 23, 2026. These controls apply to clean local, CI and EAS
installs; no package versions or audit findings are disguised.

## RSA verification

`node-forge` 1.4.0 is the latest published version and has no released fix for
[GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv).
The Expo CLI and its code-signing helper depend on it. Treating it as tooling
alone would not protect the build pipeline.

The install hook applies only the nested DigestAlgorithm element-count guard
from [upstream PR 1152](https://github.com/digitalbazaar/forge/pull/1152/files)
to the exact 1.4.0 `lib/rsa.js`. The outer structure already had a count check;
the added check requires the nested algorithm to contain only its OID and an
optional NULL. No cryptographic algorithms or key handling are replaced.

SHA-256 of UTF-8/LF `lib/rsa.js`:

- Original: `fd4740238145ec26470eb3f06a627c72039538ce1307dbdce40521f94dfd0a50`
- Patched: `c9b1e3799e230528b6d6815c1f6cd3c6058b9d45975264b55d995abb976589af`

The installed package retains its upstream copyright and BSD-3-Clause/GPL-2.0
dual-license files; this repository does not redistribute a renamed package.
The hook fails if the package version, source hash or patch location changes.
Tests verify valid signatures and rejection of nested garbage with and without
NULL parameters using synthetic keys, never signing credentials.

`npm run audit:release` runs those tests, verifies the installed patch, obtains
a fresh production npm audit and fails for every other advisory. It permits
only this exact advisory on this one patched installation and its dependency
ancestors. The raw four high-severity audit rows remain visible. Remove this
exception and backport after an upstream fixed release is adopted.

## Schema validation

Expo CLI alone uses a pinned Zod 4.6.7 override for
[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
The supported Expo 57 line remains in place. Tests execute both actual CLI
schema consumers, reject invalid commands and verify bounded rejection of an
oversized constrained array. Export, doctor and native TypeScript checks are
also required after changing this override.
