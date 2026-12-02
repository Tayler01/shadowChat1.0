import test from 'node:test'
import assert from 'node:assert/strict'
import {assemble, publicEnvironment} from '../scripts/full-web-publisher.mjs'

const project = 'shsqqouecvdoifzufkqm'
function settings(role = 'anon') {
  const jwt = Buffer.from(JSON.stringify({ref:project, role})).toString('base64url')
  return Object.entries({
    VITE_SUPABASE_URL:'https://' + project + '.supabase.co',
    VITE_SUPABASE_ANON_KEY:'x.' + jwt + '.x',
    VITE_WEB_PUSH_PUBLIC_KEY:Buffer.alloc(65,1).toString('base64url'),
    PRIVATE_SECRET:'never exported',
  }).map(([key,value]) => ({key, values:[{context:'all',value}]}))
}

test('exports only the reviewed public configuration for the member project', () => {
  assert(!Object.hasOwn(publicEnvironment(settings()), 'PRIVATE_SECRET'))
  assert.throws(() => publicEnvironment(settings('service_role')))
  assert.throws(() => publicEnvironment([...settings(), {key:'VITE_NEW',values:[]}]))
})

test('retains prior static files and reviewed hosting configuration while rotating generated bundles', () => {
  const config = '6c2107eeee42629d56b4fa4700e8a1d62d849e52'
  const prior = {'netlify.toml':config, 'assets/old.js':'1', 'legacy.txt':'2'}
  const built = {'assets/new.js':'3', 'netlify.toml':'4'}
  assert.deepEqual(assemble(prior,built), {'assets/new.js':'3','legacy.txt':'2','netlify.toml':config})
  assert.throws(() => assemble({...prior,'netlify.toml':'unknown'},built))
})
