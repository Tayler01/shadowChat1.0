const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');

// Verify the published 1.6.0 artifact pinned by the native lockfile.
// Keep the install hook as a verification gate; do not modify upstream source.
const upstreamSha256 = '9c545324cacf7932b54c333787500da0d7710781c16c653626b906100197916f';
function verifyOrApply() {
  const metadata = require('node-forge/package.json');
  assert.equal(metadata.version, '1.6.0', 'Review the forge verification gate when the package changes.');
  const source = fs.readFileSync(require.resolve('node-forge/lib/rsa'), 'utf8').replace(/\r\n/g, '\n');
  const digest = crypto.createHash('sha256').update(source).digest('hex');
  assert.equal(digest, upstreamSha256, 'Installed forge source differs from the reviewed upstream release.');
  return { version: metadata.version, upstreamSha256: digest, advisory: 'GHSA-86w9-cpqp-85rv', upstreamFixed: true };
}
module.exports = { verifyOrApply };
if (require.main === module) console.log(JSON.stringify(verifyOrApply()));
