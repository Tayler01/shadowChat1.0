import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const sourceDir = resolve(scriptDir, '../../../public/notification-sounds')
const nativeDir = resolve(scriptDir, '../assets/sounds')
const manifest = JSON.parse(readFileSync(resolve(sourceDir, 'manifest.json'), 'utf8'))

// The mastered recordings are canonical. Re-running native asset setup must
// preserve the exact take that people hear in their hosted Settings preview.
mkdirSync(nativeDir, { recursive: true })
for (const id of manifest.sounds) {
  const filename = `${id}.wav`
  copyFileSync(resolve(sourceDir, filename), resolve(nativeDir, filename))
}
copyFileSync(resolve(sourceDir, 'manifest.json'), resolve(nativeDir, 'manifest.json'))
console.log(`Synced ${manifest.sounds.length} mastered notification sounds to the mobile app.`)
