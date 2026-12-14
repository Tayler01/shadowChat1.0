import { createEdgeHandler } from './handler.mjs'

function required(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error('Missing server setting ' + name)
  return value
}

const supabaseUrl = required('SUPABASE_URL')
const handler = createEdgeHandler({
  supabaseUrl,
  anonKey: required('SUPABASE_ANON_KEY'),
  serviceKey: required('SUPABASE_SERVICE_ROLE_KEY'),
})

// Supabase owns the listener. The local test process can bind a dedicated
// loopback-only port when both services run on the development machine.
const port = Deno.env.get('SHADOW_CHESS_LISTEN_PORT')
if (port && new URL(supabaseUrl).hostname === '127.0.0.1') {
  Deno.serve({ hostname: '127.0.0.1', port: Number(port) }, handler)
} else {
  Deno.serve(handler)
}
