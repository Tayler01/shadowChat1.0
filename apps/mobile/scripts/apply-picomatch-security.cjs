'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const project = path.resolve(__dirname, '..');
const advisory = 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf';
const reviewed = {
  '2.3.2': { before: '3a91656f440069aa8f8e15c9d695b9f6b2209df1eab2be8127c72cbcca45ff5f', after: '0933d31d5514fc41c781b94169b2f1a1870b92250fc7639e7fe81580ee9d3b7a' },
  '4.0.5': { before: '73211a8ba85ce257b827abd8960e52c9750385b3fd18e8ef1080b114d774eb23', after: '3d0349182902d1f4f4fd0f8b8839aea54078eb4eaebc315f05668704c4abae58' },
};
const guard = String.raw`  // GHSA-fc5q-39xc-vjpf: a globstar within a repeated branch nests
  // an unbounded quantifier. Reuse the existing risky-pattern literal fallback.
  // This guard cannot be disabled with maxExtglobRecursion:false.
  {
    let inClass = false, quoted = false;
    const lastClassClose = body.lastIndexOf(']');
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '\\') { i++; continue; }
      if (inClass) { if (body[i] === ']') inClass = false; continue; }
      if (body[i] === '"') { quoted = !quoted; continue; }
      if (quoted) continue;
      if (options.nobracket !== true && body[i] === '[' && i < lastClassClose) { inClass = true; continue; }
      if (body[i] === '*' && body[i + 1] !== '(') return { risky: true };
    }
  }

`;
const hash = source => crypto.createHash('sha256').update(source).digest('hex');
function inventory() {
  const found = [];
  function modules(directory) {
    if (!fs.existsSync(directory)) return;
    for (const name of fs.readdirSync(directory)) {
      if (name.startsWith('.')) continue;
      const entry = path.join(directory, name);
      if (name.startsWith('@')) {
        for (const child of fs.readdirSync(entry)) inspect(path.join(entry, child));
      } else inspect(entry);
    }
  }
  function inspect(directory) {
    const metadata = path.join(directory, 'package.json');
    if (!fs.existsSync(metadata)) return;
    const pkg = JSON.parse(fs.readFileSync(metadata));
    if (pkg.name === 'picomatch') found.push({ directory, version: pkg.version });
    modules(path.join(directory, 'node_modules'));
  }
  modules(path.join(project, 'node_modules'));
  return found.sort((a, b) => a.directory.localeCompare(b.directory));
}
function verifyOrApply({ apply = false } = {}) {
  const lock = JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json')));
  const expected = Object.keys(lock.packages).filter(name => name.endsWith('node_modules/picomatch')).sort();
  const installed = inventory();
  assert(expected.length > 0);
  assert.deepEqual(installed.map(row => path.relative(project, row.directory).replace(/\\/g, '/')).sort(), expected,
    'Every installed/locked picomatch must be reviewed; missing or unexpected instance.');
  return installed.map(({ directory, version }) => {
    const relative = path.relative(project, directory).replace(/\\/g, '/');
    assert.equal(lock.packages[relative].version, version);
    assert(reviewed[version], 'Unreviewed picomatch version; refresh source comparison and regressions.');
    const file = path.join(directory, 'lib/parse.js');
    let source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    if (apply && hash(source) === reviewed[version].before) {
      const needle = 'const analyzeRepeatedExtglob = (body, options) => {\n';
      const bypass = '  if (options.maxExtglobRecursion === false) {\n    return { risky: false };\n  }\n\n';
      assert.equal(source.split(needle).length, 2); assert.equal(source.split(bypass).length, 2);
      source = source.replace(needle, needle + guard).replace(bypass, '');
      assert.equal(hash(source), reviewed[version].after, 'Backport differs from the reviewed patch.');
      fs.writeFileSync(file, source);
    }
    assert.equal(hash(source), reviewed[version].after, 'Picomatch backport absent or source changed.');
    return { path: relative, name: 'picomatch', version, upstreamSha256: reviewed[version].before,
      patchedSha256: reviewed[version].after, advisory, originalIdentityPreserved: true };
  });
}
function classifyAudit(report) {
  const patches = verifyOrApply();
  const vulnerabilities = report.vulnerabilities || {};
  const covered = new Set();
  for (const [name, row] of Object.entries(vulnerabilities)) {
    assert(Array.isArray(row.via) && row.via.length > 0);
    for (const item of row.via) {
      if (typeof item === 'string') assert(Object.hasOwn(vulnerabilities, item), 'Unresolved advisory dependency.');
      else {
        assert(name === 'picomatch' && item.name === 'picomatch' && item.url === advisory && item.range === '<=4.0.7',
          'Unmitigated or additional advisory; release remains blocked.');
        covered.add(name);
      }
    }
  }
  // npm includes cyclic dependency effects (for example Metro <-> metro-config).
  // Every reported node must reach the exact reviewed direct advisory; an
  // unrelated cycle cannot make itself eligible without such a path.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, row] of Object.entries(vulnerabilities)) {
      if (!covered.has(name) && row.via.some(item => typeof item === 'string' && covered.has(item))) {
        covered.add(name); changed = true;
      }
    }
  }
  assert.equal(covered.size, Object.keys(vulnerabilities).length, 'Unrooted advisory effect; release remains blocked.');
  return { advisory, patches, rawAffectedPackages: Object.keys(vulnerabilities).sort(),
    sourceBackportVerified: true, unmitigatedAdvisories: [] };
}
module.exports = { verifyOrApply, classifyAudit };
if (require.main === module) console.log(JSON.stringify(verifyOrApply({ apply: !process.argv.includes('--check') })));
