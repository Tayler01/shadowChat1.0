import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { zipFunctions } from '@netlify/zip-it-and-ship-it'

assert.equal(process.platform, 'linux')
assert.equal(process.arch, 'x64')
const destination = path.resolve('output/full-web-functions')
await mkdir(destination, { recursive: true })
await zipFunctions(path.resolve('netlify/functions'), destination, {
  basePath: process.cwd(),
  config: { '*': { nodeBundler: 'esbuild', externalNodeModules: ['sharp', 'semver'], nodeVersion: '24' } },
  manifest: path.join(destination, 'manifest.json'),
})
