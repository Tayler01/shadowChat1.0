const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const test = require('node:test');
const forge = require('node-forge');
const { verifyOrApply } = require('../scripts/apply-tooling-security.cjs');
const expoRequire = createRequire(require.resolve('expo/package.json'));
const cliPath = path.dirname(expoRequire.resolve('@expo/cli/package.json'));
const cliRequire = createRequire(path.join(cliPath, 'package.json'));

test('the installed forge matches the reviewed upstream security release', () => {
  assert.equal(verifyOrApply().version, '1.4.3');
  assert.equal(verifyOrApply().upstreamFixed, true);
});

test('RSA valid signatures work while nested algorithm garbage is rejected', () => {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 3 });
  const digest = forge.md.sha256.create().update('Synthetic release-security verification');
  const bytes = digest.digest().getBytes();
  assert.equal(keys.publicKey.verify(bytes, keys.privateKey.sign(digest)), true);
  const asn1 = forge.asn1;
  const node = (type, constructed, value) => asn1.create(asn1.Class.UNIVERSAL, type, constructed, value);
  for (const withNull of [false, true]) {
    const algorithm = [node(asn1.Type.OID, false, asn1.oidToDer(forge.oids.sha256).getBytes())];
    if (withNull) algorithm.push(node(asn1.Type.NULL, false, ''));
    algorithm.push(node(asn1.Type.OCTETSTRING, false, 'unconsumed garbage'));
    const info = node(asn1.Type.SEQUENCE, true, [node(asn1.Type.SEQUENCE, true, algorithm), node(asn1.Type.OCTETSTRING, false, bytes)]);
    const malformed = forge.pki.rsa.encrypt(asn1.toDer(info).getBytes(), keys.privateKey, 0x01);
    assert.throws(() => keys.publicKey.verify(bytes, malformed), /DigestInfo/);
  }
});

test('the installed Expo CLI validates plugin data and builds typed MCP commands', () => {
  assert.equal(cliRequire('zod/package.json').version, '4.6.7');
  const { PluginSchema, DevToolsPluginOutputSchema } = require(path.join(cliPath, 'build/src/start/server/devtools/DevToolsPlugin.schema.js'));
  const { createMCPDevToolsExtensionSchema } = require(path.join(cliPath, 'build/src/start/server/mcp/createMCPDevToolsExtensionSchema.js'));
  const { validate, ValidationError } = cliRequire('@expo/schema-utils');
  const plugin = { packageName: 'synthetic-plugin', packageRoot: '/synthetic', cliExtensions: {
    description: 'Release test', entryPoint: 'index.js', commands: [{ name: 'inspect', title: 'Inspect', environments: ['cli', 'mcp'], parameters: [{ name: 'count', type: 'number' }] }],
  } };
  validate(PluginSchema, plugin);
  const command = createMCPDevToolsExtensionSchema(plugin, cliRequire('zod').z);
  assert.equal(command.parse({ command: 'inspect', count: 2 }).count, 2);
  assert.equal(command.safeParse({ command: 'unknown' }).success, false);
  assert.equal(command.safeParse({ command: 'inspect', unexpected: true }).success, false);
  assert.throws(() => validate(PluginSchema, { ...plugin, packageName: '' }), ValidationError);
  validate(DevToolsPluginOutputSchema, [{ type: 'text', text: 'ok', level: 'info' }]);
});

test('oversized constrained collections reject before collecting per-item issues', () => {
  const { z } = cliRequire('zod');
  const result = z.array(z.string()).max(2).safeParse(new Array(100000).fill(42));
  assert.equal(result.success, false);
  assert.ok(result.error.issues.length <= 2);
});

test('PEM decoding preserves Buffer compatibility after the security update', () => {
  const encoded = forge.pem.encode({ type: 'PUBLIC KEY', body: 'synthetic-key' });
  assert.deepEqual(forge.pem.decode(Buffer.from(encoded)), forge.pem.decode(encoded));
});
