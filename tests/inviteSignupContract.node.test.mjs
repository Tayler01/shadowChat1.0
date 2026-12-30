import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const migration = name => readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')
const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0')
const [admin, deputy, member, joining, request] = [1, 2, 3, 4, 5].map(id)
const address = 'member@example.invalid'

test('invite signup enforces the Auth hook, operator roles, single use and private history', async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } })
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows
  const as = (role, user = '') => db.exec(`reset role; set request.jwt.claim.sub = '${user}'; set role ${role};`)
  const create = async (email = null) => (await rows('select * from public.create_signup_invite($1)', [email]))[0]
  const revoke = invite => rows('select * from public.revoke_signup_invite($1, $2)', [invite.id, 'Cancelled'])
  const list = () => rows('select * from public.list_signup_invites()')
  const validate = async (code, email = address) => {
    const event = { user: { id: joining, email, user_metadata: { invite_code: code } }, metadata: { uuid: request } }
    return (await rows('select public.hook_validate_signup_invite($1::jsonb) result', [JSON.stringify(event)]))[0].result
  }
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role; create role supabase_auth_admin;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
      create table public.users (id uuid primary key, username text, display_name text);
      create table public.user_roles (user_id uuid primary key, role text);
      insert into public.users(id) values ('${admin}'), ('${deputy}'), ('${member}');
      insert into public.user_roles values ('${admin}','admin'), ('${deputy}','sub_admin');
    `)
    const roles = await migration('20260501233924_admin_roles_foundation.sql')
    await db.exec(roles.slice(roles.indexOf('CREATE OR REPLACE FUNCTION public.is_app_operator('),
      roles.indexOf('CREATE OR REPLACE FUNCTION public.get_my_admin_role(')))
    await db.exec(await migration('20260602012149_invite_only_signup_auth.sql'))
    await db.exec(await migration('20260602013640_lock_signup_invite_rpc_acl.sql'))

    await as('authenticated', admin)
    const locked = await create('  MeMbEr@Example.invalid ')
    assert.equal(locked.locked_email, address)
    assert.equal(locked.expires_at - locked.created_at, 24 * 60 * 60 * 1000)
    assert.match(locked.invite_code, /^[A-F0-9]{6}(-[A-F0-9]{6}){5}$/)
    await assert.rejects(create('incomplete@'), /valid email/)
    const expired = await create()
    assert.equal(expired.locked_email, null)

    await as('authenticated', deputy)
    const cancelled = await create()
    const revoked = (await revoke(cancelled))[0]
    assert.equal(revoked.revoked_by, deputy)
    assert.equal((await list()).length, 3)
    assert.equal('code_hash' in revoked || 'invite_code' in revoked, false)
    await db.exec('reset role')
    await rows(`update private.signup_invites set created_at = now()-interval '25 hours',
      expires_at = now()-interval '1 hour' where id=$1`, [expired.id])

    for (const role of ['anon', 'authenticated', 'service_role']) {
      await as(role, role === 'authenticated' ? member : '')
      const denial = role === 'authenticated' ? /Admin role required/ : /permission denied/
      await assert.rejects(create(), denial)
      await assert.rejects(revoke(locked), denial)
      await assert.rejects(list(), denial)
      await assert.rejects(validate(locked.invite_code), /permission denied/)
      for (const query of [
        'select code_hash from private.signup_invites',
        'select * from private.signup_invite_redemptions',
        "select private.validate_signup_invite_for_auth_hook('{}'::jsonb)",
      ]) await assert.rejects(rows(query), /permission denied/)
    }

    await as('supabase_auth_admin')
    for (const [code, email, reason] of [
      [undefined, address, /valid invite/i],
      ['invalid'.repeat(6), address, /invalid/i],
      [expired.invite_code, address, /expired/i],
      [cancelled.invite_code, address, /revoked/i],
      [locked.invite_code, 'other@example.invalid', /different email/i],
    ]) {
      const { error } = await validate(code, email)
      assert.equal(error.http_code, 403)
      assert.match(error.message, reason)
    }
    await db.exec('reset role')
    assert.deepEqual(await rows('select * from private.signup_invite_redemptions'), [])
    assert.deepEqual(await rows('select id from private.signup_invites where redeemed_at is not null'), [])
    assert.deepEqual(await rows('select id from auth.users union select id from public.users where id=$1', [joining]), [])

    await as('supabase_auth_admin')
    const compact = locked.invite_code.toLowerCase().replaceAll('-', '')
    assert.deepEqual(await validate(compact, address.toUpperCase()), {})
    const retry = await validate(locked.invite_code)
    assert.equal(retry.error.http_code, 403)
    assert.match(retry.error.message, /already been used/i)
    await db.exec('reset role')
    const metadata = { username: 'newmember', invite_code: compact, inviteCode: compact, signup_invite_code: compact }
    const [created] = await rows('insert into auth.users values ($1,$2) returning raw_user_meta_data', [joining, JSON.stringify(metadata)])
    assert.deepEqual(created.raw_user_meta_data, { username: 'newmember' })
    assert.deepEqual(await rows('select invite_id, redeemed_by, redeemed_email, redemption_request_id from private.signup_invite_redemptions'),
      [{ invite_id: locked.id, redeemed_by: joining, redeemed_email: address, redemption_request_id: request }])

    await as('authenticated', admin)
    await assert.rejects(revoke(locked), /Redeemed invites cannot be revoked/)
    const history = await list()
    assert.deepEqual(history.map(row => row.status).sort(), ['expired', 'redeemed', 'revoked'])
    assert.equal(history.some(row => 'code_hash' in row || 'invite_code' in row), false)
    assert.equal(history.find(row => row.id === locked.id).redeemed_by_email, address)
  } finally {
    await db.close()
  }
})
