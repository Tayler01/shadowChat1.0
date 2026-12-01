# Realtime Push Notifications Plan

## November 25, 2026 notification rebuild

Install the notification migrations on each community before deploying the delivery workers and clients. The new `notification_v2_runtime_config.rich_presentation_enabled` setting defaults to `false`. It controls scoped native enrichment separately from ordinary notification delivery. Verify a capable signed binary against a test community on a phone before enabling enrichment in the production community. Turning the setting off restores generic scoped pushes.

Scoped native enrollment v3 and credential-bound reconciliation explicitly register `rich_notification_version = 1`. Older registrations clear that capability on re-enrollment. Full previews can include a photo from the sender's public profile folder and an authorized signed ShadowPin thumbnail from the same community. Private mode omits sender details and actions. The actions opt-in is separate from media. An unread event can still reach background devices after its foreground sibling presents it. The worker treats a foreground lease as a brief opportunity to present and checks the exact installation's confirmed receipt before suppression.

A newer iPhone can separately enroll in presentation arbitration using its scoped installation credential. Just before the app paints an alert or the worker submits to Expo, the database reserves one surface for that event on that phone. Other phones retain their own delivery decisions. An iPhone that explicitly suppresses an incoming system alert while active can hand that event to its app. The same pending app request can recover a lost reply using its request ID until the app confirms display.

For an enrolled iPhone, a lost response, HTTP 5xx, or incomplete Expo ticket leaves delivery uncertain. The worker keeps the system reservation and skips an automatic resend. A definite rate limit or individual retryable rejection permits a bounded retry. A crash between reservation and presentation can leave the event visible only in unread history. Earlier native clients retain their existing retry policy. Verify foreground, lock-screen transitions and two-device behavior on a signed iPhone build before rollout.

Push audio and Android vibration are independent account preferences, initially enabled. A saved event tone takes precedence over the category tone and then the event default. Muting push audio still delivers the alert and badge. iOS sends a bundled WAV for app tones, the OS default for the explicit System Default choice, and no sound for Silent. Apple controls lock-screen haptics. New Android binaries can vibrate silently or play a tone without vibration. Earlier Android binaries follow their installed notification channels. Browsers use their platform tone and suppress both sound and vibration on a silent notification. The foreground sound setting applies separately while the app is open.

## Documentation Status - September 30, 2026

The August 4 containment remains the permanent boundary for the old database
workers. The v2 response collector had continued scanning `pg_net` responses
while delivery was disabled and accumulated work that starved app boot, auth,
Realtime, and message inserts. Those collectors and all native/TestFlight
workers remain paused.

The September 30 native repair adds a separate, default-paused bounded canary
schedule and a replacement worker/claim path. Its account/category/watermark
gates run before native projection or dispatch, and the legacy insertion
dispatcher is removed. No old native schedule or response collector is resumed.
See [bounded native canary and validation](features/native-notification-canary-2026-09-30.md).
Physical TestFlight enrollment and delivery remain separate release checks.

The active Web Push fallback is the bounded database `pg_cron`/`pg_net` path,
restored by `20260805135200_enable_bounded_web_push_recovery_cron.sql` and
verified read-only on September 30. It runs once per minute with a shared-secret
Edge guard, a singleton lease, batch size five, three-attempt ceiling, bounded
concurrency, and eight-second provider timeouts. The older Netlify scheduler
is disabled. Cron success measures HTTP enqueue, not device receipt.

The September 30 implementation adds a per-device delivery ledger, current
conversation-mute checks on recovery, privacy/media policy before encryption,
and an idle queue gate before Vault/HTTP work. Client changes preserve explicit
device disable intent, fence async work by account/settings generation, coalesce
preference/installation/badge requests, retain known badge counts on failures,
and recover canonical events when foreground service-worker suppression occurs.
See [implementation and validation evidence](features/notification-reliability-2026-09-30.md).
At implementation time these changes are locally validated; release evidence
must establish production rollout and physical-device receipt separately.

Recipient-owned events, foreground alerts, unread/read state, exact counts,
launcher badges, routes, and immediate Web Push remain independent and active.

This file documents the notification architecture shipped in Release A rather
than only the original plan. The deployed release includes targeted
General Chat/DM delivery, ShadowPin events, master and type controls, daily
quiet hours, temporary snooze, General Chat mute, private DM conversation
mutes, personal-block suppression, service-worker routing, and recipient-owned
in-app ShadowPin events. The isolated 2.0 trial now also includes server-owned
active-user notifications, per-device foreground suppression, exact read
clearing, and a unified launcher badge. Normal-device delivery proof remains
pending; use the latest workflow and health manifest for release identity.

The July 17 candidate replaces the remaining feature-local presenters with one
foreground coordinator, adds universal visible-client suppression in the
service worker and push worker, creates a durable delivery-job/retry ledger,
normalizes exact routes and category badges, adds a Catch-Up notification
inbox, rebuilds notification settings, mirrors Shado Live into the canonical
ledger, and adds server-authored Shadow Checkers turn events. See
[NOTIFICATION_RELIABILITY_REBUILD_2026-07-17.md](./NOTIFICATION_RELIABILITY_REBUILD_2026-07-17.md).
It is locally accepted but not deployed.

The additive Notification Presentation v2 candidate now adds the canonical
presentation envelope, privacy modes, per-category sounds, original native
sound pack, rich actor/media presentation, installation-scoped native tokens,
per-install receipts, Expo delivery worker, and Expo client registration and
routing. It deliberately leaves `notification_events` as the only unread/read
and badge authority. Its named-account canary was paused on July 24 after
notification fan-out contributed to production database contention; Web Push,
recipient-owned events, unread/read state, and badges remain active. See
[NOTIFICATION_PRESENTATION_V2_2026-07-18.md](./NOTIFICATION_PRESENTATION_V2_2026-07-18.md).

## Goal

Add user-facing realtime notifications that work across:

- iPhone
- Android
- Windows

for this existing ShadowChat web app.

The plan should support:

- foreground in-app realtime notifications
- background push notifications
- click-through into the correct conversation or message context
- notification preferences and opt-in controls

## Recommended Delivery Model

Use a two-layer notification system:

1. In-app realtime notifications
2. Web Push notifications for background delivery

This is the right fit for the current stack because:

- the app already uses Supabase realtime subscriptions
- the app is already deployed as a web app on Netlify
- the backend source of truth already lives in Supabase

## Platform Reality

### iPhone

Use Web Push for installed Home Screen web apps.

Important limitation:

- iPhone web push requires the web app to be installed to the Home Screen
- do not promise generic browser-tab push on iPhone
- Home Screen icon badges are best-effort and require notification permission; users can disable badge display in iOS notification settings

### Android

Use standard Web Push with service workers.

This is the strongest browser/PWA path.

### Windows

Use standard Web Push in supported browsers and PWAs.

This covers the Windows requirement without introducing a native Windows app.

## Product Scope

The active product supports independently controlled delivery for direct
messages, mentions, replies, reactions, every General Chat message, Hype, new
ShadowPin posts, ShadowPin comments, ShadowPin replies, and eligible active-user
returns. Group and reaction delivery are default-on for new or untouched
preference rows; deliberate existing opt-outs are preserved.

## Current State In This Repo

Relevant existing pieces:

- [src/hooks/useMessageNotifications.tsx](/C:/repos/chat2.0/src/hooks/useMessageNotifications.tsx:1) already shows foreground toast notifications for incoming DMs
- [src/components/notifications/MessageNotification.tsx](/C:/repos/chat2.0/src/components/notifications/MessageNotification.tsx:1) already renders a desktop-style toast UI
- [src/components/settings/SettingsView.tsx](/C:/repos/chat2.0/src/components/settings/SettingsView.tsx:1) exposes push notification setup and status
- [public/sw.js](/C:/repos/chat2.0/public/sw.js:1) handles Web Push display, notification click routing, and app badge updates
- [public/manifest.webmanifest](/C:/repos/chat2.0/public/manifest.webmanifest:1) defines the installed app identity
- [supabase/functions/send-push/index.ts](/C:/repos/chat2.0/supabase/functions/send-push/index.ts:1) delivers Web Push with VAPID
- [src/components/notifications/AppBadgeSync.tsx](/C:/repos/chat2.0/src/components/notifications/AppBadgeSync.tsx:1) mirrors the server-owned unified unread total to the installed app icon when supported

Shipped in Release A:

- privacy-safe aggregate delivery results (`deliveredCount`,
  `removedSubscriptions`, `attemptedCount`, and `retryableFailures`)
- permanent invalid-subscription cleanup without returning endpoint, database
  id, recipient id, or per-subscription results to the caller
- retryable `503` responses for transient provider failures and failed-claim
  release so a later request can reacquire the idempotency key
- two bounded client retries for network, `409`, and `5xx` Function failures;
  permanent `4xx` responses are not retried

Still open after the isolated trial gate:

- physical iPhone Home Screen and Android installed-PWA proof for foreground
  presence, background presence push, notification-center clearing, and the
  launcher badge
- richer operator-only notification diagnostics and delivery observability
  that preserve subscription and recipient privacy

## Architecture

### Foreground Notifications

Keep the current Supabase realtime approach for foreground sessions.

Rules:

- if the user is actively viewing the relevant conversation, suppress foreground toast
- if the user is in-app but not in the relevant conversation, show toast
- do not also send a background push if the user is clearly active in the app on the same device

### Background Notifications

Use Web Push.

Flow:

1. Browser registers a service worker
2. Browser requests notification permission
3. Browser creates a `PushSubscription`
4. Client stores the subscription in Supabase
5. The message sender path or bridge Edge Function dispatches a notification-worthy event
6. The `send-push` Edge Function sends Web Push using VAPID
7. Service worker receives push and shows a notification
8. Notification click opens the app and routes to the right screen
9. The app and service worker update the app icon badge from the preference-gated unified unread count when the Badging API is available

## PWA Requirements

Current required pieces:

- `manifest.webmanifest`
- service worker file
- service worker registration at app bootstrap
- app icons and badges

The app does not need offline-first behavior to launch push notifications, but it does need:

- secure origin
- service worker
- notification permission flow

## Data Model

### `push_subscriptions`

Purpose:

- store one subscription per user per browser/device instance

Columns:

- `id uuid primary key`
- `user_id uuid not null references auth.users(id) on delete cascade`
- `endpoint text not null`
- `p256dh text not null`
- `auth text not null`
- `platform text not null`
- `device_label text null`
- `user_agent text null`
- `last_seen_at timestamptz not null default now()`
- `foreground_until timestamptz null`; a visible installed/browser client
  refreshes this short lease so only that device is excluded from presence push
- `enabled boolean not null default true`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Constraints:

- unique on `endpoint`

RLS:

- users can read their own subscriptions
- users can insert their own subscriptions
- users can update/delete their own subscriptions

### `notification_preferences`

Purpose:

- persist user-level notification settings

Columns:

- `user_id uuid primary key references auth.users(id) on delete cascade`
- `push_enabled boolean not null default false`
- `notifications_enabled boolean not null default true`
- `dm_enabled boolean not null default true`
- `mention_enabled boolean not null default true`
- `reply_enabled boolean not null default true`
- `reaction_enabled boolean not null default true`
- `group_enabled boolean not null default true`
- `hype_enabled boolean not null default true`
- `shadow_pin_new_post_enabled boolean not null default true`
- `shadow_pin_comment_enabled boolean not null default true`
- `shadow_pin_reply_enabled boolean not null default true`
- `presence_in_app_enabled boolean not null default true`
- `presence_push_enabled boolean not null default true`
- `presence_notification_scope text not null default 'connections'`;
  `connections | all`
- `badge_dm_enabled boolean not null default true`
- `badge_group_enabled boolean not null default true`
- `badge_interactions_enabled boolean not null default true`
- `badge_connections_enabled boolean not null default true`
- `badge_shadow_pin_enabled boolean not null default true`
- `general_chat_muted boolean not null default false`
- `quiet_hours_start time null`
- `quiet_hours_end time null`
- `quiet_hours_timezone text not null default 'UTC'`
- `mute_until timestamptz null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

RLS:

- users can read/insert/update their own row

### `notification_conversation_mutes`

Purpose:

- store private per-user DM conversation push mutes
- preserve the conversation and message history while delivery is muted

Columns:

- `user_id uuid references public.users(id)`
- `conversation_id uuid references public.dm_conversations(id)`
- `muted_until timestamptz null`; null means muted until the user removes the row
- timestamps

RLS allows only the owning participant to read or mutate their mute row. The
current UI exposes an indefinite mute toggle in the DM header.

### `notification_events`

Purpose:

- audit log, dedupe, and retry support

Columns:

- `id uuid primary key`
- `user_id uuid not null`
- `type text not null`
- `entity_id uuid not null`
- `conversation_id uuid null`
- `message_id uuid null`
- `payload jsonb not null`
- `dedupe_key text not null`
- `sent_at timestamptz null`
- `read_at timestamptz null`
- `created_at timestamptz not null default now()`

Constraints:

- unique on `dedupe_key`

`notification_events` is in the Supabase Realtime publication as of
`20260710044500_publish_notification_events_realtime.sql`. RLS continues to
limit SELECT and live INSERT delivery to the event recipient.

### Active-user eligibility and cooldown

`presence_notification_state`, `presence_activation_events`, and
`presence_notification_cooldowns` are server-owned and expose no browser table
grants. A tracked member is eligible after at least 15 minutes without a
foreground heartbeat. Each recipient/actor pair can produce at most one event
per rolling hour. Recipient scope, reciprocal personal blocks, invisible
presence, global push suppression, and per-device foreground leases are
enforced server-side. Presence awareness is intentionally excluded from the
launcher badge.

### Unified launcher badge and exact read clearing

`get_app_badge_state(uuid)` returns the caller-owned total plus DM, General
Chat, interaction, Connection, and ShadowPin category counts. The database
keeps the uncapped total; clients display at most `99`. DM and General Chat
read RPCs advance only through the last presented message. The service worker
closes matching active notifications after successful read persistence instead
of clearing everything when the app merely opens. Connection and ShadowPin
events remain unread until their destination is opened; a toast appearing is
not a read action.

## Event Types

Current event types include:

- `dm_message`
- `group_message`
- `mention`
- `reply`
- `reaction`
- `hype_event`
- `shadow_pin_post`
- `shadow_pin_comment`
- `shadow_pin_reply`

Payload should include enough data for rendering without another blocking fetch:

- title
- body
- icon
- avatar_url
- conversation_id
- message_id
- route
- sender display name
- type

Example payload:

```json
{
  "type": "dm_message",
  "title": "Smoke User Two",
  "body": "hey are you around?",
  "conversation_id": "uuid",
  "message_id": "uuid",
  "route": "/?view=dms&conversation=uuid",
  "icon": "https://...",
  "tag": "dm-conversation-uuid"
}
```

## Backend Strategy

### Supabase `send-push` Edge Function

Implementation:

- `supabase/functions/send-push/index.ts`
- `supabase/functions/_shared/notification-delivery.ts`

Responsibilities:

- validate the signed-in caller and load the referenced source entity instead
  of trusting recipient/title/body data from the browser
- fetch matching subscriptions for the target user
- enforce type preferences, master mute, temporary snooze, timezone-aware quiet
  hours, General Chat mute, DM conversation mute, self-suppression, and personal
  blocking
- send Web Push with VAPID
- prune permanently invalid subscriptions; keep transient provider failures for
  retry
- create/update deterministic `notification_events` delivery evidence
- return only aggregate delivery counts, never subscription endpoints/ids,
  recipient ids, or raw provider result arrays
- return `503` when any provider failure is retryable and release the Edge
  idempotency claim instead of recording a false completion

### Trigger Source

The active chat/DM/ShadowPin client sends a best-effort `send-push` request only
after the source mutation succeeds. The Function re-reads the message,
reaction, Hype event, pin, or comment and resolves eligible recipients on the
server. ShadowPin database triggers also create recipient-owned in-app events;
deterministic dedupe keys prevent duplicate event rows when background delivery
processes the same source entity. A new-post event is created only when a pin
first reaches its visible `processing_status = 'ready'` state, not when a raw
processing row is inserted.

## Client-Side Responsibilities

### `usePushNotifications`

The current client hook handles:

- feature detection
- permission state
- service worker registration
- push subscription lifecycle
- storing/updating subscription records
- syncing settings UI with backend preferences

Public API should look roughly like:

```ts
{
  supported: boolean
  permission: NotificationPermission | 'unsupported'
  subscribed: boolean
  loading: boolean
  enablePush: () => Promise<void>
  disablePush: () => Promise<void>
}
```

### App Bootstrap

At startup:

- register the service worker
- read the current push permission state
- do not prompt immediately on first load

### Settings UX

The current notification settings surface in:

- [src/components/settings/SettingsView.tsx](/C:/repos/chat2.0/src/components/settings/SettingsView.tsx:1)

includes:

- device-specific push subscription toggle and setup guidance
- master delivery toggle
- DM, mention, reply, reaction, every-message General Chat, Hype, and three
  ShadowPin type toggles
- General Chat mute
- timezone-aware daily quiet hours
- one-hour/eight-hour temporary snooze and immediate resume
- per-DM conversation mute in the thread header
- install guidance on iPhone if push is unsupported in the current mode

## Service Worker Responsibilities

The service worker:

- handles `push`
- handles `notificationclick`
- optionally handles badge updates later

### `push` event

- parse payload
- show notification
- set `tag` for dedupe/replacement behavior
- set `data` with route metadata

### `notificationclick` event

- close notification
- focus existing app tab if present
- otherwise open a new tab
- route to DM or message target using the payload route/data

## Delivery Rules

### Suppression

Do not send push when:

- the sender is the same as the recipient
- the recipient disabled that notification type
- the recipient disabled all notifications or has an active temporary snooze
- the event falls inside the configured daily quiet-hours window
- a General Chat event is covered by the General Chat mute
- a DM event is covered by that recipient's conversation mute
- either user has personally blocked the other

### Dedupe

Use deterministic `dedupe_key` values like:

- `dm:<message_id>:<user_id>`
- `mention:<message_id>:<user_id>`
- `reply:<message_id>:<user_id>`
- `reaction:<message_id>:<emoji>:<user_id>`
- `shadow_pin_post:<image_id>:<user_id>`
- `shadow_pin_comment:<comment_id>:<user_id>`
- `shadow_pin_reply:<comment_id>:<user_id>`

### Expired subscriptions

When push delivery reports a dead subscription:

- disable or delete the subscription row

### Retry

The client invocation helper retries only transport failures, `409`, and `5xx`
responses after 250 ms and 1,000 ms. The Function classifies provider `408`,
`429`, `5xx`, and network exceptions as retryable; invalid endpoints or
subscriptions and provider `400`, `401`, `403`, `404`, or `410` responses are
removed and are not retried.

## Security

- never send push directly from the browser using private VAPID keys
- keep VAPID private key only in Supabase secrets
- validate all `user_id` writes for subscriptions via RLS
- do not trust raw client payloads for notification events
- do not expose push endpoints, subscription ids, recipient ids, or raw
  provider responses in Function results

## Secrets

Add Supabase secrets for:

- `WEB_PUSH_PUBLIC_KEY`
- `WEB_PUSH_PRIVATE_KEY`
- `WEB_PUSH_SUBJECT`

The public key is also exposed to the client as:

- `VITE_WEB_PUSH_PUBLIC_KEY`

## Milestones

### Milestone 1: PWA foundation - implemented

- add manifest
- add service worker
- add registration code
- add icon assets

### Milestone 2: Subscription plumbing - implemented

- add `push_subscriptions`
- add `notification_preferences`
- implement `usePushNotifications`
- wire settings toggle to real backend state

### Milestone 3: DM push MVP - implemented

- add `notification_events`
- create event creation path for incoming DMs
- deliver through the `send-push` Edge Function
- deliver DM notifications end to end

### Milestone 4: Mentions and replies - shipped in Release A

- detect mentions in group chat
- add reply notification generation
- add preference checks

### Milestone 5: Reactions and delivery controls - shipped in Release A

- add reaction notifications
- add quiet hours
- add dedupe tuning
- add notification history UI if desired

### Milestone 6: ShadowPin and conversation controls - shipped in Release A

- new-post, comment, and reply events
- recipient-owned Realtime in-app delivery
- global, General Chat, and per-DM-thread mutes
- reciprocal personal-block suppression
- normal-device delivery proof still pending

### Milestone 7: Delivery privacy and bounded retry - shipped in Release A

- privacy-safe aggregate delivery responses
- permanent invalid-subscription pruning
- transient provider `503` status and idempotency-claim release
- bounded client retry for transport, conflict, and server failures
- focused retry/privacy contract tests

## Testing Matrix

### Functional

- DM push while app is closed
- DM push while app is backgrounded
- no push when viewing active DM
- mention push from group chat
- reply and General Chat/DM reaction push
- new ShadowPin post, pin comment, and pin reply in-app event plus push
- master mute, General Chat mute, DM conversation mute, quiet hours, and snooze
- reciprocal block suppresses every matching event
- push click routes correctly
- disable push and verify no delivery

### Device Coverage

- iPhone Home Screen installed web app
- Android Chrome
- Windows Chrome
- Windows Edge

### Failure Cases

- revoked permission
- expired subscription
- duplicate subscription rows
- multiple devices for same user
- offline/transient provider retry path without duplicate event rows
- permanent `4xx` failure does not loop
- Function response contains no endpoint, subscription, or recipient identifiers

## Repo-Level Source Map

1. Schema and function work
   - `supabase/migrations/...`
   - `supabase/functions/send-push/...`
   - `supabase/functions/_shared/notification-delivery.ts`

2. Client platform plumbing
   - `src/lib/push.ts`
   - `src/hooks/usePushNotifications.ts`
   - `src/main.tsx` or app bootstrap registration
   - `public/manifest.webmanifest`
   - `public/sw.js` or equivalent worker entry

3. Settings integration
   - `src/components/settings/SettingsView.tsx`

4. Event generation and suppression logic
   - DM/message hooks
   - auth/user presence helpers

## Remaining Recommendation

Keep Web Push and recipient-owned Supabase events as the web/PWA contract.
Monitor the bounded `shadowchat-web-push-recovery` Supabase Cron job without
reactivating the former recovery, native delivery, receipt, or response-
collector jobs. Run the full
preference/block/mute and foreground/background matrix on one installed iPhone
Home Screen app and one Android PWA. A later native APNs/FCM layer should reuse
the same server-side event eligibility and preference contract rather than
creating an independent notification policy.
