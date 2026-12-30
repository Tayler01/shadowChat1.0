import { execFileSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { privateCircuitPreview } from './scripts/shadow-circuit/private-preview';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isEnabled = (name: string) => (process.env[name] ?? env[name] ?? '').trim().toLowerCase() === 'true'
  const iosFull = isEnabled('VITE_IOS_FULL')
  const webSourceTime = command === 'build' && mode === 'production' && !iosFull &&
    env.VITE_APP_DEPLOY_CONTEXT === 'production' && env.VITE_APP_BUILD_ID === env.VITE_APP_COMMIT_SHA
    ? checkedOutCommitTime(env.VITE_APP_COMMIT_SHA)
    : 0
  const shadoLiveRealEnabled = isEnabled('VITE_FEATURE_SHADO_LIVE_REAL')
  const shadowCircuitEnabled = (process.env.VITE_FEATURE_SHADOW_CIRCUIT ?? env.VITE_FEATURE_SHADOW_CIRCUIT ?? 'true').trim().toLowerCase() === 'true'

  // Production member storage and realtime channels require authenticated access.
  const privateDefaults: Record<string, string> = {}
  if (mode === 'production') {
    for (const key of ['VITE_PRIVATE_MEDIA_ENABLED', 'VITE_PRIVATE_REALTIME_ENABLED']) {
      if ((process.env[key] ?? env[key]) === undefined) {
        privateDefaults[`import.meta.env.${key}`] = JSON.stringify('true')
      }
    }
  }

  return {
    define: {
      ...privateDefaults,
      __SHADOWCHAT_STREAMLINED_EDITION__: 'false',
      __SHADO_IOS_FULL__: JSON.stringify(iosFull),
      __SHADOWCHAT_WEB_SOURCE_TIME__: JSON.stringify(webSourceTime),
      __SHADOWCHAT_BOARDS_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_BOARDS')),
      __SHADOWCHAT_ESP_ADMIN_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_ESP_ADMIN')),
      __SHADOWCHAT_ACTIVITY_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_ACTIVITY')),
      __SHADOWCHAT_MEMBER_REPORTING_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_MEMBER_REPORTING')),
      __SHADOWCHAT_SHADO_LIVE_PROTOTYPE_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_SHADO_LIVE_PROTOTYPE')),
      __SHADOWCHAT_SHADO_LIVE_REAL_ENABLED__: JSON.stringify(shadoLiveRealEnabled),
      __SHADOWCHAT_CATCH_UP_ENABLED__: JSON.stringify(isEnabled('VITE_FEATURE_CATCH_UP')),
      __SHADOWCHAT_SHADOW_CIRCUIT_ENABLED__: JSON.stringify(shadowCircuitEnabled),
    },
    plugins: [react(), privateCircuitPreview(), {
      name: 'full-web-public-assets',
      apply: 'build',
      writeBundle({ dir }) {
        // The full app plays web-notification-sounds/*.flac. Keep the separate
        // legacy WAV mirrors for the streamlined edition and parity tests.
        if (!dir) throw new Error('Expected a build output directory')
        const publicRoot = resolve('public')
        cpSync(publicRoot, dir, {
          recursive: true,
          filter: source => source !== resolve(publicRoot, 'notification-sounds'),
        })
      },
    }, iosFull && {
      // Share the signed-in full client's single provider with the existing
      // iOS membership gate. Do not create an independent Auth session.
      name: 'ios-membership-client',
      enforce: 'pre',
      resolveId(source, importer) {
        const owner = importer?.replaceAll('\\', '/')
        if (owner?.endsWith('/apps/streamlined/src-overrides/lib/auth.ts') && source === './supabase') {
          return this.resolve('../../../../src/lib/supabase', importer)
        }
        if (!owner?.includes('/src/streamlined/')) return null
        if (source === '../../apps/streamlined/src-overrides/hooks/useAuth') return this.resolve('../hooks/useAuth', importer)
        if (source === '../../apps/streamlined/src-overrides/lib/supabase') return this.resolve('../lib/supabase', importer)
        return null
      },
    }, {
      name: 'full-app-edition-isolation',
      generateBundle(_options, bundle) {
        // Check the modules actually shipped. Rollup also visits the dynamic
        // imports of account controls that are eliminated in the web build.
        const storeModules = [
          'apps/streamlined/src-overrides/lib/auth.ts',
          'apps/streamlined/src-overrides/lib/localMessageOutbox.ts',
          'src/streamlined/StreamlinedMembershipGate.tsx',
          'src/streamlined/StreamlinedPolicies.tsx',
          'src/streamlined/streamlinedPolicyVersion.ts',
          'src/streamlined/membershipAcknowledgement.ts',
          'src/streamlined/nativeCommunity.ts',
          'src/streamlined/localFeaturePreview.ts',
          'src/streamlined/loading/startupHooks.ts',
          'src/streamlined/loading/startupWork.ts',
          'src/streamlined/components/StreamlinedLoadingView.tsx',
          'src/streamlined/components/SignInSettings.tsx',
          'src/streamlined/brand.ts',
          'src/streamlined/assets/shado-round-mark.webp',
        ]
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue
          for (const id of Object.keys(chunk.modules)) {
            const file = id.replace(/\\/g, '/')
            if (!file.includes('/apps/streamlined/') && !file.includes('/src/streamlined/')) continue
            if (iosFull && storeModules.some(name => file.endsWith('/' + name))) continue
            this.error('A streamlined-only module entered the full app: ' + file)
          }
        }
      },
    }],
    // Unity's asset cache is unrelated to Vite and changes heavily during imports.
    server: { watch: { ignored: ['**/native/shadow-checkers-unity/**'] } },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    build: {
      copyPublicDir: false,
      manifest: true,
      // Phaser is loaded only after the user enters Shadow Runner. The build
      // budget verifier below applies a tighter, explicit lazy-chunk exception
      // while keeping the initial route and every other chunk below 525 kB.
      chunkSizeWarningLimit: 1550,
      rollupOptions: {
        output: {
          manualChunks(id) {
            // Babylon's shader imports share Vite's preload helper with app routes.
            // Keep that tiny helper outside the lazy engine to avoid an eager edge.
            if (id.includes('vite/preload-helper')) return 'vite-preload-helper'
            if (!id.includes('node_modules')) {
              // The opening and both endings share one cinematic chunk
              // alongside the lazy chess scene, outside the chat entry.
              if (/\/src\/features\/games\/shadow-chess\/visuals\/(?:storm-court|chronicle|epilogue(?:-standards|-wings)?)\.js$/.test(id.replace(/\\/g, '/'))) {
                return 'chess-court'
              }
              return undefined
            }

            const packageName = getPackageName(id)

            if (packageName === 'emoji-picker-react') {
              return 'emoji-picker-react'
            }

            if (['react', 'react-dom', 'react-is', 'scheduler'].includes(packageName)) {
              return 'vendor-react'
            }

            if (packageName.startsWith('@supabase/')) {
              return 'vendor-supabase'
            }

            if (packageName === 'framer-motion') {
              return 'vendor-motion'
            }

            if (packageName === 'phaser') {
              return 'vendor-phaser'
            }

            // Chess also uses Babylon when Circuit is disabled; keep both games lazy.
            if (packageName.startsWith('@babylonjs/')) {
              const modulePath = id.replace(/\\/g, '/')
              // Preserve the engine's native shader imports instead of pulling
              // both WebGL and WebGPU shader libraries into its launch chunk.
              if (modulePath.includes('/Shaders/') || modulePath.includes('/ShadersWGSL/')) return undefined
              if (modulePath.includes('/loaders/')) return 'chess-gltf'
              if (modulePath.includes('/Materials/PBR/')) return 'chess-pbr'
              if (modulePath.includes('/Layers/')) return 'chess-effects'
              return 'vendor-babylon'
            }

            if (shadoLiveRealEnabled && (packageName === 'livekit-client' || packageName.startsWith('@livekit/'))) {
              return 'vendor-livekit'
            }

            return undefined
          },
        },
      },
    },
  }
});

// Only the checked-out source can set a lower bound on the deployed build's
// age. Local builds and archives without Git retain the original restart gate.
function checkedOutCommitTime(commit?: string) {
  if (!commit || !/^[a-f0-9]{40}$/.test(commit)) return 0
  try {
    const [head, seconds] = execFileSync('git', ['show', '-s', '--format=%H %ct', 'HEAD'], {
      encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().split(' ')
    const time = Number(seconds) * 1000
    return head === commit && Number.isSafeInteger(time) && time > 0 && time <= Date.now() ? time : 0
  } catch {
    return 0
  }
}

function getPackageName(id: string) {
  const normalized = id.replace(/\\/g, '/')
  const parts = normalized.split('/node_modules/')
  const packagePath = parts[parts.length - 1] || ''
  const [scopeOrName, scopedName] = packagePath.split('/')

  if (scopeOrName?.startsWith('@') && scopedName) {
    return `${scopeOrName}/${scopedName}`
  }

  return scopeOrName || ''
}
