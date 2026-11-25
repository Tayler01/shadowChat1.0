## November 25, 2026 · Rich notifications, awaiting signed-phone verification

Use two designated test accounts in the same community, a newly signed native
build, and a test environment with rich delivery enabled. Start with notifications
enabled in iOS Settings. Use ordinary test text and a disposable image.

1. From the second account, send a DM while the receiver is reading it, then
   while viewing a different tab. Expect the first message to appear in place and
   one in-app banner on the other tab. Trigger a local confirmation while the
   banner is visible. Both should remain readable.
2. Background the app, lock the phone, and send two DMs plus a General Chat
   mention. Repeat after terminating the app. Check sender portrait, actual
   preview, distinct conversation groups, sound, and the exact destination on tap.
   Test an eligible ShadowPin thumbnail by pressing and holding its notification.
3. Try Full with photos off, Sender only, then Private. Check each compact
   and expanded alert, including after switching account or community. With
   previews hidden in iOS Settings, test while locked and after Face ID unlock.
4. Turn on quick actions and return to Full. Press and hold a DM, send a reply,
   and check from the other account that exactly one linked reply appeared.
   Try Mark Read on one of two unread DMs. Only that message should clear. Repeat
   with a failed connection and after switching accounts before retrying.
5. Compare Focus, silent mode, a muted DM, quiet hours and all alerts off. Check
   a foreground-to-lock transition, two installations for the same test account,
   and the app badge after reopening. With VoiceOver and large text enabled, check
   expanded content, navigation order, labels and tap targets.
6. Give each test DM a different short identifier. With the receiving iPhone
   unlocked on another conversation, send one DM and count the visible alerts
   and sounds. Expect one in-app banner and no second copy in Notification
   Center. While reading the receiving conversation, expect the message in place.
7. Lock the receiver and send another DM. Check that the system shows one
   notification. Open ShadoChat via its icon, then repeat with a fresh DM and open
   it by tapping the notification. Neither route should replay a banner or sound.
   Repeat with the app previously terminated and with a slow network.
8. Send a short burst while locking and unlocking the phone. Record the message
   identifiers seen in each surface. Each identifier may contribute to one
   alert on that phone. A grouped alert can include several identifiers. Repeat
   with two iPhones signed in as the same test recipient, one open and one
   locked. The open phone can show one in-app alert while the locked phone
   independently receives its system notification.

Record the build number, iOS version and which states actually displayed.
Remove the test content and its derived media when finished.

## November 22, 2026 · TestFlight 41 approved by the tester

Tayler reported reviewing the latest TestFlight UI and approved this version for the App Store. The reviewed Build 41 serves revision `sent-status-f653e1c3be99`, which displays Sent after the server confirms the most recent outgoing message. The phone report covers the tester's overall review. Individual hardware push, haptics and keyboard scenarios have no separate result in that report. Apple accepted this build for review on November 22 with automatic release after approval.

## November 17: Group 5 delivered in TestFlight 40

Apple readback at 2026-11-18T02:50:03.990Z confirms ShadoChat 1.0.1 (40),
VALID and IN_BETA_TESTING in the existing internal group. Apple build
`0d384383-ed8d-48cd-aecb-251219b90c6a`; native source `275d6e1e`, hosted UI
acceptance source `3f44fc80`, backend main executor `ce53d863`. Builds 33-39
remain cumulative ancestors; existing testers/comparison builds and public
App Store 1.0/build26 are preserved. This supersedes the older local-candidate
and pending-delivery wording below; physical-phone acceptance remains pending.

Create Pin now uses one photo-first screen with optional details, no recurring
resume prompt, and preserved video/share/edit/replacement paths. Final focused
UI checks, both edition types/builds and browser matrices passed; broad suites
retain documented historical activation/catalog failures. Native 123 tests,
Hermes export, fresh install and reviewed dependency-backport gates passed;
raw npm audit still reports the verified picomatch backport's inherited graph.

Both private Build40 hosts passed health/auth/media checks. The additive
transient-upload migration and exact video function were verified on demo and
production. The existing single cleanup timer was updated from clean main,
with all 528 public frontend files and the public media handler unchanged.
Live demo image/video publication, playback and cancellation were exercised.
All four owned test Pins, 18 Storage objects, provider video/resource and 16
notification events were retired and checked; closed attempt tombstones remain.
Task-owned sessions and the production release lock were released.

Evidence: `output/ui-rebuild/group5/` in the cumulative checkout,
`output/ui-rebuild/group5/native40/beta40/availability-receipt.json` in the
native checkout, and `output/group5-backend-main/` in the clean main executor.
Phone steps: `output/ui-rebuild/group5/PHONE-CHECKLIST.md`. Actual iPhone
picker/keyboard, background upload, preview/playback and accessibility remain
user review items. Group 6 (Settings, consistent wording/controls and loading
handoff) and B35-03 older-history smoothness remain queued; no new Fable run.
No GitHub push, public frontend redesign or public App Store release occurred.

## November 17: Group 5 pending phone acceptance

The Create Pin batch is a cumulative Build39-based local candidate. No new
TestFlight upload or physical-device acceptance is established yet. After
combined verification/private delivery, phone review must cover the photo-first
screen, optional details, keyboard/safe areas, camera/library, video preview and
processing, Chat/DM image-share return, metadata edits/media replacement,
cancel/start-over and connection-loss retry without duplicate Pins. Recheck
prior messaging/radial/Hype/navigation/ShadowPin behavior in the same build.
WebKit/Chromium emulation and isolated database tests do not replace that review.
The local Windows WebKit engine cannot decode the reviewed MP4 as a File blob,
although identical bytes decode over HTTP; its readable fallback was tested.
Actual iPhone library/camera video preview and playback remain explicit phone
checks. Candidate native metadata selects build40 and the new private member/demo
aliases; this does not establish an upload or tester availability.

## November 17: everyday chat and navigation delivered in TestFlight 38

Apple readback at 11/17/2026 13:17:51 confirms ShadoChat 1.0.1 (38), VALID and IN_BETA_TESTING in the existing internal group. Apple build: ded70b85-effa-401c-9b7a-bddce6ea6cd3. Hosted app source: 951dc242; native source: 66cf875f, with identical native inputs. Existing testers, comparison builds and the public App Store release are preserved. English test notes were saved and read back.

Fable 5.2 completed the visual pass using medium effort, 350K compaction, full code and all seven references. Codex integrated and verified cleaner navigation, discreet search, aligned chat actions, clearer DMs and dates, composer/attachment polish, avatars and voice controls. Signed-audio ownership races and narrow-screen crowding are resolved. Loading 33, chat 36, Halo 37 and purposeful web features remain intact. Compatible full-web source is buildable; public rollout remains held. No new dependency, schema or RLS change.

Final lint, both app type checks, function/docs checks and full/member/demo builds pass. Final focused Jest: 4 suites, 84 tests pass. Reused broad Jest at c68: 402 suites and 3,841 tests pass, one known activation literal failure, 16 todo. Node: 617 pass, one known catalog failure. Native: 118 tests pass on unchanged inputs. Source-equivalence.json records exact receipt lineage; the final copy/CSS/test delta did not trigger another full Jest run. Measured bundle limits were independently reviewed. Browser matrices pass 12 broad cases plus four final CSS/audio cases. Live chat passes 28 assertions plus two read diagnostics in both engines, with zero errors. WebKit Hype preservation passes 14 functional checks; its raw external-cleanup gate is preserved and satisfied by separate exact SQL proof.

All owned test messages, events, links, receipts, activity and uploaded/derived media were removed and verified; both test Hype usages returned to zero. Owned sessions were revoked; the final preview listener count went from one to zero. Physical phone keyboard, audio/recording, touch, haptics and push review remains required. B35-03 history reliability/smoothness stays queued. Fable and groups 4–6 remain paused. No GitHub push, public web deployment or public App Store release. Evidence and phone steps: output/release38/DELIVERY.md, REVIEW.md, source-equivalence.json and PHONE-CHECKLIST.md. This supersedes older Group 3 running/paused wording.


# Real-Device Mobile Validation

## November 16 Group2 Halo Hype delivered in TestFlight37

Apple readback at 2026-11-17T04:50:19.492Z confirms ShadoChat1.0.1(37) VALID / IN_BETA_TESTING in the existing ShadoChat Internal Beta group. Apple build b6e87af9-81ea-4880-af74-61baee40f569; EAS0d883d07-3c23-44fc-ba03-0bccd9a93d10. Final hosted app source6a2609b619c96ab218fd7d4c87882823de017068; actual Hype QA/native sourceb4af99c279e9741a4f283cee6697a52f79fc30b4 differs only by nine media-caption CSS lines. Behavioral/native inputs are identical; final media visuals were rechecked in both browsers. IPA SHA256808c90189a997ae41c4fd2680bd05535bbb6f432d1cb41a79f1fefeeb7ca871f. Existing testers/comparison builds and public App Store1.0/build26 are preserved. English What to Test notes were saved/read back.

Fable5.2 implemented and corrected the group2 Hype rebuild with full code/seven screenshots, medium effort and350K auto-compaction on the first-party subscription. Codex integrated and independently reviewed it. Individual messages receive a gold Halo Strike/seal/count; General Chat receives a gold Wave with attribution. Discoverable + entry, charged Send feedback, distinct synthesized sound recipes and Comfort variants preserve server-owned two shared daily actions and existing bonus rules. DMs cannot spend General Chat Hype. Source changes cover full and streamlined editions; loading33, Build36 repairs and purposeful web-only features are preserved. No new dependency/schema/RLS change.

Final lint, both TypeScript checks, function/docs checks, full/member/demo builds and native lint/types/118 tests pass. Full Jest retains one known activation literal assertion failure (399 suites/3793 tests pass,16 todo); Node retains one known migration-catalog failure (617 pass). Original payload caps required an independently reviewed measured exception: roughly1.8% raw/2.06% gzip growth from Build36. No all-green claim. Actual two-account Hype checks pass13 per engine with authoritative spend/rejection, live deduplication and draft preservation. Final chat checks pass28 functional checks plus two diagnostics; raw passed:false remains because of one WebKit auth/user navigation warning, cause unproven. Earlier reaction-toggle attempt retained with cleanup; final harness waits for first-write settlement, without app reaction changes. Browser fixtures cover31 accepted motion/lifecycle/full-web/media cases.

All actual demo Hype events/links/receipts/messages were removed under exact ID/actor/time guards and both daily usages restored to zero. Final chat16 messages/four Storage objects were removed; earlier failed attempts were also cleaned. Owned fixture/live auth sessions were revoked. Two owned preview listeners stopped and verified2to0; no desktop capture used. Production Supabase was inspected read-only. Private candidate bytes/media protections and unchanged public hosts were verified. No GitHub push, public web deployment or public App Store release.

Phone review remains required for audio/haptics, touch feel, native keyboard/focus/lifecycle and push. Quiet catch-up may be omitted after two failed authorization refreshes. Test one message Hype and one room Hype to use the two shared daily actions; use another day/account for repeat accepted actions. Check quiet/reduced/no-motion, background return, drafts and existing chat behavior. Detailed phone checklist and evidence: output/release37/PHONE-CHECKLIST.md, REVIEW.md and DELIVERY.md. B35-03 older-history reliability/smoothness stays open from Build36 phone feedback; groups3–6 stay paused. This delivered status supersedes older group2 scheduled/pause wording. The one-time Hype automation is removed after closeout; no further Fable batch is started.

## Build36 phone feedback: history smoothness follow-up

Tayler reports that Build36 is much better and everything else works. The dots highlight, dots hold/copy behavior and image radial repairs are accepted from his phone review. Older-history loading still feels "a little flaky and not smooth"; keep B35-03 open for reliability and scroll-smoothness polish. This is user-reported device feedback, not a new independent reproduction. Exact failure steps and cause are not established; do not assume the previous hard stop has returned or that every device checklist item was individually tested.

Queue this with the existing chat correction/polish work: investigate page-loading timing and scroll-position stability, then verify successive older pages feel smooth and reliable on a live phone while preserving replies, parent jumps and realtime messages. The current request is to record the issue only; no new implementation, Fable run or release is started. Other approved batches, including the later Hype redesign, remain unchanged.

## November 16 Group1 corrections delivered in TestFlight36

Build36 is available in the existing internal group (Apple readback 2026-11-17T02:20:13.721Z). B35-01 through B35-04 are implemented and browser-verified; physical acceptance remains pending. This supersedes the earlier record-only instruction for implementation/release scope while preserving the original phone observations below. No further Fable work was launched.

1. In Group Chat keep scrolling through older dates. Repeat after reopening the chat, opening a quote/search/notification target and returning to an unread position. Check no hard stop, duplicate rows or unexpected jumps; try the earlier-history/retry control when shown.
2. Open dots on short, long and image messages, then tap outside repeatedly. The gold selected circle should clear. Try another message immediately.
3. Hold the dots. App actions/emoji should open without selecting unrelated text or altering the clipboard. Explicit Copy must still copy the intended message.
4. Hold an image on the first attempt and repeat. Controls should spin outward from one origin like ShadowPin; release must not accidentally activate one. Verify ordinary tap, heart/open/share and reduced/no-motion behavior. Compare Group Chat, DMs and ShadowPin.
5. Recheck replies, parent jump/return, caret before typing, linked-image preview, full emoji picker, live send/receive, rotation/background return, offline retry and notifications.

Hosted history/dots14checks, radial6cases and two-account28functional checks passed. Synthetic browser fixtures and WebKit pointer simulation do not prove physical iPhone gestures/keyboard/native clipboard. One WebKit auth transport warning is retained in the private release review; physical review remains the acceptance gate for device behavior. Full evidence: output/release36/REVIEW.md and PHONE-CHECKLIST.md.

## November 16 Build35 phone feedback: Group1 correction follow-up

Tayler is testing ShadoChat1.0.1(35) on a live phone. These are user-reported observations, not an independent reproduction. Device model/OS, exact oldest loaded date and DM coverage were not supplied. He explicitly asks to record/queue the issues, not fix them now; no Fable launch, implementation or new release is authorized by this feedback. A screenshot of the lingering gold dots highlight may follow, but recording these requirements does not depend on it.

### Queued corrections

- **B35-03 - Older chat history stops loading (highest priority).** Navigating toward older Group Chat messages stops after only a few days; further scrolling does not load more history. Trace paging/window/loading state and the older-message trigger before assigning a cause. Acceptance: keep loading successive older pages until the actual accessible beginning, with stable scroll position, no duplicates/missing messages and a useful retry/loading state. Preserve current replies/parent jumps, realtime, read cursors, visibility and edition-specific features. Do not treat the previously passing browser tests as proof of continuous older-history loading on this phone.
- **B35-01 - Dots remain gold after menu dismissal.** Intermittently, tapping away from the Group Chat context menu leaves its original dots highlighted inside an orange/gold circle. Trace active/pressed/hover/focus state; cause is unconfirmed. Acceptance: dismissing the menu removes the stale touch highlight, repeated opens/dismissals work, and opening another message does not retain a selected indicator on the old one. Preserve visible keyboard/accessibility focus where appropriate rather than removing all focus feedback.
- **B35-02 - Long hold on dots triggers selection/copy behavior.** Holding the dots can invoke unintended copy/selection of screen content instead of just opening the app's coordinated action menu and emoji picker. Confirm whether the reported behavior is a native selection/copy callout or an actual clipboard write; no cause is assumed. Acceptance: a first or repeated hold on the dots opens the same usable app menu/quick reactions as a tap, without unwanted selection, copy callout, clipboard change or accidental action on release. Explicit Copy and normal supported copy/paste must continue working. This requirement concerns the dots control; do not disable unrelated text/media behavior broadly.
- **B35-04 - Image radial actions pop instead of spinning out.** The first image hold now opens the controls, but Group Chat presents them immediately rather than animating outward from a single origin as the working ShadowPin controls do. Reuse/compare the existing ShadowPin radial motion and anchoring; retain the requested spin-out feel. Acceptance: normal-motion Group Chat image actions unfold from the appropriate common origin like ShadowPin, first and subsequent holds remain reliable, and scrolling/release do not trigger accidental actions. Check DM/shared adapters; preserve working ShadowPin behavior and Comfort reduced/no-motion preferences.

### Reported working in this testing segment

- Dots menus on short text, long text and images look cleaner; the quick emoji row, selected message and menu remain separate/readable.
- The full emoji picker appears to work.
- The cursor appears correctly in the composer for short text, long text and image replies, including before typing.
- Gray reply connectors look good; quoted-parent jumps reach the correct message and messages/links remain correct in the tested flows.
- A newly uploaded image's linked thumbnail appears essentially immediately.
- The image long hold now opens controls on the first attempt; the remaining report concerns its animation.

These statements are limited to the described tests. Do not mark all DMs, voice uploads, offline retries, notifications/unread badges, rotation or draft recovery physically accepted from the general comment that everything else seems fine.

### Grouping and hold

Keep all four issues together as a **Group1 correction follow-up**, queued ahead of the next major redesign when work is explicitly resumed. This reopens acceptance of the existing message-interaction group; it does not add a new end-of-cycle design batch or expand Hype/Creator work. Investigate B35-03 first because access to older conversations is a functional regression. The other three share message interaction/gesture state and belong beside it. Preserve all original approved groups and references, carry compatible corrections across streamlined/native and full web/PWA while preserving web-only features, and include the existing full-web action-tap follow-up in eventual compatibility checks. Fable remains paused; nothing is scheduled or started by this notes-only update.


## Build35 remaining device acceptance pending

Apple confirmed build35 available in the internal TestFlight group at2026-11-17T00:28:14Z. This private build targets coordinated message menus/reactions, focused reply caret placement, first image hold, smaller linked-image previews and gray quote connectors. Browser and unit tests do not establish these native iPhone behaviors; Tayler should validate them on TestFlight, including rotation, background/return and photo/voice reply retries. Build34 feedback below remains the prior device evidence.

## November 16 inline-reply build34: initial phone feedback

Apple confirmed1.0.1(34) VALID/IN_BETA_TESTING in ShadoChat Internal Beta at
2026-11-16T19:36:23Z. Tayler subsequently reports that group replies,
reply-to-reply, quote links, scrolling, closing/reopening replies and offline
retries seem fine on his phone. This is reported device feedback; device/OS
details and an exhaustive independent run were not supplied.

Three polish issues are queued for Fable's next message-interaction batch:

- On Copy or Reply to large text/images, a blinking caret appears over the
  original content until typing moves it into the composer. Reproduce the
  precise entry point before diagnosis; verify group/DM focus transitions.
- Linked image previews appear slowly. Investigate existing thumbnails and
  loading/cache/decode behavior; large source size is the user's hypothesis.
- Add/refine a light gray iMessage-style connector between the quoted parent
  reference and reply, preserving quote navigation and nested-reply layout.

No fixes started; Fable remains paused. DM-specific acceptance, independent
quote jump/back and older-history coverage, background/reopen read badges,
reply-notification targeting and loading/clipboard comparisons with build33
remain unconfirmed. New focused menus, Hype and creation UI are excluded.

Additional user report, first noticed several days earlier (build unspecified):
the first long hold on a group-chat image often fails to show radial actions;
the second hold succeeds. ShadowPin reportedly does not exhibit it. Reproduce
and compare gesture/lifecycle paths before assigning a cause; preserve working
ShadowPin behavior. This joins the three reply polish items in group1.

Tayler subsequently authorizes group1 at November16,2026 4:39 PM Eastern with
Fable5.2 at medium effort and350K auto-compaction. Scheduling/configuration only;
no fixes or inference started yet. Other future batches remain paused.

## October 29 build 24 release progress

Native/web source `16e9983ba94348cbcdc5c64fde6734418903d27b` is frozen;
`c5f328a4` adds only an exact secret-scan false-positive fingerprint for a
synthetic installation UUID. Its complete CI run `40971576737` passed, with
deployment skipped under the existing hold. Demo deploy
`6ae3d4168ab222349a7db595` is verified live on both phone browser engines.
Authenticated delayed-DM loading, rapid tab changes, live messages, unread/read,
Settings and signed images passed. The publisher's post-upload fetch failed;
read-only reconciliation proved the original upload succeeded. No retry upload.

Member deploy `6ae3c84719824d42cc44bb86` and full deploy
`6ae27abba1ab469521956722` remain unchanged. Member candidate publication is
held: required DM checks reproduced PostgreSQL `57014` timeouts (DM window,
inbox, badge and threaded chat) and an Auth 504. Later isolated RPC timings were
fast; no causal SQL fix is established. A later Auth 403 coincided with owned
QA session cleanup and is separate from the earlier failures. Test fixtures
and owned browser sessions were cleaned up.

EAS build 24 `05cfacfb-dcf8-443d-9532-9db4d4b719a0` is building from `16e9983`.
Its 115-file archive, native lint/types, 93 tests, dependency audit and Hermes
export passed. This is an internal TestFlight candidate, not store acceptance.
Native bridge/config/community contracts remain compatible with the retained
member website; its optional diagnostic output requires no new member API.

Demo-only immediate wake passed a real speed canary: message-to-provider
acceptance 3.143 seconds, event-to-provider 1.538 seconds, one target/attempt,
before the next cron minute. The user confirmed seeing the alert but could not
measure phone latency. On build 23 the tap still left the previous Settings
screen visible; build 24 physical tap and icon-badge verification is outstanding.

## October 29 build 23 physical notification regression

The user accepted startup and Settings-only community controls on build 23.
Three authorized demo notifications were sent: a DM and group message 30.519
seconds apart, followed by one DM only. Expo accepted each exactly once; the
last waited 59.599 seconds for the minute worker. The group mute was restored.
The user reports DM taps still open General Chat. The DM unread badge cleared,
but a `1` remains on the iPhone home-screen icon. Authenticated server readback
shows every badge category and total at zero. Native tap routing and OS badge
clearing therefore still fail physical acceptance; build 23 is not the final
accepted store candidate. Immediate native dispatch is now an explicit release
requirement, with the scheduled worker retained as recovery only.

Evidence: `output/release-evidence/native-push-readiness-20261028/physical-test-build23-20261029.json`
and `build23-posttap-diagnosis.json`. Repairs and fresh device verification are
in progress; these observations do not establish a repaired production path.

The next candidate normalizes Notifee's iOS nested APNs `body` before checking
both installation scope and envelope. Replaying that SDK payload through the
real provider fails on build 23 and passes on the candidate, including deferred
authentication, exact DM destination, duplicate suppression and foreign-scope
denial. Native badge reconciliation now also runs on receipt and app exit;
Settings exposes only safe tap status and canonical/device badge counts for
physical diagnosis. No timed polling or forced-zero shortcut was added.
All 93 native tests, native lint/types and 14 focused badge/diagnostic tests
passed before the final build-number advance to 24; its eight configuration
tests also passed. Phone verification remains outstanding. Source evidence:
`output/release-evidence/native24-route-regression.md`.

The user also found the older gold-rule loader after sign-in and during some
tab changes. Streamlined web fallbacks now share the fixed 200-by-6 green bar
and branding; unknown-duration work is indeterminate rather than a fabricated
percentage. Ordinary tab transitions retain the current view with an inline
indicator. Auth and community boundaries stay immediate, and the accepted
native cold-start cover is unchanged. Twenty-three focused tests and Chromium/
WebKit component checks passed, including reduced motion, large text and short
screens. Authenticated delayed-chunk and rapid-tab acceptance is still required
on the frozen release stage. Evidence: `output/release-evidence/native24-loading-polish/`.

## October 29 build 23 available for physical acceptance

Source `dba49386a6cdf341aff1a7861062bdbd23204efa` is published to both separate
streamlined sites: member `6ae3c84719824d42cc44bb86`, demo
`6ae3c61edf81feae481cf4e1`. Full `6ae27abba1ab469521956722` and its configuration,
functions and schedules were preserved. Both staged and live phone-browser
checks passed required sign-in/DM/media/Settings scenarios with documented
transient observations; browser checks are not physical native acceptance.

Native 1.0.0 (23), EAS `76b8e3a7-172e-440e-8c61-c9e550aa4995`, Apple
`f0aa3b1b-8511-4202-b60e-37553cc8de6a`, is VALID and IN_BETA_TESTING in the
existing internal group. Signed IPA SHA256:
`eb6580261d20df96c6b9b959c4b19e1c027b6e62bb356de077077345e51e4be4`.
All 91 mobile tests, native lint/typecheck/audit, Hermes export and exact archive
checks passed. Web lint/typechecks/builds and CI passed. Existing testers and
older builds were preserved; no public App Review submission was made.

User confirmation is still required for the continuous native startup cover,
Settings-only community controls, correct DM notification tap destination and
home-screen badge clearing. A live member WebKit check saw an intermittent
group-window HTTP 500 while the page recovered. Backend logs confirmed SQLSTATE
57014 (statement timeout), the same query ID as the October 28 investigation.
The current lock snapshot had no blockers; it cannot exclude earlier contention.
The underlying latency and proposed bounded row-estimate correction remain
unverified and unrepaired. Native App Store screenshots still
require actual iPhone captures. Evidence is under
`output/release-evidence/native-build23-preparation/`.

## October 29 follow-up on build 22

The user reported visible startup-loader handoffs, a changing progress-bar
layout, an unwanted top-level Change community control, and a failed reviewer
login despite selecting Demo. These reports supersede treating the earlier
launch acceptance as complete polish acceptance.

The exact private reviewer file was rechecked against demo Auth and actual
Chromium and WebKit sign-in with native query parameters. Both reached chat;
the account remains ordinary, confirmed and acknowledged. Earlier demo Auth
logs contain invalid-credentials responses, but the submitted values are not
available: the precise phone-input cause is unproven. No password was changed.
All five probe sessions were revoked and no content was created. Evidence:
`output/release-evidence/demo-bootstrap-20261028/reviewer-login-recheck-20261029.json`.

The next native build must be physically checked for a continuous launch cover,
stable green bar, Settings-only community switching, and repeat demo sign-in.
No connected iPhone or usable simulator is currently exposed to the agent;
new native App Store screenshots and physical push proof remain outstanding.

The same day, the user confirmed the reviewer login now works. Two explicitly
requested text-only Demo Member DMs reached the sole reviewer build-22 native
installation, with provider acceptance approximately 36 seconds and 8 seconds
after insert under the bounded minute schedule. The user then confirmed an
alert arrived, but tapping opened General Chat instead of the DM and the home
screen badge remained 1 after manually opening the message. Thus physical
delivery is confirmed; tap routing and read/badge clearing fail acceptance.
Group-chat notification testing is held because the reviewer has group alerts
muted. No preference was changed without the requested permission.

The follow-up identified a concrete routing parser mismatch: PostgreSQL emitted
six fractional-second digits, while native envelope validation accepted at most
three. The repair normalizes timestamps before parsing, preserves strict
presentation expiry, and permits explicit taps on already-delivered alerts
without reusing expired enrichment. Streamlined navigation now survives cold
WebView startup and repeated taps to the same destination. Read events request
a canonical native badge refresh with coalesced reads and ordered, identity-
fenced OS writes. Local tests pass; installed-device acceptance requires build 23.

The user subsequently approved temporarily unmuting the demo reviewer for one
group test. The separate test ledger records the preference restoration and
dispatch result; do not infer physical delivery from provider acceptance.
The user then confirmed the group alert appeared while backgrounded. Both DM
and group physical delivery are confirmed on build 22; routing/badge acceptance
remains failed until the successor is tested. Original group mute was restored.

## October 28 streamlined iPhone build 22

- The user confirmed TestFlight 1.0.0 (22) after a full close and reopen:
  the earliest launch shows the ShadoChat logo, the following loading screen
  is branded and shows progress, and the existing member account signs in
  normally. This is physical-device confirmation; the exact iPhone model and
  iOS version were not supplied.
- Apple processed build `7fcc54c1-ca55-4fdd-bc37-f0b357e81efa` as VALID and it is
  assigned to the existing internal test group. EAS build
  `8eb2edc1-2854-41c5-a80f-1d6b07626c08` uses native source `591093f631df`.
- The user subsequently confirmed signing out, selecting Demo, signing in as
  the ordinary reviewer, and seeing only synthetic chats and ShadowPin content.
  The repeated identical reply is one confirmation, not two independent tests.
- Notification delivery/taps, media permissions, and the remaining live-message
  regressions are not covered by these device confirmations. App Review
  submission and public release remain outstanding.

## October 5 Checkers selection, music and frame pacing

- User reports AI works in light iPhone testing, but reselection sometimes locks,
  music blips, and room/camera motion is sluggish on iPhone 16 Pro Max.
- Candidate repairs have browser/runtime evidence in `mobile-pwa-qa-log.md`.
  This is not physical-device acceptance. After the restart prompt, verify:
  tap another own piece and deselect, mandatory jumps, a complete AI/human match,
  camera drag/pinch, music on/off and background/return, then sustained play for
  at least ten minutes for heat, stable audio and responsiveness.

## October 5 first-send and composer-boundary follow-up

- New screenshots report a first outgoing text leaving latest and message rows
  painting behind the composer/keyboard accessory gap. The shared controller
  race is reproduced by event-order regression tests; the patch and mobile
  clipping pass Chromium/WebKit fixtures. Physical PWA/TestFlight acceptance is
  pending. [Validation steps](../features/first-send-scroll-2026-10-05.md).
- Tayler separately reports the earlier quiver fixed in both hosts. Preserve
  that accepted behavior while checking the new Send scenario. This does not
  close the remaining Home Screen video-paste or toolbar investigations.

## October 1 physical video-paste result

- Tayler reports video paste working in TestFlight after the Build 17 release,
  while the same operation still fails in the Home Screen app. Basic native
  movie paste is physically accepted; the exact file size, cloud-backed media,
  permission-denial path, rotation and notification delivery are not confirmed
  by this report. RD-043 is partially accepted, not fully closed.
- PWA movie paste remains open. Current upstream and a pinned WebKit release
  filter native movie representations before the async Clipboard API exposes
  data. The existing video picker remains physically confirmed. See the
  [source-backed investigation](../features/pwa-video-clipboard-2026-10-01.md).

## October 1 acceptance correction

- RD-044 is not accepted yet: native Send swipe improved, but physical bottom
  rebound and PWA Send swipe still quiver. Follow-up fixes the real CSS override
  and elastic-position correction loop; recheck the new hosted release in both
  hosts, retaining normal boundary pull. Browser probes are not device acceptance.
- RD-043 requires installed Build 17, not the signed artifact alone. Native movie
  module registration/rotation are verified in the IPA; Apple account access
  recovered and the uploaded build is processing. Verify Photos video copy/paste and Allow/Deny
  Paste after the installed build number changes to 17.

## September 30 TestFlight build 17 follow-up

- Tayler physically installed build 16 and confirmed accessory toolbar absence;
  the Home Screen PWA still displays the toolbar. System-dialog typing was
  rejected as unsuitable. This supersedes the parked/unverified native notes
  below, which describe an earlier checkpoint.
- RD-043: Build 17 permits rotation and adds native movie paste recovery. Verify
  each landscape game opens after rotating, and Photos Copy/Paste stages the
  reported 35 MiB movie with its caption/removal/regular Send. Check Allow/Deny
  Paste and a cloud-backed video. Signed compilation is a separate gate.
- RD-044: Recheck slow/medium/quick Send-side keyboard swipe and upward scrolling
  from exact bottom in General, DMs and Pins, both PWA and TestFlight. Shared
  hook engine tests passed; actual UIKeyboard transitions remain unverified.
- RD-045: Production native enrollment grants are repaired. Enable phone push
  in TestFlight, verify a current production installation/token, then enable
  the bounded named-account DM canary. Verify background and terminated
  display/open, foreground suppression, privacy and sign-out revocation.
  Old native jobs and response collectors must remain paused.

## September 30 composer follow-up acceptance

- RD-040: On Tayler's iOS 27 home-screen PWA, verify media tiles without detail rows,
  video paste and picker review, X removal, regular caption/media Send, side-by-side
  chevron, swipe dismissal, late-send focus behavior and neutral entry styling.
- RD-041: Settings > Feedback > Open keyboard comparison. Confirm home-screen
  context. Tayler reported all DOM editor/file-picker/form variants retained the
  whole toolbar; his September 30 photo confirms installed-PWA context. These
  variants failed the removal goal on his phone. The new System text dialog is
  unverified there; test typing/emoji/paste/cancel and whole toolbar visibility.
  The local paste diagnostic reports formats and byte counts without contents.
- RD-042: Native-client suppression is parked at Tayler's PWA-only request. Its
  prepared patch/export are local and no signed build was released.
- RD-040 and the new RD-041 experiment still need acceptance. Thirty-six practical browser
  checks passed, with exact temporary-data cleanup. WebKit blob video decoding
  remains explicit; uploaded HTTP video playback passed in emulation.

## Documentation Status - July 14, 2026

The checklist now includes the deployed July 10 Release A PWA update,
notification, blocking, ShadowPin, and private-identity risks. No new physical-
device pass is claimed; every device row remains pending until recorded below.

Use this checklist after `npm run qa:mobile-pwa` passes and before treating a
mobile/PWA-sensitive release as fully proven. Playwright catches most layout and
flow regressions, but real installed PWAs still differ around browser chrome,
keyboard animation, safe areas, status bars, lock/reopen behavior, and touch
comfort.

ShadowChat is phone-first by default. Unless a task explicitly states another
target, real-device validation should cover both an iPhone path and an Android
phone path before a user-facing change is considered fully proven.

The Expo 57 / React Native 0.86 workspace is a separate, unshipped native
prototype. Its Doctor/export checks do not satisfy this installed-PWA checklist,
and this checklist does not prove a future native development build.

Wave Three Connections has passed automated Pixel Chromium and iPhone WebKit
proof on isolated deploy `6a556190a9c126b4758b29f1`; RD-029 remains the
required installed-device acceptance and must not be marked passed from that
automation alone.

The flagged Shado Live prototype has automated 320px/Pixel Chromium/iPhone
WebKit/desktop proof, including simulated iOS keyboard compression and zero
permission or backend residue. RD-030 remains the required installed-device
acceptance; automation does not prove native keyboard animation, safe-area
feel, assistive technology, lock/resume, or real-finger touch comfort.

Do not create a production ShadowPin post merely for device smoke. New pins fan
out in-app notifications and web push to eligible members; deleting the pin
cannot retract delivered notifications. Test creation in local/staging, or use
existing production content. A controlled production post requires explicit
approval and a real content/audience plan.

Related docs:

- `docs/qa/mobile-pwa-qa-log.md`
- `docs/qa/mobile-viewport-audit.md`
- `docs/PHONE_INSTALL_ONBOARDING.md`
- `docs/PRODUCTION_SMOKE_TESTING.md`

## Minimum Release Gate

Before real-device testing:

- [ ] `npm run lint` passed.
- [ ] `npx tsc --noEmit -p tsconfig.app.json` passed.
- [ ] `npm run build` passed.
- [ ] Relevant targeted Jest passed.
- [ ] Relevant smoke script passed.
- [ ] `npm run qa:mobile-pwa -- --run-name=<release-name> --no-reuse-server` passed.
- [ ] Latest artifact path is recorded:

Minimum real-device pass:

- [ ] One iPhone installed from Safari to Home Screen.
- [ ] One Android phone installed from Chrome to Home Screen.
- [ ] Login/session restore works on both.
- [ ] Chat, DMs, settings, and at least one modal work on both.
- [ ] Composer focus, typing, sending, and keyboard close work on both.
- [ ] No critical safe-area, scroll, or fixed-footer issue remains.

## Device Matrix

| Device | OS | Browser/install source | App URL | Tester | Date | Result |
| --- | --- | --- | --- | --- | --- | --- |
| iPhone | iOS | Safari Home Screen | | | | not run |
| Android | Android | Chrome Home Screen | | | | not run |

## Checklist

| ID | Device | Flow | Steps | Expected result | Result | Evidence | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| RD-001 | iPhone | Install from Safari | Open production or preview URL in Safari, add to Home Screen, launch from icon. | App opens standalone-like, correct icon/title, no broken first paint. | not run | | |
| RD-002 | Android | Install from Chrome | Open URL in Chrome, install/add to Home Screen, launch from icon. | App opens standalone-like, correct icon/title, no broken first paint. | not run | | |
| RD-003 | Both | Login/session restore | Sign in, close app, reopen from home screen. | Session restores without forced login or blank screen. | not run | | |
| RD-004 | Both | General Chat launch | Open General Chat after session restore. | Header, weather widget, active users, message list, and composer fit without overlap. | not run | | |
| RD-005 | Both | Composer focus | Tap composer, type multiple lines, close keyboard. | Composer stays visible; message list remains usable; no major layout jump. | not run | | |
| RD-006 | Both | Send message | Type and send a test message. | Local feedback is immediate; keyboard/focus behavior is stable; message appears once. | not run | | |
| RD-007 | Both | Receive/realtime | Send from another account/device or browser session. | Incoming message appears once; unread/realtime UI updates correctly. | not run | | |
| RD-008 | Both | Scroll history | Scroll up and back to newest messages. | Scroll is smooth; footer does not cover content; no unwanted body bounce blocks use. | not run | | |
| RD-009 | Both | Message actions | Open reactions/reply/actions from a message. | Action UI fits the viewport and is tappable. | not run | | |
| RD-010 | Both | Public profile | Tap a user/avatar from chat or DMs. | Profile modal opens, scrolls internally, closes cleanly. | not run | | |
| RD-011 | Both | DM list | Open Direct Messages. | Header, list, new conversation button, and nav controls remain inside viewport. | not run | | |
| RD-012 | Both | DM thread | Open a DM thread, focus composer, send a message, go back. | Composer works; back navigation returns to DM list without clipping or horizontal slide artifacts. | not run | | |
| RD-013 | Both | Paused navigation | Inspect the bottom navigation and open a legacy Boards/News URL. | Boards is absent and the legacy URL safely returns to Chat. | not run | | |
| RD-014 | Both | Settings | Open Settings and Account/Profile. | Sections fit; controls are tappable; no footer/nav overlap. | not run | | |
| RD-015 | Both | Feedback modal | Open Settings > Feedback > Send Feedback. | Modal fits screen, scrolls internally, keyboard does not trap submit/close controls. | not run | | |
| RD-016 | Both | Background/refocus | Send or view a thread, background app for 30 seconds, reopen. | App resumes without stale blank state; realtime/session state recovers. | not run | | |
| RD-017 | Both | Lock/unlock | Lock phone with app open, unlock and return. | App remains usable; no stuck keyboard, blank screen, or stale overlay. | not run | | |
| RD-018 | Both | Poor network | Toggle poor connection or briefly enable airplane mode during send/read flow. | Failure states are clear; app recovers after network returns. | not run | | |
| RD-019 | Both | Safe-area top/bottom | Inspect header and footer near notch/status bar/home indicator. | No important content sits under notch, status bar, or home indicator. | not run | | |
| RD-020 | Both | Touch comfort | Tap dense controls: reactions, reply links, board chips, settings controls. | Controls are usable without frequent mistaps. | not run | | |
| RD-021 | Both | Theme/dark mode | If device/app theme changes are relevant, toggle or inspect theme state. | Premium dark UI remains consistent; no unreadable contrast. | not run | | |
| RD-022 | Both | Notifications | If push changed, send a notification and tap it. | Notification displays, badge behavior is sane, tap routes to the right place. | not run | | |
| RD-023 | Both | General Chat read position | After seeded/staging browser scroll QA passes, reopen General Chat with older unread messages and a message deep link. | First unread/deep-link target is visible, Jump to latest reaches the newest message, and realtime incoming messages do not pull an anchored reader to the bottom. | not run | | |
| RD-024 | Both | PWA update | Install the prior production build, deploy the candidate, background/reopen, and accept or observe the update path. | The app updates without a stale shell, reload loop, blank feed, or lost authenticated session. | not run | | |
| RD-025 | Both | Notification controls | Exercise global, General Chat, DM-conversation, quiet-hours, and ShadowPin notification toggles with controlled test traffic. | Muted/quiet notifications stay suppressed; allowed notifications show once and route correctly. | not run | | Use staging or targeted existing-account traffic; do not create a test pin in production. |
| RD-026 | Both | Personal blocking | Block a second test account, resume/reconnect, inspect presence/chat/search/DM surfaces, then unblock. | Blocked users/content remain hidden as designed and blocked DM creation/sending fails server-side; unblocking restores allowed behavior. | not run | | |
| RD-027 | Both | Private identity Release A | Sign in with stable users, open profiles, General Chat, DMs, search, and full-admin access where authorized. | Public surfaces omit Auth email and legacy `full_name`; guarded full-admin email remains available; no profile/bootstrap regression appears. | not run | | Required before considering the later Release B column drop. |
| RD-028 | Both | ShadowPin social UI | Use an existing or staged pin to open search, tags, comments, replies, moderation, and notification settings. | Controls fit the safe area/keyboard, thread state updates once, and no unintended production-wide notification fan-out occurs. | not run | | Production pin creation requires explicit approval. |
| RD-029 | Both | Connections | From the DM Hub, open Connections; search a controlled account; request, accept, open the profile, enter the existing DM, return, remove, and test Back/Escape. | Sheet and nested profile fit the safe area, focus/touch behavior is comfortable, realtime request state appears once, Back/Escape restore the correct layer, and the existing DM is unchanged. | not run | | Use the isolated 2.0 URL and controlled accounts; restore Connection and discovery/notification preference state. |
| RD-030 | Both | Real Shado Live beta | On the isolated 2.0 URL, use two selected tester accounts. Host creates and starts a room; listener joins, chats, raises/lowers a hand; host promotes, mutes/demotes, and ends. Repeat reconnect, background/resume, lock/unlock, Bluetooth/headphones, weak network, report, foreground notification route, and VoiceOver/TalkBack flows. | Banner and stage fit safe areas; listener receives no microphone prompt; host/speaker permission and audio routing work; composer follows the native keyboard; state changes appear once; terminal/removed state tears down media; live report uses server evidence; notification routes to the exact room; no camera/recording request or leftover provider room/test data remains. | not run | | Isolated test URL and allowlisted accounts only. Restore preferences and remove all scoped test rooms/messages/provider residue. |
| RD-031 | Both | Foreground/background notification arbitration | With the same recipient signed into an installed PWA, send controlled DM, General Chat, interaction, ShadowPin, connection, presence, Live, and Checkers events while the app is foregrounded, backgrounded, and closed. | Foreground shows one in-app alert and no OS push; background/closed shows one push and no replay after reopening; transitions do not duplicate events. | not run | | Verify every preference, quiet-hours, snooze, block, General Chat mute, and DM-conversation mute path. |
| RD-032 | Both | Notification read and badge clearing | Create unread events in each badge category, locate each through its tab or Catch-Up, open the exact source, then inspect the OS tray and Home Screen icon. | Navigation and Home Screen counts share the same unread ledger, cap visually at 99, clear only on source read, and leave no ghost count or stale OS notification. | not run | | Include DM conversation counts, Pin/Catch-Up discovery, Checkers Play badge, app restart, and notification-tap routing. |
| RD-033 | Both | Weather share and radar | Share the loaded weather card to General Chat, open the posted image, then run radar through several loops and a background/resume cycle. | Shared image is readable rather than black; radar advances about every 500 ms with no blank layer, large jump, or runaway hidden-tab work. | not run | | Browser automation passed nonblank 720x788 output; confirm installed-PWA rendering and real network behavior. |

## Shadow Checkers hosted browser evidence — September 29, 2026

Published build `fef865dee100b6c6ef92926c62faaab0a2ea1f04` to `https://shadochat.online` in Netlify deploy `6abc7522c70385a4236e9f57`. Hosted two-player Android/Chromium and iPhone/WebKit browser emulation passed local animation before held RPC (12 ms and 138 ms), own-side orientation, authoritative persistence without replay, opponent realtime reply from the flipped seat, camera controls and exact test-created data cleanup. Evidence: `output/playwright/shadow-checkers-unity/multiplayer-1790735775133/summary.json` and `multiplayer-1790735841210/summary.json`. Public health checked app 200, media endpoint 405 and 11 game assets; production health checked app 200 with News paused. Restart release `fef865de` was published and broadcast. Physical iPhone/Android installed-PWA confirmation remains pending; the RD results below do not change.

## Shadow Checkers move sync and camera browser evidence — September 29, 2026

Before publication, Android/Chromium and iPhone/WebKit two-player local browser emulation passed local legal-move animation before RPC (10 ms and 146 ms respectively), authoritative acknowledgement without replay, opponent realtime reply from the correctly flipped seat, camera controls and exact test-created data cleanup. Evidence: `output/playwright/shadow-checkers-unity/multiplayer-1790734760532/summary.json` and `multiplayer-1790734821801/summary.json`. These earlier checks do not change the physical-device results below; iPhone and Android installed-PWA confirmation remains pending.

## Shadow Checkers closeout — September 27, 2026

These checks target the deployed closeout update. Browser checks do not fill in physical-device results. On September 27, after the chat patch's restart prompt, the user confirmed all three reported issues work on their phone: visible Send, normal screen zoom while using chat, and messages without bubbles. Device model, OS and installed-PWA versus browser mode were not specified; this confirms that narrow flow on one phone, not both platform checklists.

| ID | Device | Flow | Expected result | Result |
| --- | --- | --- | --- | --- |
| RD-034 | iPhone and Android installed PWA | Rotate, landscape lobby, load game, pan/pinch, menu, open/send/close chat, background/return | Branded entrance; usable one-screen lobby; only Chat/menu over room; keyboard dismisses reliably; latest board retained. | partial: user confirms Send, normal zoom and plain chat after restart on one unspecified phone; other flows/platforms remain open |
| RD-035 | Two controlled accounts on phones | Invite while foreground/background; join/decline/expire; take turns, tap push, read current turn | Correct private recipient/match; no duplicate game or stale alerts; foreground prompt and supported background push; exact turn/badge clearing. | not run |
| RD-036 | iPhone and Android installed PWA | Master/music/piece toggles, lock/return, sustained full match, opening tour and fireplace camera movement | Preferences preserved; natural quiet soundtrack/effects; no objectionable blocky patches; responsive play without crash/heat regression; user accepts final visuals/audio. | not run |

## September 30 chat smoothness acceptance

Tayler will perform these after the authorized manual release. Local WebKit and
Chromium evidence is tracked in the [implementation record](../features/chat-smoothness-implementation-2026-09-30.md).

| ID | Device | Flow | Expected result | Result |
| --- | --- | --- | --- | --- |
| RD-037 | iPhone and Android installed PWA | Open General, DM, reply thread and Pins with unread history; page older, receive a message, jump latest, close/reopen and reconnect | Correct first unread or saved row; no loading jump or pull away from history; reads advance only for visible content | Pending Tayler's physical-device test |
| RD-038 | iPhone and Android installed PWA, desktop clipboard | Paste text/image/file, review/remove attachments, send twice rapidly, switch conversation before acknowledgement, open/close keyboard | Staged media, preserved new draft/reply, correct recipient, stable viewport and usable caret | Pending Tayler's physical-device test |
| RD-039 | Two physical devices/accounts | Disable notifications on one device, mute a conversation, hide previews, foreground/background/lock, reconnect | Device choice persists; privacy and mute choices honored; no duplicate recovery; accurate supported OS badges | Pending Tayler's physical-device test |

### October 1 physical follow-up

Tayler reports quiver resolved in both TestFlight and the Home Screen app, and
video paste working in TestFlight. Home Screen video paste still fails. This
accepts the reported interactions on his phone, rather than all rows above.
Pins video thumbnails were separately reported missing and remain under repair.

## Known Emulator Gaps

- iOS Home Screen status-bar and browser-chrome behavior.
- Native keyboard animation timing.
- Home indicator safe-area feel on physical devices.
- Android vendor keyboard differences.
- Lock/unlock and background timer behavior.
- Notification delivery and OS badge behavior.
- Real finger tap comfort for dense secondary controls.
- Service-worker activation/update timing after a real production version change.
- OS quiet-hours/badge interaction with app-level notification preferences.

## Bug Report Template For Codex

Paste this into a new goal when a real-device issue is found:

```text
/goal Reproduce, diagnose, fix, and verify this ShadowChat real-device mobile PWA bug without stopping until the closest practical automated/mobile QA check covers it, the root cause is fixed or documented, and the relevant QA log is updated.

Bug:
[title]

Device:
[device model, OS version, browser, installed Home Screen or browser tab]

Environment:
[production URL, preview URL, or local preview URL]

Route/screen:
[screen]

Steps to reproduce:
1. [step]
2. [step]
3. [step]

Actual result:
[what happened]

Expected result:
[what should happen]

Evidence:
[photo/video/screenshot/artifact path]

Constraints:
- Read AGENTS.md first.
- Preserve desktop behavior.
- Do not redesign unrelated UI.
- Do not change Supabase schema unless required and documented.
- Prefer the existing mobile QA harness and smoke scripts.
- Update docs/qa/mobile-pwa-qa-log.md or docs/qa/mobile-viewport-audit.md as appropriate.

Stopping condition:
- The bug no longer reproduces in the closest practical automated check, or it is documented as requiring final real-device confirmation.
- Relevant lint/typecheck/build/test/smoke checks pass.
- QA docs include root cause, files changed, verification, and remaining risk.
```

## Release Notes

| Date | Release/check | Devices | Result | Artifact or evidence | Follow-up |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

November 1, 2026: Will & Kirk locked-cover countdown and branded badge passed
iPhone/WebKit and Android/Chromium browser emulation. Physical installed-PWA,
background/lock-screen behavior and the actual November 6 timed unlock remain
unverified. See `output/playwright/will-kirk/scheduled-visual/` for browser proof.

### Delivery closeout - November 15, 2026, 18:59 UTC

**TestFlight1.0.1(31) is available** in ShadoChat Internal Beta. Apple readback
confirms VALID / IN_BETA_TESTING, existing tester preserved, prior builds retained.
EAS build `013f275a-01a9-46a0-8042-21351ec19d79` and submission
`8f3069c0-7bc5-4bae-9ce5-cb82bae38b47` FINISHED. Apple build
`958f0b9a-d609-44e3-82cc-2542c883f9c6`. Compiled IPA includes actual startup-work
bridge and existing ShadowChatClipboardModule; profile and notification extension
present. SHA256 `957d031de37407baa8652aaea97a90ba1b30dbe260fb427953c5a69222c94436`.
Build30 is superseded. Public App Store1.0/build26 remains READY_FOR_SALE;
no public App Store release performed.

Paired hosted web source25e86029 is published/verified on member and demo. All
local/browser checks above passed on the final relevant source. Physical iPhone,
native Simulator and authenticated production-member acceptance remain unverified;
synthetic demo/browser lifecycle checks are distinct from OS suspension proof.

iPhone acceptance: install1.0.1(31), cold launch; reopen after short pauses and
several minutes, waiting long enough for the actual recovery loader to appear;
repeat at least5 cycles. Confirm one continuous forward fill reaches100% and
messages appear at their intended position immediately, without the transient
bottom arrow/jump. Check normal send/live receive, saved history/unread/exact
thread targets, and reduced motion. Preserve legitimate history navigation.

Final receipt: `output/tasks/ios-loading-resume/revision3/release/build31-testflight-availability.json`.
Resumable handoff: `output/tasks/ios-loading-resume/HANDOFF.md`.

### Loading redesign phone review - November 15, 2026

TestFlight1.0.1(32) is available, rebuild source b1fecabf. Apple readback at
22:39:25 UTC confirms VALID / IN_BETA_TESTING in ShadoChat Internal Beta.
This is the gold-ripple/full-layout redesign, not build31's existing loading fix.

Install build32 from ShadoChat Internal Beta and check:

1. Cold launch: new gold-ring composition, readable headline and bottom status;
   no content behind the notch/home indicator, and no artificial startup delay.
2. Reopen after2-5seconds,30-60seconds and several minutes; repeat five times.
   When recovery needs a loader, the fill stays attached to the left and moves
   forward with real work. Ready apps should return immediately without a forced
   loading performance.
3. Turn on Reduce Motion and reopen; decorative rings remain still and startup
   completes normally. Check enlarged system text and landscape: content remains
   readable/reachable without clipped status.
4. Confirm normal community handoff, first messages, sends and clipboard media.

Browser and unit tests cover relevant presentation/lifecycle behavior; physical
phone acceptance remains with the user. No public App Store release authorized.
Evidence: isolated loading-redesign checkout output/loading-redesign/DELIVERY.md.
### Fable loading comparison phone review - November 15, 2026

Tayler tested and liked Opus build32; this is user-reported design acceptance,
not confirmation that every technical checklist item was exercised. He then
reviewed the replacement Fable preview and preferred it over its rejected arch
draft. Preserve build31(original),32(Opus) and33(Fable) for comparison.

After build33 availability is confirmed, install1.0.1(33) and check the larger
unframed mark, soft glow and small dot pulse. Cold launch, reopen after2-5seconds,
30-60seconds and several minutes, and repeat five cycles. The fill must remain
left-attached and advance with real work. Ready apps must return immediately.
Check Reduce Motion, enlarged text, landscape, notch/home-indicator clearance,
normal community handoff, sends and clipboard media. Confirm the native gold
shadow/glow renders on iOS; browser screenshots use CSS shadows and are not proof
of the native shadow renderer. No public App Store release is authorized.
Final availability/evidence: isolated loading-fable checkout output/loading-fable/DELIVERY.md.

Apple readback 2026-11-15T23:16:59.017Z: 1.0.1 (33) VALID / IN_BETA_TESTING in ShadoChat Internal Beta. Apple build db2e9595-2a2e-4e70-a518-2e268f4ad101. Existing tester and comparison builds31,32,33 preserved. Public App Store1.0/build26 unchanged. EAS114d62f4-e453-4795-85c5-c7676f1635a4 and submission2b5aa1c6-ceeb-407d-a48a-3aac4538d575 both FINISHED.
Final receipts: output/loading-fable/build33-testflight-availability.json and
build33-ipa-verification.json in the isolated loading-fable checkout. Phone review
of build33 remains pending with Tayler.

### Loading design selected - November 15, 2026

Tayler selected TestFlight 1.0.1 (33), the revised Fable loading design, as the version to keep on November 15, 2026. Use source819b2687b9df6ded47b36417ae4ec9bf4df911b8 as the approved loading-design baseline. Earlier builds remain preserved. This records design acceptance; it does not assert completion of every device checklist item or authorize public publication.
