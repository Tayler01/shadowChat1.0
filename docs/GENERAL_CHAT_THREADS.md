# True General Chat Threads

## Status

November16 streamlined TestFlight checkpoint preparation: streamlined replies
render in the main feed; full web's thread surface and canonical reply/projection
contracts remain unchanged. Parent/mapping cache budgets retain the loaded
working set to avoid eviction/refetch loops during deep history paging. Fetched
parents are scoped per viewer (DMs also per conversation) and visibility changes
invalidate them. Read intent is saved as reader-scoped IDs/timestamps before
cursor RPCs, then resolved in batches independently of the next loaded window
and handed to the existing thread-clear queue. Failed lookups back off and
resume; pending intent is not silently truncated. Local storage persistence is
best effort when storage is unavailable/full. Reverse-block discovery still
depends on recovery/timed revalidation; deleted DM parents are not reconstructed.
Build34 preparation is not proof of Apple availability or physical-device QA.
Release regression checks also cover restored target windows already at the
newest edge: incoming roots/replies append when following the bottom, regardless
of the window's original loading mode. Historical or deliberately paused windows
keep new messages pending without losing the user's place.
The existing quick-reaction rail is suppressed while a message action menu is
open in streamlined group chat and DMs, keeping Reply reachable. This small
separation repair is not the planned Message Focus/menu redesign.

Wave Two Candidate 2 is implemented and accepted on
`codex/shadowchat-2.0` as of July 12, 2026. The additive shared-backend
migration and exact thread-aware `send-push` route are deployed; the 2.0
frontend remains isolated from production `main` until the full Wave Two
release gate.

## Product Contract

- The ShadowChat 2.0 General Chat feed shows only root messages. Replies live
  in a focused thread so active conversations do not crowd the room.
- A root with replies shows a compact `View thread` summary with reply count,
  unread count, and a small bounded participant preview.
- Replying from the main feed opens the thread. Replying to a reply remains in
  that thread and preserves the direct-parent preview without creating visual
  nesting levels.
- Phones use a full-height, safe-area-aware sheet with the shared mobile chat
  footer: the thread composer stays attached to the software keyboard and the
  primary bottom navigation remains available below it. Desktop uses the same
  surface as a right-side drawer with an inline composer.
- The thread presents the starting message, chronological replies, bounded
  older-page loading, and a `new replies` affordance when realtime content
  arrives while the member is away from the bottom.
- Exact routes use
  `?view=chat&thread=<canonical-root-id>&message=<exact-message-id>`. Opening a
  reply route resolves the root and focuses the exact reply. Closing an
  in-app-opened thread uses browser Back; a cold route closes by replacing the
  thread parameters.
- Existing edit, delete, reactions, attachments, GIFs, moderation, blocking,
  search, saves, push notifications, and direct reply previews remain part of
  the General Chat message contract.
- Thread message action menus render above the sheet layer, so the three-dot
  controls remain visible and usable instead of opening behind the thread.

## Streamlined Edition: Inline Linked Replies

The streamlined edition (`apps/streamlined`) is a deliberate presentation
exception, approved in the build 33 UI rework. It applies only to that edition;
everything else in this document, including the Product Contract above, still
describes the full app. The canonical data, server functions, projection,
push routes and security rules below are unchanged and shared by both editions.

- **Presentation.** Replies appear chronologically in the main General Chat
  feed with one compact quote of their direct parent (`InlineReplyQuote`, also
  used by DMs). There is no Thread sheet, drawer or `View thread` summary, and
  a reply to a reply quotes only its direct parent, so nesting never grows.
- **Reading.** The edition's `useMessages` and `MessageList` overrides read
  `public.messages` as a flat stream for latest, older, newer, pinned, exact
  target and read-cursor windows. They do not call the root-only
  `get_general_chat_threaded_window`, thread summaries, or subscribe to
  `general_chat_thread_replies`. Realtime reply inserts, the local window cache
  and the outbox treat replies like any other message.
- **Replying.** Reply sets the normal composer's reply target. Sending still
  inserts `reply_to`, so the server trigger maintains the projection and the
  full app and older installed clients keep showing the reply in its thread.
- **Parent quotes and privacy.** A parent outside the loaded window is fetched
  by id through an ordinary caller-authorised `messages` read, coalesced into
  batches of at most 100 and held in a bounded cache. A parent the server does
  not return, or whose author is blocked, shows `Original message unavailable`
  with no name, text or thumbnail. Parent deletion clears `reply_to`
  (`ON DELETE SET NULL`); the edition then reads the caller-visible projection
  row for the surviving reply purely as an unavailable-parent marker. It never
  rebuilds content from `parent_message_id`, cached rows or notification
  payloads, and it never writes the projection.
- **Parent cache freshness.** An earlier successful read is not kept as
  authority. A realtime `UPDATE` or `DELETE` for a cached parent, including one
  outside the loaded window, drops that entry at once and re-reads it. A change
  to the viewer's block list or account drops every entry. Realtime recovery
  (reconnect, foreground, resubscribe) re-reads every entry: the cached row is
  shown only until that answer arrives and is dropped if the read fails. A
  block made by the other member reaches this client as no event, so it is
  picked up by the next recovery refresh or by the two-minute timed
  revalidation, whichever comes first. An answer that started before an
  invalidation is discarded.
- **Failed parent reads.** A failed read keeps `Loading original message…`
  while it retries on a timer with backoff (10s, 20s, 40s, 60s). After that it
  shows `Couldn’t load original message. Tap to retry`; tapping, coming back
  online or realtime recovery retries immediately, and the timed revalidation
  retries on its own.
- **DM replies.** DMs use the same quote row. A parent outside the loaded DM
  window is read from `dm_messages` with the same resolver, filtered to the
  open conversation and kept per viewer and conversation, so another
  conversation's row is never requested, kept or shown. A blocked
  conversation shows no quotes and clears the cache. `dm_messages.reply_to` is
  also `ON DELETE SET NULL` (`20260529143000_dm_message_replies.sql`) and DMs
  have no reply projection, so once a DM parent is deleted the surviving reply
  carries no trace of having been a reply. It is shown as an ordinary message;
  nothing is reconstructed from cached rows.
- **Routes.** `?view=chat&thread=<root>&message=<id>` and
  `?view=chat&message=<id>` both open the exact message inline and highlight
  it. URL normalisation drops `thread` with a history replace (a thread-only
  link targets the root), so there is no thread history layer or extra Back
  step. `send-push` keeps emitting the thread route for older clients.
- **Read state.** The server accepts a reply as the `general_chat` cursor. The
  edition still anchors that cursor only on non-reply messages as a
  compatibility choice, because the full app and the launcher badge read it
  against the root-only feed: reading a reply advances it to the latest
  non-reply at or before that reply. A device-local marker remembers replies
  read after the cursor anchor so they do not return under the unread divider.
- **Reply notification clearing.** Each newly read reply thread is cleared
  with the existing `mark_general_notification_events_read_through(reply,
  thread)` call plus a best-effort `general_chat_thread` cursor update. Every
  thread read is queued, one entry per thread (`inlineReplyReadQueue.ts`);
  there is no per-read cap. The queue sends six threads at a time with a short
  gap, skips threads it already cleared through the same reply, and stores
  uncleared entries per reader on the device so a reload does not lose them.
  A failed call stays queued and is retried on a timer with backoff (5s up to
  60s) without needing a new message; after eight failures an entry waits for
  the next reconnect or return to the foreground. Nothing is sent while
  offline. Changing account or leaving General Chat pauses the queue and
  ignores calls still in flight; that reader's entries resume when they
  return. Only replies at or before the read point are ever queued.
- **Known gaps.** The device-local marker and the queue are not synchronised
  across devices, so a reply read on one device can sit below the unread
  divider on another until a newer non-reply message is read. A reply's thread
  is known only after its projection lookup settles; a reply read before that
  is queued as soon as it does, but not if the app is closed first. An
  additive "clear inline" server function would remove both limits; it is a
  shared-backend change and was not made.

## Canonical Data And Compatibility

`public.messages` remains the only canonical General Chat content table.
Existing clients continue to insert `reply_to` and can continue reading
`get_general_chat_message_window` as a flat message stream. Candidate 2 does
not change that RPC signature or require the production frontend to understand
threads.

`public.general_chat_thread_replies` is a server-maintained projection:

- `message_id` identifies a reply and cascades when that reply is deleted.
- `thread_id` is the stable canonical root identifier.
- `thread_started_at` preserves the root ordering key.
- `parent_message_id` preserves the reply's direct-parent relationship.

The insert trigger derives the canonical root from the parent mapping. A reply
to a reply therefore joins the original thread. Clients cannot create or
update mappings, and a reply target cannot be moved after insert. The migration
backfills every existing `reply_to` chain and fails if it cannot map the full
legacy set.

Root deletion intentionally does not delete the conversation. Existing reply
rows and their stable mapping survive, the thread reader returns an
`unavailable` starting-message placeholder, and surviving replies do not
reappear as roots in the 2.0 feed. Deleting an individual reply removes its
mapping through the message foreign key.

## Read APIs

- `get_general_chat_threaded_window(...)` preserves the established centered
  and latest-window behavior but returns only roots. Each root includes an
  RLS-aware `thread_summary`; an exact reply target resolves to its canonical
  root.
- `get_general_chat_thread(...)` returns the visible root or its unavailable
  placeholder plus a bounded chronological reply page. It accepts an exact
  target and `(created_at, id)` keyset cursor for older replies.
- `get_general_chat_thread_read_window(...)` adds a server-owned first-unread
  anchor from the caller's thread cursor, bounded context, complete before/after
  tuple pagination, `has_newer`, and the first unread reply ID. Initial loads use
  read anchoring; explicit latest and forward pages disable re-anchoring.
- `get_general_chat_thread_summaries(uuid[])` accepts at most 50 roots and
  returns visible reply count, unread count, latest reply metadata, and at most
  five recent participants.
- Direct mapping lookup resolves legacy `?view=chat&message=<reply-id>` links
  into the canonical routed thread.

The 2.0 client uses the threaded window when available. The old flat RPC stays
unchanged for the production frontend and is also the compatibility fallback
until the shared additive migration is present.

## Realtime And Read State

The mapping table is in the Supabase Realtime publication. The root feed
subscribes to mapping changes to refresh affected summaries without merging
reply messages back into the main feed. An open thread listens to both its
mapping rows and canonical message changes, then performs a short coalesced
refresh so insert, edit, and delete changes settle through the same RLS-aware
reader. Block visibility is re-evaluated whenever that reader refreshes.

The root feed also treats a canonical reply `messages` insert as a redundant
summary invalidation path: it resolves the server-owned mapping and refreshes
the affected root. This keeps a newly started thread visible immediately if a
mapping-table change event is delayed or missed while Realtime reconnects.

Thread read state reuses owner-private `user_read_cursors` with:

- `surface = 'general_chat_thread'`
- `scope_id = <canonical-root-id>`
- the paired `last_read_at` and `last_read_message_id` ordering key

The client marks the latest visible reply read only while following the bottom
of the thread. Realtime replies received above the bottom increase the local
pending count instead of forcing scroll position.

The cursor table validates known General, General-thread and DM anchors against
caller-visible canonical messages, derives their timestamps on the server, and
prevents tuple regressions through both RPC and direct owner writes. Missing,
blocked or wrong-thread anchors leave the cursor unchanged. DM read-through
similarly treats a missing or inaccessible persisted anchor as a no-op and
returns authoritative remaining unread; it never substitutes a mark-all action.

The root window allows ordered-index paging before enrichment and batches
summaries in groups of at most 50 roots. Pinned results retain their existing
complete-return contract and their summaries use the same batching. The legacy
flat reader and server-owned reply projection remain compatible.

## Security And Privacy

- Canonical `messages` RLS, channel-ban enforcement, author ownership, and
  reciprocal personal-block rules remain authoritative.
- New reply validation rejects missing/self/cyclic targets, immutable-target
  changes, and replies across an existing reciprocal block.
- Existing replies, mappings, counts, participants, and previews are filtered
  through current message visibility. A blocked or otherwise hidden root uses
  the same unavailable placeholder as a deleted root; the API does not reveal
  why it is unavailable.
- Public readers are authenticated `SECURITY INVOKER` functions with an empty
  `search_path`. `PUBLIC` and `anon` execution is revoked.
- Authenticated members receive read-only, RLS-filtered mapping access. Mapping
  writes remain trigger-owned. The only definer helper is private,
  trigger-only, has an empty `search_path`, and is not executable by public
  roles.
- User metadata in roots, replies, summaries, and participants is emitted
  through `user_public_profile_json`; raw `users` rows are not exposed.
- Summary and page sizes are bounded server-side to prevent unbounded scans or
  response payloads.

## Push And Exact Handoffs

General Chat reply push delivery resolves `general_chat_thread_replies` and
uses the canonical thread route. During an additive rollout, a missing mapping
falls back to the legacy exact-message route. Push preference, self,
reciprocal-block, dedupe, retry, and recipient privacy rules remain unchanged.

Search and Library results may still identify any visible canonical message.
When the target is a reply, the app resolves its thread and opens the exact
message rather than showing that reply as a root in the room.

## Required Verification

### Database

`scripts/verify-chat-read-windows-local.sql` exercises first unread outside the
latest page, tied timestamps, forward pages, direct cursor writes, canonical
timestamps, deleted/blocked targets, service reply validation, and read-through
no-op races in a rollback transaction. Use a disposable local database.

- Clean local migration replay and zero database lint/security-advisor
  findings.
- Legacy direct and nested `reply_to` inserts map to one canonical root.
- The legacy flat window still returns roots and replies unchanged.
- The 2.0 window returns roots only and resolves a reply target to its root.
- Summary counts, unread cursor ordering, page order, keyset pagination, and
  batch/page limits are correct.
- Anonymous access and authenticated mapping writes are denied.
- Cycle/target mutation and reciprocal-block reply attempts are denied.
- Existing blocked replies disappear from pages and summaries.
- Root deletion produces an unavailable placeholder while preserving visible
  replies; an individual reply deletion removes only its mapping.

### Product And Realtime

- Focused API, routing, feed-summary, thread-sheet, and push-route tests pass.
- Two authenticated accounts prove main-feed isolation, live reply arrival,
  unread increment/clear, editing/deleting, block refresh, and exact push/search
  handoff.
- Android/Pixel Chromium and iPhone WebKit verify sheet geometry, safe areas,
  the shared bottom navigation, action-menu foreground layering, composer and
  keyboard behavior, 44-48px controls, exact-target focus, Back/cold-close
  behavior, older-page scroll preservation, reduced motion, and no horizontal
  overflow or console/page errors.
- Lint, TypeScript, production build, paused-domain checks, bundle budgets,
  targeted Jest, and the full Jest suite pass.
- Any test-created messages, uploads, notification rows, and Storage objects
  are removed and cleanup is verified.

## Operational Notes

- Apply the migration before deploying the 2.0 frontend. The old production
  frontend remains functional before and after that additive migration.
- Do not write `general_chat_thread_replies` from application code or reuse it
  as a second content store.
- Do not remove or change `reply_to` or the legacy flat-window RPC while the
  production frontend remains on the old contract.
- Treat mapping publication, thread read cursors, and the open-thread channels
  as realtime-sensitive when changing this feature.
- Checkpoint evidence is recorded in
  [docs/SHADOWCHAT_2_0_WAVE_TWO.md](C:/repos/chat2.0/docs/SHADOWCHAT_2_0_WAVE_TWO.md:1)
  and [docs/qa/mobile-pwa-qa-log.md](C:/repos/chat2.0/docs/qa/mobile-pwa-qa-log.md:1).
- Automated browser artifacts are under
  `output/playwright/wave2-candidate2-threads/`; physical installed-PWA
  keyboard and assistive-technology checks remain release-gate follow-ups.
