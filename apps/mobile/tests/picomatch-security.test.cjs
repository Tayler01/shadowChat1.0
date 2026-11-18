'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { verifyOrApply, classifyAudit } = require('../scripts/apply-picomatch-security.cjs');

test('every installed picomatch retains its identity and exact reviewed source backport', () => {
  const patches = verifyOrApply(); assert.equal(patches.length, 3);
  assert.deepEqual([...new Set(patches.map(row => row.version))].sort(), ['2.3.2', '4.0.5']);
});

test('actual glob parser paths finish adversarial repeated wildcards within a bounded process', () => {
  for (const row of verifyOrApply()) {
    const script = String.raw`
      const assert = require('node:assert/strict'), pm = require(process.argv[1]);
      for (const pattern of ['+(*)z','+(*a)b','*(*)z','*(*a)b','+(@(*))z','+(*(a))z','+(*a|b)c']) {
        for (const opts of [{},{maxExtglobRecursion:false},{capture:true},{contains:true},{fastpaths:false}]) {
          const input = 'a'.repeat(4096) + '!';
          assert.equal(pm(pattern,opts)(input),false);
          assert.equal(pm.isMatch(input,pattern,opts),false);
          assert.equal(pm.makeRe(pattern,opts).test(input),false);
          assert.equal(pm.compileRe(pm.parse(pattern,opts),opts).test(input),false);
        }
      }
      assert.equal(pm.makeRe('+([*])z',{nobracket:true}).test('[a]'.repeat(64)+'!'),false);
      console.log('bounded-parser-pass');`;
    const child = spawnSync(process.execPath, ['-e', script, path.resolve(__dirname, '..', row.path)], {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 5000, windowsHide: true,
    });
    assert.ifError(child.error); assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /bounded-parser-pass/);
  }
});

test('ordinary path matching and quoted, escaped or class stars retain their matching semantics', () => {
  for (const row of verifyOrApply()) {
    const pm = require(path.resolve(__dirname, '..', row.path));
    for (const opts of [{},{windows:true},{capture:true},{fastpaths:false},{maxExtglobRecursion:false}]) {
      assert.equal(pm.isMatch('src/app.tsx','**/*.{js,jsx,ts,tsx}',opts),true);
      assert.equal(pm.isMatch('native.ts','+(ios|android|native).{js,ts}',opts),true);
      assert.equal(pm.isMatch('***','+("*")',opts),true);
      assert.equal(pm.isMatch('*a*a','+("*a")',opts),true);
      assert.equal(pm.isMatch('***','+(\\*)',opts),true);
      assert.equal(pm.isMatch('***','+([*])',opts),true);
      assert.equal(pm.isMatch('aaaa.js','+(*(a)).js',opts),true);
    }
  }
});

test('audit gate rejects new advisories and admits only the exact source-mitigated dependency closure', () => {
  const advisory = { name: 'picomatch', url: 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf', range: '<=4.0.7' };
  assert.equal(classifyAudit({ vulnerabilities: { picomatch: { via: [advisory] }, metro: { via: ['picomatch'] } } }).sourceBackportVerified, true);
  assert.throws(() => classifyAudit({ vulnerabilities: { picomatch: { via: [{ ...advisory, url: 'https://github.com/advisories/UNKNOWN' }] } } }));
  assert.throws(() => classifyAudit({ vulnerabilities: { other: { via: [{ name: 'other', url: advisory.url, range: advisory.range }] } } }));
  assert.throws(() => classifyAudit({ vulnerabilities: { picomatch: { via: [advisory] }, other: { via: ['unresolved'] } } }));
  assert.equal(classifyAudit({ vulnerabilities: { picomatch: { via: [advisory] }, metro: { via: ['config', 'picomatch'] }, config: { via: ['metro'] } } }).sourceBackportVerified, true);
  assert.throws(() => classifyAudit({ vulnerabilities: { picomatch: { via: [advisory] }, a: { via: ['b'] }, b: { via: ['a'] } } }));
});
