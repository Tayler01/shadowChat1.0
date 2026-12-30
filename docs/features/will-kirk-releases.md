# Will & Kirk releases

## Listener feedback

Published, released, playable stories show a star score and vote count on the
cover. Tap the score to choose zero through five whole stars. Zero counts as
a vote. Removing a rating takes it out of the average. Each listener has one
equally weighted vote per chapter. The service averages those votes directly
and rounds once to one decimal place. A chapter with no votes is unrated.

The heart is separate. Tap its count to see who hearted the chapter. Other
listeners cannot inspect individual scores. Feedback respects blocking and
the current account. The first two actions can be retried independently
without resetting listening progress. Scheduling a release requires no
feedback seed data. The demo library can be empty.

## Listening room

Open **Play → Will & Kirk**. The original illustrated covers and gold wordmark
frame a single newest-first chapter list. Search by title or chapter number,
reverse the order or filter by listening progress. The main cover offers the
latest chapter to a first-time listener and returns to the most recently
unfinished chapter for a returning listener. The first chapter is also one tap
away for new listeners. Only an explicit action opens the player.

The room reads the published Will & Kirk series and signs the original wide
artwork. It uses the existing per-member Shado TV progress store. An unfinished
story stays resumable through the final minute. An ending offers the next
available chapter in story order. The listener controls include a timeline,
15-second skips, previous and next chapters and a compact player while
scrolling. Direct recordings have speed, volume, supported fullscreen and
caption controls. Provider embeds retain their own playback options.

Scheduled chapters show a cover, lock, Eastern release date and live countdown.
They have no play button or mounted player. The room refreshes on focus, return,
reconnection and every minute. It checks again at the scheduled time and every
five seconds for the next ten minutes while waiting for the server to release
the chapter. Countdown ticks pause while hidden.

Uploading and publishing are separate operator actions. An upload stays draft
until deliberately published as a locked preview or released chapter. No admin
uploader was added. The Play picker badge uses only ready, published, released
videos with playback and a release timestamp at or before the current time.
Its 24-hour window starts at that timestamp; upload and preview creation do
not start it. The badge is a sharp SVG plaque in the series gold/navy/red style.

## Chapter Two: The Great Escape

The approved source is `the-great-escape-chapter-two-review-v2.mp4` from the
WILL Audio book project: 19:48, 1080p. Release is Friday, November 6, 2026,
7:30 p.m. America/New_York, or November 7 at 00:30 UTC after the DST change.

Before unlock, the public catalog row has no episode provider ID, provider
payload, embed, or external playback URL. Its poster is a separate static WebP.
The existing private Bunny provenance registry owns the encoded upload. The
existing media signer therefore has no visible episode reference to authorize.

Database Cron job `will-kirk-unlock-aa688a60` checks the absolute deadline once
per minute. It publishes the exact chapter's playback metadata only after that
deadline, if the row is still published/locked, the release date is unchanged,
the owner remains active, and trusted upload provenance matches. On success it
unschedules itself. Hiding/deleting the chapter cancels publication. Removing
the job cancels the release. No schema, RLS, Edge Function or provider security
settings changed; the broad backend rollout hold remains in place.

For each future Friday, resolve 7:30 p.m. with America/New_York (DST applies),
upload/register the exact approved bytes, explicitly stage the locked preview,
and create a guarded, self-removing publication job. Keep unreleased playback
metadata out of member-readable rows until the scheduled unlock.

## Verification

Catalog/badge/countdown unit tests cover hidden/draft/processing content,
newest-first order, locked preview visibility, no premature playback or badge,
the exact unlock boundary and exact 24-hour expiry. Android/Chromium,
iPhone/WebKit and desktop fixture checks exercise countdown ticking, no locked
player, layout, scroll, playback of unlocked chapters and badge placement.
The publication SQL was tested before the deadline and at a simulated deadline
inside a transaction that was rolled back. Members cannot read Cron's schema.
Physical installed-PWA and the actual future timed run remain unverified.
