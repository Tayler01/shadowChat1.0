import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_BUILD_BUDGETS = Object.freeze({
  // Private media signing and authorized Realtime add 9,904 raw / 3,553 gzip
  // bytes on the same source, with no new eager vendor chunk. Allow that
  // measured security cost; keep all individual JavaScript/lazy/deploy caps.
  initialRawBytes: 1_271_000,
  initialGzipBytes: 345_000,
  eagerJavaScriptRawBytes: 525_000,
  eagerJavaScriptGzipBytes: 160_000,
  regularJavaScriptRawBytes: 525_000,
  regularJavaScriptGzipBytes: 160_000,

  // Phaser 3 is a deliberately lazy game-engine dependency. It must never be
  // preloaded by index.html. Explicit lazy-engine exceptions may exceed the
  // regular cap.
  phaserRawBytes: 1_550_000,
  phaserGzipBytes: 365_000,

  // LiveKit is also isolated behind the real Shado Live feature flag. It may
  // be absent from default builds, but when present it must remain one lazy
  // provider chunk and stay outside the initial route.
  liveKitRawBytes: 600_000,
  liveKitGzipBytes: 160_000,

  // Shared Circuit/Chess direct-module WebGL runtime, only reached after game launch.
  // Measured and isolated separately; eager and ordinary chunk caps stay unchanged.
  babylonRawBytes: 1_650_000,
  babylonGzipBytes: 450_000,

  // Both on-demand profiles, game sound, optional opening, portal art, fire,
  // engine, corresponding source and notices share the same overall ceiling.
  // The opening's two stems are fetched only after starting the film.
  shadowChessPrologueRawBytes: 560_000,
  shadowChessAssetRawBytes: 15_500_000,
  shadowChessAudioRawBytes: 3_500_000,
  // Only the named optional music catalogue gets new space. Charge every
  // byte of JS, geometry and other audio to the existing limits.
  shadowChessScoreRawBytes: 7_150_000,
  shadowChessTrackRawBytes: 1_780_000,
  shadowChessEndingRawBytes: 185_000,
  shadowChessModelRawBytes: 4_500_000,
  shadowChessEngineRawBytes: 2_100_000,
  // The Last Dispatch has a closed set of four models, six images, three
  // movements and eight effects. Keep all code on the existing budgets.
  runnerMediaRawBytes: 21_500_000,
  runnerSurfacesRawBytes: 13_100_000,
  runnerDistrictRawBytes: 6_600_000,
  runnerModelRawBytes: 4_600_000,
  runnerAudioRawBytes: 4_000_000,
  runnerSpeechRawBytes: 1_550_000,

  // The v6 pair adds about 0.943 MB over v5 and fits the existing total cap.
  // Keep bounded total headroom for the requested detail revision. Initial,
  // ordinary JavaScript, rendering-runtime and engine caps are unchanged.
  deployRawBytes: 118_300_000,
})

const PHASER_CHUNK_PATTERN = /^vendor-phaser-[A-Za-z0-9_-]+\.js$/
const LIVEKIT_CHUNK_PATTERN = /^vendor-livekit-[A-Za-z0-9_-]+\.js$/
const BABYLON_CHUNK_PATTERN = /^vendor-babylon-[A-Za-z0-9_-]+\.js$/
const CHESS_ROOM_PATTERN = /^assets\/castle-(?:vigil(?:-v\d+)?(?:-phone)?|blockout)-[A-Za-z0-9_-]+\.glb$/i
const CHESS_FIRE_PATTERN = /^assets\/flame-r\d+[a-z]?-real-fire-sheet-[A-Za-z0-9_-]+\.(?:png|webp)$/i
const CHESS_PUBLIC_PREFIX = 'games/shadow-chess/'
const CHESS_ENGINE_PREFIX = `${CHESS_PUBLIC_PREFIX}engine/`

export function extractInitialAssetPaths(indexHtml) {
  const assetPaths = new Set(['index.html'])
  const tags = indexHtml.match(/<(?:script|link)\b[^>]*>/gi) ?? []

  for (const tag of tags) {
    const tagName = /^<([a-z]+)/i.exec(tag)?.[1]?.toLowerCase()

    if (tagName === 'script') {
      const type = getAttribute(tag, 'type')?.toLowerCase()
      if (!type || type === 'module' || type === 'text/javascript' || type === 'application/javascript') {
        addLocalAssetPath(assetPaths, getAttribute(tag, 'src'))
      }
      continue
    }

    const relValues = (getAttribute(tag, 'rel') ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)

    if (relValues.includes('modulepreload') || relValues.includes('preload') || relValues.includes('stylesheet')) {
      addLocalAssetPath(assetPaths, getAttribute(tag, 'href'))
    }
  }

  return [...assetPaths].sort()
}

export function verifyBuildBudgets({
  distDir = path.resolve('dist'),
  budgets = DEFAULT_BUILD_BUDGETS,
  log = console.log,
} = {}) {
  const resolvedDistDir = path.resolve(distDir)
  const indexPath = path.join(resolvedDistDir, 'index.html')
  const manifestPath = path.join(resolvedDistDir, '.vite', 'manifest.json')

  if (!existsSync(indexPath)) {
    throw new Error(`Build budget check requires ${indexPath}`)
  }

  if (!existsSync(manifestPath)) {
    throw new Error('Build budget check requires Vite build.manifest to be enabled')
  }

  const initialPaths = extractInitialAssetPaths(readFileSync(indexPath, 'utf8'))
  const initialAssets = initialPaths.map((relativePath) => measureAsset(resolvedDistDir, relativePath))
  const initialJavaScript = initialAssets.filter((asset) => asset.extension === '.js')
  const allFiles = walkFiles(resolvedDistDir)
  const allJavaScript = allFiles
    .filter((filePath) => path.extname(filePath).toLowerCase() === '.js')
    .map((filePath) => measureFile(resolvedDistDir, filePath))
  const phaserAssets = allJavaScript.filter((asset) => PHASER_CHUNK_PATTERN.test(path.basename(asset.relativePath)))
  const liveKitAssets = allJavaScript.filter((asset) => LIVEKIT_CHUNK_PATTERN.test(path.basename(asset.relativePath)))
  const babylonAssets = allJavaScript.filter((asset) => BABYLON_CHUNK_PATTERN.test(path.basename(asset.relativePath)))
  const regularJavaScript = allJavaScript.filter((asset) => (
    !PHASER_CHUNK_PATTERN.test(path.basename(asset.relativePath))
    && !LIVEKIT_CHUNK_PATTERN.test(path.basename(asset.relativePath))
    && !BABYLON_CHUNK_PATTERN.test(path.basename(asset.relativePath))
  ))
  const deployRawBytes = allFiles.reduce((total, filePath) => total + statSync(filePath).size, 0)
  const initialRawBytes = sumBy(initialAssets, 'rawBytes')
  const initialGzipBytes = sumBy(initialAssets, 'gzipBytes')
  const failures = []
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const eagerFiles = new Set(initialPaths)
  const visited = new Set()
  const visit = (key) => {
    if (visited.has(key)) return
    visited.add(key)
    const entry = manifest[key]
    if (!entry) return
    eagerFiles.add(entry.file)
    for (const dependency of entry.imports ?? []) visit(dependency)
  }
  for (const [key, entry] of Object.entries(manifest)) if (entry.isEntry) visit(key)

  // Iterate physical output files once: manifest aliases must not double-count
  // an asset, while duplicate copies at different paths still cost deploy bytes.
  const physicalAssets = allFiles.map(filePath => ({
    filePath,
    relativePath: path.relative(resolvedDistDir, filePath).replace(/\\/g, '/'),
    rawBytes: statSync(filePath).size,
  }))
  const runnerVoice = physicalAssets.filter(asset => /^runner-moonfall\/voice\/(?:0[1-9]|[1-3][0-9]|4[0-8])\.mp3$/.test(asset.relativePath))
  const runnerSpeechRawBytes = sumBy(runnerVoice, 'rawBytes')
  checkLimit(failures, 'Runner dialogue', runnerSpeechRawBytes, budgets.runnerSpeechRawBytes)
  for (const asset of runnerVoice) {
    if (eagerFiles.has(asset.relativePath)) failures.push(`Runner dialogue became eager: ${asset.relativePath}`)
  }
  const surfaces = physicalAssets.filter(asset => /^runner-moonfall\/detail\/(brocade|court|kingsway|weave|courier|sentry|regalia)\.webp$/.test(asset.relativePath))
  const runnerSurfacesRawBytes=sumBy(surfaces,'rawBytes')
  checkLimit(failures,'Runner 4K surfaces',runnerSurfacesRawBytes,budgets.runnerSurfacesRawBytes)
  for (const asset of surfaces) {
    if (eagerFiles.has(asset.relativePath)) failures.push(`Runner 4K surface became eager: ${asset.relativePath}`)
  }
  const runnerMedia = physicalAssets.filter(asset => asset.relativePath.startsWith('runner-moonfall/') && !runnerVoice.includes(asset) && !surfaces.includes(asset))
  const runnerMediaRawBytes = sumBy(runnerMedia, 'rawBytes')
  const runnerNames = /^(?:(?:courier|sentry|world|regalia|shield|home-slot)\.glb|(?:night|eclipse|dawn|banner|promise|home)\.webp|audio\/(?:title|run|finale|gate|hit|hurt|jump|mark|slide|strike|win)\.mp3)$/
  for (const asset of runnerMedia) {
    const name = asset.relativePath.slice('runner-moonfall/'.length)
    if (!runnerNames.test(name)) failures.push(`Unexpected Runner asset: ${name}`)
    if (eagerFiles.has(asset.relativePath)) failures.push(`Runner media became eager: ${name}`)
    if (name.endsWith('.glb')) checkLimit(failures, `Runner model ${name}`, asset.rawBytes,
      name==='world.glb'?budgets.runnerDistrictRawBytes:budgets.runnerModelRawBytes)
  }
  checkLimit(failures, 'Runner media', runnerMediaRawBytes, budgets.runnerMediaRawBytes)
  checkLimit(failures, 'Runner audio', sumBy(runnerMedia.filter(asset => asset.relativePath.endsWith('.mp3')), 'rawBytes'), budgets.runnerAudioRawBytes)
  const shadowChessAssets = physicalAssets.filter(asset => asset.relativePath.startsWith(CHESS_PUBLIC_PREFIX) || CHESS_ROOM_PATTERN.test(asset.relativePath) || CHESS_FIRE_PATTERN.test(asset.relativePath))
  const shadowChessModels = shadowChessAssets.filter(asset => /\.glb$/i.test(asset.relativePath))
  const shadowChessEngineAssets = shadowChessAssets.filter(asset => (
    asset.relativePath.startsWith(CHESS_ENGINE_PREFIX)
    && !asset.relativePath.startsWith(`${CHESS_ENGINE_PREFIX}source/`)
    && /\.(?:js|wasm)$/i.test(asset.relativePath)
  ))
  const shadowChessAssetRawBytes = sumBy(shadowChessAssets, 'rawBytes')
  const scoreFiles = shadowChessAssets.filter(asset => asset.relativePath.startsWith(`${CHESS_PUBLIC_PREFIX}scores/`))
  const scoreDigests = new Set()
  for (const asset of scoreFiles) {
    const name = path.posix.basename(asset.relativePath)
    const music = /^(epic|relaxed|battle|melancholy)\.mp3$/.test(name)
    const ending = /^(victory|defeat)\.mp3$/.test(name)
    if (asset.relativePath !== `${CHESS_PUBLIC_PREFIX}scores/${name}` || (!music && !ending && name !== 'PROVENANCE.md')) {
      failures.push(`Unexpected Shadow Chess score asset: ${asset.relativePath}`)
    }
    checkLimit(failures, `Shadow Chess score ${name} (raw)`, asset.rawBytes,
      music ? budgets.shadowChessTrackRawBytes : ending ? budgets.shadowChessEndingRawBytes : 8_192)
    if (music || ending) {
      const digest = createHash('sha256').update(readFileSync(asset.filePath)).digest('hex')
      if (scoreDigests.has(digest)) failures.push(`Duplicate Shadow Chess music: ${name}`)
      scoreDigests.add(digest)
    }
  }
  const shadowChessScoreRawBytes = sumBy(scoreFiles, 'rawBytes')
  checkLimit(failures, 'Shadow Chess optional scores (raw)', shadowChessScoreRawBytes, budgets.shadowChessScoreRawBytes)
  const shadowChessEngineRawBytes = sumBy(shadowChessEngineAssets, 'rawBytes')
  checkLimit(failures, 'Shadow Chess assets including corresponding source (raw)', shadowChessAssetRawBytes, budgets.shadowChessAssetRawBytes + shadowChessScoreRawBytes)
  checkLimit(failures, 'Shadow Chess prologue (raw)', sumBy(shadowChessAssets.filter(asset => asset.relativePath.startsWith(`${CHESS_PUBLIC_PREFIX}prologue/`)), 'rawBytes'), budgets.shadowChessPrologueRawBytes)
  checkLimit(failures, 'Shadow Chess audio (raw)', sumBy(shadowChessAssets.filter(asset => asset.relativePath.startsWith(`${CHESS_PUBLIC_PREFIX}audio/`)), 'rawBytes'), budgets.shadowChessAudioRawBytes)
  checkLimit(failures, 'Shadow Chess engine JS/WASM (raw)', shadowChessEngineRawBytes, budgets.shadowChessEngineRawBytes)
  const modelDigests = new Map()
  const roomNames = new Map()
  for (const asset of shadowChessModels) {
    checkLimit(failures, `Shadow Chess 3D asset ${asset.relativePath} (raw)`, asset.rawBytes, budgets.shadowChessModelRawBytes)
    const digest = createHash('sha256').update(readFileSync(asset.filePath)).digest('hex')
    if (modelDigests.has(digest)) failures.push(`Duplicate Shadow Chess 3D asset: ${asset.relativePath} duplicates ${modelDigests.get(digest)}`)
    modelDigests.set(digest, asset.relativePath)
    const name = path.basename(asset.relativePath).match(/^(castle-(?:vigil(?:-v\d+)?(?:-phone)?|blockout))(?:-[A-Za-z0-9_-]+)?\.glb$/i)?.[1]
    if (name && roomNames.has(name)) failures.push(`Multiple Shadow Chess outputs for ${name}: ${roomNames.get(name)}, ${asset.relativePath}`)
    if (name) roomNames.set(name, asset.relativePath)
  }
  for (const asset of shadowChessEngineAssets) {
    if (eagerFiles.has(asset.relativePath)) failures.push(`Shadow Chess worker engine became eager: ${asset.relativePath}`)
  }

  checkLimit(failures, 'Initial HTML/preload payload (raw)', initialRawBytes, budgets.initialRawBytes)
  checkLimit(failures, 'Initial HTML/preload payload (gzip)', initialGzipBytes, budgets.initialGzipBytes)
  checkAssetLimits(
    failures,
    'Eager JavaScript',
    initialJavaScript,
    budgets.eagerJavaScriptRawBytes,
    budgets.eagerJavaScriptGzipBytes,
  )
  checkAssetLimits(
    failures,
    'Regular JavaScript',
    regularJavaScript,
    budgets.regularJavaScriptRawBytes,
    budgets.regularJavaScriptGzipBytes,
  )

  if (phaserAssets.length !== 1) {
    failures.push(`Expected exactly one lazy Phaser chunk, found ${phaserAssets.length}`)
  } else {
    const phaserAsset = phaserAssets[0]
    if (initialPaths.includes(phaserAsset.relativePath)) {
      failures.push(`Lazy Phaser exception became eager: ${phaserAsset.relativePath}`)
    }
    checkLimit(failures, `${phaserAsset.relativePath} (raw)`, phaserAsset.rawBytes, budgets.phaserRawBytes)
    checkLimit(failures, `${phaserAsset.relativePath} (gzip)`, phaserAsset.gzipBytes, budgets.phaserGzipBytes)
  }

  if (liveKitAssets.length > 1) {
    failures.push(`Expected at most one lazy LiveKit chunk, found ${liveKitAssets.length}`)
  } else if (liveKitAssets.length === 1) {
    const liveKitAsset = liveKitAssets[0]
    if (initialPaths.includes(liveKitAsset.relativePath)) {
      failures.push(`Lazy LiveKit exception became eager: ${liveKitAsset.relativePath}`)
    }
    checkLimit(failures, `${liveKitAsset.relativePath} (raw)`, liveKitAsset.rawBytes, budgets.liveKitRawBytes)
    checkLimit(failures, `${liveKitAsset.relativePath} (gzip)`, liveKitAsset.gzipBytes, budgets.liveKitGzipBytes)
  }

  if (babylonAssets.length > 1) {
    failures.push(`Expected at most one lazy Babylon chunk, found ${babylonAssets.length}`)
  } else if (babylonAssets.length === 1) {
    const babylonAsset = babylonAssets[0]
    if (eagerFiles.has(babylonAsset.relativePath)) failures.push(`Lazy Babylon exception became eager: ${babylonAsset.relativePath}`)
    checkLimit(failures, `${babylonAsset.relativePath} (raw)`, babylonAsset.rawBytes, budgets.babylonRawBytes)
    checkLimit(failures, `${babylonAsset.relativePath} (gzip)`, babylonAsset.gzipBytes, budgets.babylonGzipBytes)
  }

  checkLimit(failures, 'Total deploy payload (raw)', deployRawBytes, budgets.deployRawBytes + shadowChessScoreRawBytes + runnerMediaRawBytes + runnerSpeechRawBytes + runnerSurfacesRawBytes)

  if (failures.length > 0) {
    throw new Error(`Build budget check failed:\n- ${failures.join('\n- ')}`)
  }

  const largestEagerJavaScript = largestByRawBytes(initialJavaScript)
  const phaserAsset = phaserAssets[0]
  const liveKitAsset = liveKitAssets[0]
  const babylonAsset = babylonAssets[0]
  log('Build budgets passed:')
  log(`  Initial HTML/preloads: ${initialAssets.length} files, ${formatBytes(initialRawBytes)} raw / ${formatBytes(initialGzipBytes)} gzip`)
  if (largestEagerJavaScript) {
    log(`  Largest eager JavaScript: ${largestEagerJavaScript.relativePath}, ${formatBytes(largestEagerJavaScript.rawBytes)} raw / ${formatBytes(largestEagerJavaScript.gzipBytes)} gzip`)
  }
  if (phaserAsset) {
    log(`  Lazy Phaser exception: ${phaserAsset.relativePath}, ${formatBytes(phaserAsset.rawBytes)} raw / ${formatBytes(phaserAsset.gzipBytes)} gzip`)
  }
  if (liveKitAsset) {
    log(`  Lazy LiveKit exception: ${liveKitAsset.relativePath}, ${formatBytes(liveKitAsset.rawBytes)} raw / ${formatBytes(liveKitAsset.gzipBytes)} gzip`)
  }
  if (babylonAsset) log(`  Lazy Babylon exception: ${babylonAsset.relativePath}, ${formatBytes(babylonAsset.rawBytes)} raw / ${formatBytes(babylonAsset.gzipBytes)} gzip`)
  if (shadowChessAssets.length) log(`  Shadow Chess assets: ${shadowChessAssets.length} files, ${formatBytes(shadowChessAssetRawBytes)} raw (engine ${formatBytes(shadowChessEngineRawBytes)}; corresponding source included)`)
  if (scoreFiles.length) log(`  Included optional chess scores: ${scoreFiles.length} files, ${formatBytes(shadowChessScoreRawBytes)} raw`)
  if (surfaces.length) log(`  Optional Runner 4K textures: ${surfaces.length} files, ${formatBytes(runnerSurfacesRawBytes)} raw`)
  if (runnerMedia.length) log(`  Shadow Runner media: ${runnerMedia.length} files, ${formatBytes(runnerMediaRawBytes)} raw`)
  if (runnerVoice.length) log(`  Shadow Runner dialogue: ${runnerVoice.length} files, ${formatBytes(runnerSpeechRawBytes)} raw`)
  log(`  Total deploy payload: ${allFiles.length} files, ${formatBytes(deployRawBytes)} raw`)

  return {
    deployRawBytes,
    runnerMediaRawBytes,
    runnerSpeechRawBytes,
    runnerSurfacesRawBytes,
    shadowChessAssetRawBytes,
    shadowChessScoreRawBytes,
    shadowChessEngineRawBytes,
    initialAssetPaths: initialPaths,
    initialGzipBytes,
    initialRawBytes,
    largestEagerJavaScript,
    liveKitAsset,
    babylonAsset,
    phaserAsset,
  }
}

function addLocalAssetPath(assetPaths, reference) {
  if (!reference || /^(?:[a-z]+:)?\/\//i.test(reference) || reference.startsWith('data:')) {
    return
  }

  const parsed = new URL(reference, 'https://shadowchat.invalid/')
  const relativePath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '')
  if (relativePath) {
    assetPaths.add(relativePath)
  }
}

function getAttribute(tag, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`\\s${escapedName}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?`, 'i').exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : undefined
}

function measureAsset(distDir, relativePath) {
  const resolvedPath = path.resolve(distDir, relativePath)
  const distPrefix = `${path.resolve(distDir)}${path.sep}`

  if (resolvedPath !== path.resolve(distDir) && !resolvedPath.startsWith(distPrefix)) {
    throw new Error(`Initial asset escapes dist: ${relativePath}`)
  }

  if (!existsSync(resolvedPath) || !statSync(resolvedPath).isFile()) {
    throw new Error(`Initial asset is missing from dist: ${relativePath}`)
  }

  return measureFile(distDir, resolvedPath)
}

function measureFile(distDir, filePath) {
  const content = readFileSync(filePath)
  return {
    extension: path.extname(filePath).toLowerCase(),
    gzipBytes: gzipSync(content, { level: 9 }).length,
    rawBytes: content.length,
    relativePath: path.relative(distDir, filePath).replace(/\\/g, '/'),
  }
}

function walkFiles(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name)
      return entry.isDirectory() ? walkFiles(entryPath) : [entryPath]
    })
}

function checkAssetLimits(failures, label, assets, rawLimit, gzipLimit) {
  for (const asset of assets) {
    checkLimit(failures, `${label} ${asset.relativePath} (raw)`, asset.rawBytes, rawLimit)
    checkLimit(failures, `${label} ${asset.relativePath} (gzip)`, asset.gzipBytes, gzipLimit)
  }
}

function checkLimit(failures, label, actual, limit) {
  if (actual > limit) {
    failures.push(`${label}: ${formatBytes(actual)} exceeds ${formatBytes(limit)}`)
  }
}

function largestByRawBytes(assets) {
  return assets.reduce((largest, asset) => !largest || asset.rawBytes > largest.rawBytes ? asset : largest, undefined)
}

function sumBy(items, key) {
  return items.reduce((total, item) => total + item[key], 0)
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  const units = ['KiB', 'MiB', 'GiB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(2)} ${units[unitIndex]}`
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  try {
    verifyBuildBudgets()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
