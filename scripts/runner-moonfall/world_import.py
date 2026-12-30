"""Expand Tripo's GLB using the project's local Babylon decoder before Blender import."""

from pathlib import Path
import subprocess


DECODER = r"""
import { readFileSync, writeFileSync } from 'node:fs'
globalThis.self = {}
await import('./node_modules/@babylonjs/core/assets/meshopt/meshopt_decoder.js')
await self.MeshoptDecoder.ready
const [src, dest] = process.argv.slice(1)
const raw = readFileSync(src)
const split = 20 + raw.readUInt32LE(12)
const doc = JSON.parse(raw.subarray(20, split))
const ext = 'EXT_meshopt_compression'
const bin = raw.subarray(split + 8)
const blocks = []
let offset = 0
for (const view of doc.bufferViews) {
  const compressed = view.extensions?.[ext]
  const meta = compressed || view
  if (meta.buffer !== 0) throw Error('Expected standalone Tripo GLB')
  const start = meta.byteOffset || 0
  const bytes = bin.subarray(start, start + meta.byteLength)
  let out = bytes
  if (compressed) {
    const {count, byteStride, mode, filter} = compressed
    out = await self.MeshoptDecoder.decodeGltfBufferAsync(count, byteStride, bytes, mode, filter)
    delete view.extensions[ext]
    if (!Object.keys(view.extensions).length) delete view.extensions
  }
  if (out.length !== view.byteLength) throw Error('Incorrectly decoded view')
  view.byteOffset = offset
  view.buffer = 0
  const pad = (4 - out.length % 4) % 4
  blocks.push(out, Buffer.alloc(pad))
  offset += out.length + pad
}
doc.buffers = [{ byteLength: offset }]
for (const key of ['extensionsUsed', 'extensionsRequired']) {
  if (!doc[key]) continue
  doc[key] = doc[key].filter(name => name !== ext)
  if (!doc[key].length) delete doc[key]
}
const json = Buffer.from(JSON.stringify(doc))
const pad = (4 - json.length % 4) % 4
const header = Buffer.from(raw.subarray(0,20))
header.writeUInt32LE(28 + json.length + pad + offset, 8)
header.writeUInt32LE(json.length + pad, 12)
const chunk = Buffer.from(raw.subarray(split, split+8))
chunk.writeUInt32LE(offset, 0)
writeFileSync(dest, Buffer.concat([header, json, Buffer.alloc(pad,32), chunk, ...blocks]))
"""


def expand(src, dest):
    root = Path(__file__).resolve().parents[2]
    subprocess.run(
        ['node', '--input-type=module', '-e', DECODER, str(src), str(dest)], cwd=root, check=True
    )


if __name__ == '__main__':
    import sys

    expand(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
