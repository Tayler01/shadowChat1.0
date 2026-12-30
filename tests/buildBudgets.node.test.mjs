import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  DEFAULT_BUILD_BUDGETS,
  extractInitialAssetPaths,
  verifyBuildBudgets,
} from '../scripts/verify-build-budgets.mjs'

test('extractInitialAssetPaths returns only resources fetched by the initial document', () => {
  const html = `
    <script src="/comfort-bootstrap.js"></script>
    <script type="module" src="/assets/index.js"></script>
    <link rel="modulepreload" href="/assets/vendor.js">
    <link rel="stylesheet" href="/assets/index.css">
    <link rel="manifest" href="/manifest.webmanifest">
  `

  assert.deepEqual(extractInitialAssetPaths(html), [
    'assets/index.css',
    'assets/index.js',
    'assets/vendor.js',
    'comfort-bootstrap.js',
    'index.html',
  ])
})

test('verifyBuildBudgets keeps Phaser and optional LiveKit exceptions lazy', () => {
  const distDir = mkdtempSync(path.join(tmpdir(), 'shadowchat-build-budget-'))

  try {
    mkdirSync(path.join(distDir, '.vite'), { recursive: true })
    mkdirSync(path.join(distDir, 'assets'), { recursive: true })
    writeFileSync(path.join(distDir, '.vite', 'manifest.json'), '{}')
    writeFileSync(path.join(distDir, 'assets', 'index.js'), 'console.log("entry")')
    writeFileSync(path.join(distDir, 'assets', 'index.css'), 'body{color:#fff}')
    writeFileSync(path.join(distDir, 'assets', 'vendor-phaser-test.js'), 'console.log("lazy game engine")')
    writeFileSync(path.join(distDir, 'assets', 'vendor-livekit-test.js'), 'console.log("lazy live audio")')
    writeFileSync(
      path.join(distDir, 'index.html'),
      '<script type="module" src="/assets/index.js"></script><link rel="stylesheet" href="/assets/index.css">',
    )

    const result = verifyBuildBudgets({ distDir, budgets: DEFAULT_BUILD_BUDGETS, log() {} })
    assert.equal(result.phaserAsset.relativePath, 'assets/vendor-phaser-test.js')
    assert.equal(result.liveKitAsset.relativePath, 'assets/vendor-livekit-test.js')

    writeFileSync(
      path.join(distDir, 'index.html'),
      '<script type="module" src="/assets/index.js"></script><link rel="modulepreload" href="/assets/vendor-phaser-test.js">',
    )

    assert.throws(
      () => verifyBuildBudgets({ distDir, budgets: DEFAULT_BUILD_BUDGETS, log() {} }),
      /Lazy Phaser exception became eager/,
    )

    writeFileSync(
      path.join(distDir, 'index.html'),
      '<script type="module" src="/assets/index.js"></script><link rel="modulepreload" href="/assets/vendor-livekit-test.js">',
    )

    assert.throws(
      () => verifyBuildBudgets({ distDir, budgets: DEFAULT_BUILD_BUDGETS, log() {} }),
      /Lazy LiveKit exception became eager/,
    )
  } finally {
    rmSync(distDir, { recursive: true, force: true })
  }
})

test('Babylon exception rejects preload, transitive eager import, duplicate chunks and excess size', () => {
  const distDir = mkdtempSync(path.join(tmpdir(), 'shadowchat-babylon-budget-'))
  try {
    mkdirSync(path.join(distDir,'.vite'),{recursive:true});mkdirSync(path.join(distDir,'assets'),{recursive:true})
    const file=(name,text)=>writeFileSync(path.join(distDir,name),text)
    file('index.html','<script type="module" src="/assets/index.js"></script>')
    file('assets/index.js','entry');file('assets/vendor-phaser-test.js','phaser');file('assets/vendor-babylon-test.js','babylon')
    file('.vite/manifest.json',JSON.stringify({'index.html':{file:'assets/index.js',isEntry:true,dynamicImports:['scene']},scene:{file:'assets/vendor-babylon-test.js'}}))
    assert.equal(verifyBuildBudgets({distDir,log(){}}).babylonAsset.relativePath,'assets/vendor-babylon-test.js')
    file('index.html','<script type="module" src="/assets/index.js"></script><link rel="modulepreload" href="/assets/vendor-babylon-test.js">')
    assert.throws(()=>verifyBuildBudgets({distDir,log(){}}),/Lazy Babylon exception became eager/)
    file('index.html','<script type="module" src="/assets/index.js"></script>')
    file('.vite/manifest.json',JSON.stringify({'index.html':{file:'assets/index.js',isEntry:true,imports:['shared']},shared:{file:'assets/shared.js',imports:['scene']},scene:{file:'assets/vendor-babylon-test.js'}}))
    assert.throws(()=>verifyBuildBudgets({distDir,log(){}}),/Lazy Babylon exception became eager/)
    file('.vite/manifest.json','{}')
    assert.throws(()=>verifyBuildBudgets({distDir,budgets:{...DEFAULT_BUILD_BUDGETS,babylonRawBytes:1},log(){}}),/vendor-babylon.*exceeds/)
    file('assets/vendor-babylon-second.js','duplicate')
    assert.throws(()=>verifyBuildBudgets({distDir,log(){}}),/at most one lazy Babylon/)
  } finally { rmSync(distDir,{recursive:true,force:true}) }
})

function chessFixture(run) {
  const distDir = mkdtempSync(path.join(tmpdir(), 'shadowchat-chess-budget-'))
  const file = (name, content) => {
    const target = path.join(distDir, name)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
  const engineJs = 'games/shadow-chess/engine/stockfish-19-lite-single.js'
  const engineWasm = 'games/shadow-chess/engine/stockfish-19-lite-single.wasm'
  const model = 'assets/castle-vigil-v2-test.glb'
  const manifest = {
    'index.html': { file: 'assets/index.js', isEntry: true, dynamicImports: ['chess'] },
    chess: { file: 'assets/chess.js', dynamicImports: ['engine'] },
    engine: { file: engineJs },
    model: { file: model },
    modelAlias: { file: model },
  }
  try {
    file('index.html', '<script type="module" src="/assets/index.js"></script>')
    file('assets/index.js', 'entry')
    file('assets/chess.js', 'lazy chess')
    file('assets/vendor-phaser-test.js', 'phaser')
    file('.vite/manifest.json', JSON.stringify(manifest))
    file(engineJs, 'worker')
    file(engineWasm, 'wasm')
    file(model, 'castle geometry')
    file('games/shadow-chess/picker.jpg', 'picker')
    file('games/shadow-chess/engine/source/stockfish.zip', 'GPL corresponding source')
    file('games/shadow-chess/engine/source/nn.nnue', 'required neural network')
    file('games/shadow-chess/engine/COPYING.txt', 'GPL notice')
    return run({ distDir, file, engineJs, engineWasm, model, manifest })
  } finally {
    // This exact freshly created directory is owned by this fixture, never caller-supplied.
    assert.equal(path.dirname(path.resolve(distDir)), path.resolve(tmpdir()))
    assert.ok(path.basename(distDir).startsWith('shadowchat-chess-budget-'))
    rmSync(distDir, { recursive: true, force: true })
  }
}

test('Chess asset accounting includes GPL source once per physical file and in the deploy total', () => {
  chessFixture(({ distDir }) => {
    const result = verifyBuildBudgets({ distDir, log() {} })
    const expected = ['worker', 'wasm', 'castle geometry', 'picker', 'GPL corresponding source', 'required neural network', 'GPL notice']
      .reduce((bytes, value) => bytes + Buffer.byteLength(value), 0)
    assert.equal(result.shadowChessAssetRawBytes, expected, 'manifest aliases must not double-count the same GLB')
    assert.equal(result.shadowChessEngineRawBytes, Buffer.byteLength('workerwasm'))
    const total = directory => readdirSync(directory, { withFileTypes: true }).reduce((bytes, entry) => {
      const full = path.join(directory, entry.name)
      return bytes + (entry.isDirectory() ? total(full) : statSync(full).size)
    }, 0)
    assert.equal(result.deployRawBytes, total(distDir), 'source/license assets are not excluded from deployment')
    assert.throws(() => verifyBuildBudgets({ distDir, budgets: { ...DEFAULT_BUILD_BUDGETS, deployRawBytes: result.deployRawBytes - 1 }, log() {} }), /Total deploy payload.*exceeds/)
  })
})

test('Chess feature, individual room and engine limits independently reject oversized payloads', () => {
  chessFixture(({ distDir }) => {
    const result = verifyBuildBudgets({ distDir, log() {} })
    const check = patch => verifyBuildBudgets({ distDir, budgets: { ...DEFAULT_BUILD_BUDGETS, ...patch }, log() {} })
    assert.throws(() => check({ shadowChessAssetRawBytes: result.shadowChessAssetRawBytes - 1 }), /Shadow Chess assets including corresponding source.*exceeds/)
    assert.throws(() => check({ shadowChessModelRawBytes: 1 }), /Shadow Chess 3D asset.*exceeds/)
    assert.throws(() => check({ shadowChessEngineRawBytes: 1 }), /Shadow Chess engine JS\/WASM.*exceeds/)
    assert.equal(DEFAULT_BUILD_BUDGETS.shadowChessAssetRawBytes, 15_500_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.shadowChessModelRawBytes, 4_500_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.shadowChessEngineRawBytes, 2_100_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.deployRawBytes, 118_300_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.babylonRawBytes, 1_650_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.regularJavaScriptRawBytes, 525_000)
    assert.equal(DEFAULT_BUILD_BUDGETS.initialRawBytes, 1_271_000)
  })
})

test('only bounded, lazy Last Dispatch media earns additional space', () => {
  chessFixture(({distDir, file, manifest}) => {
    const verify = patch => verifyBuildBudgets({ distDir, budgets: { ...DEFAULT_BUILD_BUDGETS, ...patch }, log() {} })
    const before = verify()
    file('runner-moonfall/world.glb', 'road')
    file('runner-moonfall/audio/strike.mp3', 'spark')
    assert.equal(verify({deployRawBytes: before.deployRawBytes}).runnerMediaRawBytes, 9)
    assert.throws(() => verify({deployRawBytes: before.deployRawBytes-1}), /Total deploy payload/)
    assert.throws(() => verify({runnerMediaRawBytes:8}), /Runner media.*exceeds/)
    assert.throws(() => verify({runnerAudioRawBytes:4}), /Runner audio.*exceeds/)
    assert.throws(() => verify({runnerDistrictRawBytes:3}), /Runner model.*exceeds/)
    file('runner-moonfall/courier.glb','hero')
    file('runner-moonfall/home.webp','home')
    file('runner-moonfall/promise.webp','past')
    assert.throws(() => verify({runnerModelRawBytes:3}), /Runner model.*exceeds/)
    file('runner-moonfall/voice/48.mp3','ren')
    assert.equal(verify({deployRawBytes:before.deployRawBytes}).runnerSpeechRawBytes,3)
    assert.throws(() => verify({runnerSpeechRawBytes:2}), /Runner dialogue.*exceeds/)
    file('.vite/manifest.json', JSON.stringify({...manifest, road:{file:'runner-moonfall/world.glb',isEntry:true}}))
    assert.throws(() => verify(), /Runner media became eager/)
    file('.vite/manifest.json', JSON.stringify(manifest))
    file('runner-moonfall/detail/kingsway.webp','4K')
    assert.equal(verify({deployRawBytes:before.deployRawBytes}).runnerSurfacesRawBytes,2)
    assert.throws(() => verify({runnerSurfacesRawBytes:1}), /Runner 4K surfaces.*exceeds/)
    file('.vite/manifest.json', JSON.stringify({...manifest, optional:{file:'runner-moonfall/detail/kingsway.webp',isEntry:true}}))
    assert.throws(() => verify(), /Runner 4K surface became eager/)
    file('.vite/manifest.json', JSON.stringify(manifest))
    file('runner-moonfall/duplicate.glb','road')
    assert.throws(() => verify(), /Unexpected Runner asset/)
  })
})

test('only the six named Chess scores and their credits can use the additional catalogue budget', () => {
  chessFixture(({ distDir, file }) => {
    const check = patch => verifyBuildBudgets({ distDir, budgets: { ...DEFAULT_BUILD_BUDGETS, ...patch }, log() {} })
    const before = check()
    for (const id of ['epic', 'relaxed', 'battle', 'melancholy', 'victory', 'defeat']) {
      file(`games/shadow-chess/scores/${id}.mp3`, id)
    }
    file('games/shadow-chess/scores/PROVENANCE.md', 'credits')
    const after = check()
    assert.equal(after.shadowChessScoreRawBytes, Buffer.byteLength('epicrelaxedbattlemelancholyvictorydefeatcredits'))
    assert.equal(after.deployRawBytes - before.deployRawBytes, after.shadowChessScoreRawBytes)
    assert.equal(after.shadowChessAssetRawBytes - before.shadowChessAssetRawBytes, after.shadowChessScoreRawBytes)
    assert.throws(() => check({ shadowChessScoreRawBytes: 1 }), /optional scores .*exceeds/)
    assert.throws(() => check({ shadowChessTrackRawBytes: 1 }), /score epic.mp3 .*exceeds/)
    assert.throws(() => check({ shadowChessEndingRawBytes: 1 }), /score defeat.mp3 .*exceeds/)
    assert.throws(() => check({ deployRawBytes: before.deployRawBytes - 1 }), /Total deploy payload .*exceeds/)
    assert.throws(() => check({ shadowChessAssetRawBytes: before.shadowChessAssetRawBytes - 1 }), /including corresponding source .*exceeds/)
    file('games/shadow-chess/scores/victory.mp3', 'defeat')
    assert.throws(() => check(), /Duplicate Shadow Chess music/)
    file('games/shadow-chess/scores/bonus.mp3', 'other')
    assert.throws(() => check(), /Unexpected Shadow Chess score/)
  })
})

test('Chess room copies and stale hashes are rejected without ignoring their bytes', () => {
  chessFixture(({ distDir, file }) => {
    file('games/shadow-chess/duplicate.glb', 'castle geometry')
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Duplicate Shadow Chess 3D asset/)
  })
  chessFixture(({ distDir, file }) => {
    file('assets/castle-vigil-v2-oldhash.glb', 'stale geometry')
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Multiple Shadow Chess outputs for castle-vigil-v2/)
  })
  chessFixture(({ distDir, file }) => {
    const before = verifyBuildBudgets({ distDir, log() {} })
    file('assets/castle-blockout-fallback.glb', 'different fallback model')
    const after = verifyBuildBudgets({ distDir, log() {} })
    assert.equal(after.shadowChessAssetRawBytes - before.shadowChessAssetRawBytes, Buffer.byteLength('different fallback model'))
  })
})

test('Chess desktop and phone profiles count separately while stale phone outputs remain rejected', () => {
  chessFixture(({ distDir, file }) => {
    const before = verifyBuildBudgets({ distDir, log() {} })
    file('assets/castle-vigil-v4-desktophash.glb', 'desktop detail')
    file('assets/castle-vigil-v4-phone-mobilehash.glb', 'phone detail')
    const after = verifyBuildBudgets({ distDir, log() {} })
    assert.equal(after.shadowChessAssetRawBytes - before.shadowChessAssetRawBytes, Buffer.byteLength('desktop detailphone detail'))
    file('assets/castle-vigil-v4-phone-oldhash.glb', 'stale phone detail')
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Multiple Shadow Chess outputs for castle-vigil-v4-phone/)
  })
  chessFixture(({ distDir, file }) => {
    file('assets/castle-vigil-v4-desktophash.glb', 'identical detail')
    file('assets/castle-vigil-v4-phone-mobilehash.glb', 'identical detail')
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Duplicate Shadow Chess 3D asset/)
  })
})

test('Chess worker rejects eager script, WASM preload and transitive import while dynamic launch stays lazy', () => {
  chessFixture(({ distDir, file, engineJs, engineWasm, manifest }) => {
    assert.doesNotThrow(() => verifyBuildBudgets({ distDir, log() {} }))
    file('index.html', `<script src="/${engineJs}"></script>`)
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Shadow Chess worker engine became eager/)
    file('index.html', `<script type="module" src="/assets/index.js"></script><link rel="preload" as="fetch" href="/${engineWasm}">`)
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Shadow Chess worker engine became eager/)
    file('index.html', '<script type="module" src="/assets/index.js"></script>')
    manifest['index.html'].imports = ['shared']
    manifest.shared = { file: 'assets/shared.js', imports: ['engine'] }
    file('assets/shared.js', 'shared')
    file('.vite/manifest.json', JSON.stringify(manifest))
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Shadow Chess worker engine became eager/)
  })
})

test('Chess audio and filmed-fire assets count toward the feature budget with a separate audio cap', () => {
  chessFixture(({ distDir, file }) => {
    const before = verifyBuildBudgets({ distDir, log() {} })
    file('assets/flame-r6b-real-fire-sheet-reviewhash.webp', 'fire frames')
    file('games/shadow-chess/audio/review.mp3', 'review sound')
    file('games/shadow-chess/prologue/room.mp3', 'film')
    const after = verifyBuildBudgets({ distDir, log() {} })
    assert.equal(after.shadowChessAssetRawBytes - before.shadowChessAssetRawBytes, Buffer.byteLength('fire framesreview soundfilm'))
    file('games/shadow-chess/prologue/room.mp3', Buffer.alloc(DEFAULT_BUILD_BUDGETS.shadowChessPrologueRawBytes + 1))
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Shadow Chess prologue/)
    file('games/shadow-chess/prologue/room.mp3', 'film')
    file('games/shadow-chess/audio/review.mp3', Buffer.alloc(DEFAULT_BUILD_BUDGETS.shadowChessAudioRawBytes + 1))
    assert.throws(() => verifyBuildBudgets({ distDir, log() {} }), /Shadow Chess audio/)
  })
})
