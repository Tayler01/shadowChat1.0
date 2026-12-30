# ShadoChat mobile audit and repair plan

**14 December 2026 · Mobile web and installed PWA · App Store 1.0.3 (45) · Internal TestFlight 1.0.4 (46)**

## December 22 implementation checkpoint for internal build 47

The table below covers all 126 audit IDs once in the original 15 work packages. Each entry describes the candidate source or retained behavior. Local checks use fixtures unless explicitly identified. The last column calls out additional constraints. Every native change still needs an installed iPhone check. The original findings below are the December 14 baseline.

The candidate combines the active beta, the shipped web fixes, all 18 pending December 20 paths and the recovered Last Dispatch work. Classic Runner remains available. The public website, earlier iPhone hosts and the shared services remain separate from this candidate.

- General uses a single timeline. A tap on the quote goes to the exact parent. Some beta alerts still contain thread identifiers, which resolve to the selected message. Small conversations follow live arrivals. Longer histories retain the reader’s place.
- Catch Up tracks the finger and disintegrates the row before closing the gap. Failed writes restore the row. Reduced motion keeps an accessible exit.
- Hype celebrates for eligible viewers when visible or on return. Unseen bursts share a Wave and retain individual receipts. The existing eligible iOS alert supports Hype. The proposed worker changes preserve separate records for events in one minute and recheck delivery policy. Live APNs, mute and cold launch need device proof.
- Newly found issues include stale receipts for visible reply reactions, old-account DM responses, late GIF selection, a clipped install retry and a short-history scroll anchor. Tests now cover these cases.
- Keep game categories gated until separately approved. The proposed War migration and two worker updates are separate from this build. Existing installations can still race on a simultaneous membership write. Feedback archive and restore need their shared migration. The client does not delete feedback as a fallback.

Evidence is in the local task folder **output/tasks/shado-testflight-polish**. Inspect the matching feature notes, test logs and cross-reviews there. Phone captures and the isolated two-session tests are under **output/playwright**. Use [the physical testing checklist](qa/real-device-mobile-validation.md) to distinguish device checks from emulation.

<details>
<summary>Implementation and remaining checks by audit ID</summary>

| Package | Audit ID | Candidate behavior | Additional check or dependency |
|---|---|---|---|
| 1A · Protect account boundaries | A04 | Discard stale profile responses | — |
| 1A | A05 | Scope private block state to the session | — |
| 1A | A06 | Keep queued messages until sign-out succeeds | — |
| 1A | G01 | Keep city responses private to the current member | — |
| 1A | G03 | Separate War campaigns by account | — |
| 1B · Protect capture and message intent | M01 | Serialize microphone access and release tracks | Device microphone check |
| 1B | M02 | Use explicit AI commands and draft private answers | — |
| 1B | M03 | Review the material before summarizing | — |
| 1B | M10 | Respect IME composition | — |
| 1B | M14 | Review voice notes before sending | Device playback check |
| 1C · Protect edits, saves and attachments | V01 | Keep draft checks read-only | — |
| 1C | V02 | Reconcile local and remote edits in the picker | — |
| 1C | V04 | Bind the visible caption and reply target to the send | — |
| 1C | V05 | Recover uncertain inserts before retry | — |
| 1C | V07 | Protect pending Studio edits | — |
| 1C | N03 | Preserve existing collection membership on repeated Save | — |
| 1D · Protect privacy and operator history | N02 | Redact failed or partial inbox previews | — |
| 1D | A12 | Allow Claim before evidence opens | — |
| 1D | A13 | Group each reporter’s account and permitted evidence | — |
| 1D | A14 | Review actual restrictions and recheck before applying | Concurrent operator edits still need a service transaction |
| 1D | A22 | Archive feedback without deleting linked history | Archive RPC pending |
| 1D | A23 | Require a matching archive receipt | Archive RPC pending |
| 1E · Keep sign-in and public iPhone access working | I01 | Load all four policy routes and return safely | — |
| 1E | I02 | Describe only available safety actions | — |
| 1E | I03 | Recover startup errors without an endless loader | — |
| 1E | I05 | Explain origin changes and how to recover local work | Earlier build needed to retrieve unsent work |
| 1E | I11 | Apply the same deletion confirmation and receipt checks | Controlled account check |
| 1E | A01 | Keep signup and resend together. Focus rejected invites and distinguish connection or account setup failures | Controlled email check |
| 1E | A02 | Release the recovery session on exit | Controlled recovery check |
| 1E | A03 | Reject expired or unproven confirmation | Controlled email check |
| 1E | A07 | Resume deletion from a validated receipt | Controlled account check |
| 2A · Keep conversations usable through rotation | U01 | Fit the selected DM in landscape | — |
| 2A | U02 | Keep filter names and previews readable at large text sizes | — |
| 2A | U03 | Distinguish people from pending requests | — |
| 2A | U04 | Constrain menus to the visible keyboard area and handle Escape | — |
| 2A | U05 | Scroll the draft before it consumes the conversation | — |
| 2A | U06 | Reserve room for status and jump actions | — |
| 2A | U07 | Enlarge avatar controls | — |
| 2A | M09 | Keep the composer mounted across rotation | — |
| 2B · Make delivery and history recoverable | M04 | Keep failed replies available for retry | — |
| 2B | M05 | Give confirmed rows priority over stale outbox entries | — |
| 2B | M06 | Keep replies visible when the parent is unavailable | — |
| 2B | M07 | Retry the failed DM cursor read | — |
| 2B | M08 | Reconcile unconfirmed delivery using the original ID | — |
| 2B | M11 | Count each inline reply once | — |
| 2B | M12 | Recover failed replies outside the parent window | — |
| 2B | M13 | Provide retry for failed history and jumps | — |
| 2B | M15 | Notify only on reaction additions | — |
| 2B | M16 | Avoid typing signals on draft restore | — |
| 2C · Open alerts once and clear the right event | I04 | Wait for the selected item to render before confirming | Native delivery check |
| 2C | I06 | Open in the existing WebView and preserve drafts | Native navigation check |
| 2C | I07 | Remember intentional device opt-out | Native permissions check |
| 2C | I08 | Separate lock-screen settings from app preview choices | Lock-screen check |
| 2C | N01 | Deduplicate foreground and browser presentations | Live delivery check |
| 2C | N04 | Mark only IDs captured at confirmation | — |
| 2C | N05 | Recover deployed worker contracts and compare the service versions | Service changes pending |
| 2C | N06 | Dispatch one warm notification intent | — |
| 2C | N07 | Clear old reply alerts by exact identity | Live tray check |
| 2C | N09 | Navigate immediately and retry receipts separately | — |
| 2C | A10 | Acknowledge only the displayed request revision | — |
| 2C | A28 | Update the device time zone without changing hours | — |
| 2D · Make restarts and failed downloads recoverable | R01 | Bound celebration lifetime and honor Comfort | — |
| 2D | R02 | Preserve active countdowns across refreshes | — |
| 2D | R03 | Acknowledge only the destination build | — |
| 2D | R04 | Manage dialog focus and retain reachable actions | — |
| 2D | U08 | Cache a recovery screen with retry | — |
| 2D | G09 | Recover a failed game or radar download without losing the app | — |
| 2D | I09 | Keep keyboard-safe, accessible recovery controls | Physical keyboard check |
| 2D | I10 | Offer recovery when opening external help fails | — |
| 2E · Fix repeated actions and blocked journeys | V03 | Show both category and Pin hits | — |
| 2E | V06 | Preserve the Live send receipt on follow-up failure | — |
| 2E | G02 | Consume accepted Checkers invitations | — |
| 2E | V08 | Roll back only the failed heart | — |
| 2E | V09 | Separate append failures and retry Theater paging | — |
| 2E | V13 | Preserve the prior comment draft | — |
| 2E | V15 | Clear old Pin results immediately | — |
| 2E | V16 | Require a working Live subscription before showing sync | Provider check |
| 3A · Finish inbox, discovery and relationships | N08 | Page through older notifications by category | — |
| 3A | N10 | Refresh the inbox summary on badge hints | — |
| 3A | N11 | Discard old collection responses | — |
| 3A | N12 | Page older saves independently | — |
| 3A | N13 | Keep successful sources visible during a partial failure | — |
| 3A | N14 | Suppress superseded results | — |
| 3A | N15 | Restore focus and reading position after drilldown | — |
| 3A | N16 | Expose missing notification choices in both editions | — |
| 3A | N17 | Label the scope of the unread count | — |
| 3A | N18 | Announce search state and availability | — |
| 3A | A08 | Show presence freshness and retry | — |
| 3A | A09 | Discard late profile taps | — |
| 3A | A11 | Compare the saved circle before replacing membership | Atomic save needs the new shared revision RPC |
| 3B · Complete feedback and admin workflows | A15 | Retain notes across case refreshes | — |
| 3B | A16 | Page through each severity bucket | — |
| 3B | A17 | Review and remove individual feedback attachments | — |
| 3B | A18 | Invalidate revoked or expired copy actions | — |
| 3B | A19 | Confirm identity and role changes | — |
| 3B | A24 | Reuse the feedback ID and images after an uncertain result | — |
| 3B | A25 | Page to older decisions | — |
| 3B | A26 | Expire readiness with its evidence | — |
| 3B | A27 | Refresh the chosen approval’s history | — |
| 3B | A29 | Bring the chosen decision into view | — |
| 3C · Restore trustworthy weather and Play state | G04 | Reject old and incomplete weather summaries | — |
| 3C | G05 | Bound stalled refreshes and expire warnings | — |
| 3C | G06 | Reuse a single weather asset and queued ID | Controlled storage check |
| 3C | G07 | Distinguish saved GPS entries without revealing coordinates | Device location check |
| 3C | G08 | Label stale forecast times accurately | — |
| 3C | G10 | Open the correct War duel and check turn eligibility | Turn alerts need shared services and enrollment |
| 3C | G11 | Handle a second Chess invitation without losing the current seat | — |
| 3C | G12 | Stop audio on exit and restore rotation | Physical audio and rotation check |
| 3C | G13 | Load Play features on demand | — |
| 3C | G14 | Retain graphics defaults pending physical frame timing | Measure on hardware |
| 3C | G15 | Name the return destination | — |
| 3D · Clarify creation and playback | V10 | Use the embedded player’s sound controls | — |
| 3D | V11 | Retry loading and wait for player readiness | — |
| 3D | V12 | Retain reading progress through Credits and rotation | — |
| 3D | V14 | Show the actual post audience | — |
| 3D | M17 | Open real GIF selection from the command | — |
| 3D | M18 | Remove thread entry and reject obsolete Hype draft targets | — |
| 3D | M19 | Replace the selected text at the caret | — |
| 3E · Finish accessible design and onboarding | U09 | Preserve the destination on More and Back | — |
| 3E | U10 | Simplify account entry and field actions | — |
| 3E | U11 | Give empty screens a next action | — |
| 3E | U12 | Unify surfaces and contrast across nine themes | — |
| 3E | A20 | Make Comfort reset reversible | — |
| 3E | A21 | Reject stale setup progress | Multi-device check |
| 3E | R05 | Respect playback and data preferences | Installed Android check |
| 3E | R06 | Offer manual steps and retry only the failed installation save | Installed browser check |

</details>

## What to fix first

**Keep build 46 internal while the highest-impact issues are addressed.** Ship narrowly tested fixes to the public website and Store 45 independently as they become ready. A web deployment alone will not update either iPhone host. The release decision is a recommendation. This audit made no product, account, database or deployment changes.

The strongest signal is loss of control during a transition. A second tap can start a second recording. A late response can restore another account’s state. Turning the phone can erase attachments or leave a conversation offscreen. The most valuable design improvement is for the app to preserve what the member was doing and show exactly what happened.

| Priority | What the member or operator experiences | Start here |
|---|---|---|
| Capture and privacy | Stop can leave the first simulated microphone track active. A normal DM mention can call the AI adapter. A failed privacy lookup can show raw preview text. | M01–M03, N02 |
| Account boundary | Delayed saves and failed refreshes can show the wrong profile or a prior private list. Failed sign-out can delete retry data. | A04–A06, G01, G03 |
| Posting and recovery | A local Pin edit can disappear. Quick Save can strip a folder and note. Retrying an attachment can post earlier text to the wrong parent. | V01–V05, N03, M04–M08 |
| iPhone access | All four Store 45 policy links can sit behind a stuck loading layer. The beta’s safety text points to unavailable controls. Signup and reset can lose the next step. | I01–I05, A01–A03 |
| Ordinary phone use | Selected DMs vanish across a wide range of landscape widths. General loses staged images on rotation in web and 46. Large type clips key actions. | U01–U06, M09 |
| Alerts and decisions | One push can be displayed twice. An alert can clear before its destination opens. Case evidence and current restrictions can be incomplete. | N01, N04–N07, I04, A12–A14 |

**First repair review.** Start with three small changes that have clear failure tests. Guard the recorder and tear down every track (M01). Retain the retry queue on rejected sign-out (A06). Complete Store 45’s public-document loader independently of sign-in (I01). In parallel, reproduce the privacy paths with the real provider hierarchy, then contain them before broader feature work. Start visual tests for U01 and M09 immediately so a responsive refactor cannot repeat those regressions.

## Reading the register

There are **126 entries** grouped into **15 repair packages**. **44 are P1** because they can block a core action, lose work, expose unintended information, or undermine high-impact decisions. **73 are P2** for reliability, accessibility or common friction. **9 are P3** for refinements. These are recommended priorities, not 126 verified incidents. Findings can share a cause. Each has a primary package so work is counted once.

| Evidence group | Count | What it establishes |
|---|---:|---|
| Observed | 60 | Local interaction, isolated component or helper outcome, or recorded screenshot. A reproduced request proves the outgoing intent only. Some effects still depend on a server, clock or real phone. |
| Source | 39 | A concrete route or code path was traced. Reproduce its user-visible effect before changing behavior. |
| Risk | 13 | A condition such as deployment parity, network timing, account replacement, permission or upgrade must be demonstrated. |
| Design | 14 | A usability recommendation, sometimes supported by measurements. Compare alternatives with users and the existing controls. |

The detail under each ID limits the claim. Counts represent the strongest evidence for the primary symptom. The release-specific scope matters more than the count. For example, M09 stages real local files in the browser while the recording-loss path is a source risk. No customer incident, production data leak or live unauthorized AI post was established.

## Which release is affected

| Surface | Verified reference | Consequence for implementation |
|---|---|---|
| Web, mobile Safari, Chrome and PWA | [Public build manifest](https://shadochat.online/.well-known/shadowchat-health.json) and remote main agreed on `24b59f899f87890576c1a0c2073eaf5d1eff6a02`. | Use this source or a verified successor. Recheck backend separately. |
| Public iPhone | [App Store](https://apps.apple.com/us/app/shadochat/id6792533179) 1.0.3, review receipt for build 45, [member host](https://dec01-build45--shadowchat-streamlined.netlify.app/.well-known/shadowchat-health.json) `50aceff9`. | Separate streamlined code, inline replies and reporting. Five primary destinations. Preserve what already works, including attachment retention on rotation. |
| Internal iPhone beta | TestFlight 1.0.4 (46), native `75e9b2d2` and [member host](https://ios46--shadowchat-streamlined.netlify.app/.well-known/shadowchat-health.json) `777fd8fc`. | Full tabs based on the web app with iOS-specific gates. Recheck both member and demo hosts. The origin changed from 45. |
| Shared services | Source, migrations, staged release records and synthetic service responses. | Active Edge Function digests, linked schema, Auth settings, provider privileges and real deliveries still require a dated read-only comparison. |

The starting checkout at `C:/repos/chat2.0` was on October commit `39ae5a27` with 366 existing changes. They were preserved. Web source and its local test bundle came from `C:/Users/tayle/.codex/worktrees/will-kirk-listener-20261214/chat2.0`. Store and beta sources came from `C:/repos/sc-ios44-preview-trace` and `C:/Users/tayle/.codex/worktrees/ios46/chat2.0`. Resolve code references at the specified revisions. Do not cut a release from the audit checkout.

## Coverage and evidence

| Area | Covered | Remaining acceptance |
|---|---|---|
| Account lifecycle | Sign-in, invite, verify, resend, recovery, first use, membership, switching, profile, deletion and sign-out | Real mail links, native autofill, expired session, interrupted deletion and isolated cleanup |
| General and DMs | Text, nested and inline replies, search, actions, history, typing, drafts, read position, errors, Hype, emoji, AI, uploads, recording, GIFs and rotation | Simultaneous real clients, paste and capture, low-memory resume, bad network, reconciliation and Storage cleanup |
| People and safety | Presence, requests, circles, visibility, blocking, reporting, case evidence, moderation, roles, feedback, approvals and health | Actual reciprocal access across clients and role boundaries with disposable data |
| Alerts and discovery | Banner, push, worker, tray, badges, inbox and summary, exact destinations, saved messages and Pin collections | APNs, normal installed PWA, Focus, preview policies, device sound, lock screen, tapping through sign-in |
| ShadowPin | Feed and audience, categories, search, creation, editing, posting, comments, viewer, reactions, Studio, paging and playback | Interrupted uploads, real processing, provider cleanup, background eviction, revoked access and private media fetches |
| All nine Play destinations | Circuit, Runner, War, Chess, Checkers, Shado Live, Shado TV, Will & Kirk and Mystery. Routes, state, invitations, media controls and selected gameplay evidence | Complete campaigns and saves, multiplayer, live rooms, sustained performance, real streaming and interruption tests |
| Weather | Private preferences, compact widget, GPS, saved places, forecast freshness, alerts, radar and sharing | Real permission changes, service degradation, location changes and controlled share cleanup |
| Shell and preferences | Tabs, gestures and history, theming, touch and text, loading, release prompts, install, offline, audio, reduced motion and Golden Egg | Physical keyboards, safe areas, VoiceOver, TalkBack, theme and audio matrix on devices |

**Preserve scope.** Boards, News, Art Board, ESP Bridge, Activity HQ and general member report intake stay paused on the full default experience. Keep the operator center, Store 45 reporting and the separate eligible Live path distinct. Keep the private AI Catch-Up trial gated. Missing features in streamlined 45 are not automatically defects. Do not expand the product during stabilization.

**Checks from this audit.** Node 24.15.0 ran 22 focused Jest suites on web with 496 passing tests. Another 72 native source tests passed in the beta workspace. Additional isolated probes exercised cases outside those tests. The local 45 bundle built from a clean source. Main’s existing build passed the budget verifier at 298.57 KiB gzipped initial HTML and preloads. The 118.65 MiB raw deployment includes optional assets. That number is not a first-load measurement.

**Browser evidence.** WebKit 26.5 and Chromium 158 ran isolated profiles with synthetic members. Main covered 320 × 568 at 130% Comfort, 390 × 844, 412 × 915, 844 × 390 and 1366 × 820 plus focused width and text sweeps. Hosted editions covered compact and standard portrait and resizing. The primary survey covered sign-in, signup, General, DM list and conversation, Pins, Active, Settings and, on the full clients, Catch Up, Discover, Play and Weather. The status and release scripts were exercised separately. An additional Chromium check enabled the actual worker and forced an offline reload.

**What passed.** Four final portrait runs, covering web in both engines and the two hosted clients in WebKit, each produced one correctly addressed synthetic General insert and one DM insert. Each showed the sent text once. The web app returned to sign-in after connectivity was restored. Play, Weather and full Settings generally retained readable hierarchy. Prior same-revision acceptance covered three-profile entry into all nine Play tiles, nine theme choices, twelve Chromium sound previews and nine operator pages. Those earlier checks are supporting evidence, not a fresh hardware run.

**Test limits.** The fixture replaced authentication, APIs, realtime transport and native bridge. It also suppressed real media capture. The first message stub did not model readback correctly. A populated follow-up returned too many matches for a unique lookup. Both were corrected for the final send run. Early blank lists, retry banners from that lookup and the synthetic reconnect state are excluded as product failures. WebKit also reported ResizeObserver and foreground-request warnings around navigation. Reproduce on hardware before attributing them to members. Xcode’s simulator command was unavailable on this Windows host. No live posts, pushes, account changes, moderation actions, payments or releases were performed.

**Evidence index.** Audit captures, selected logs, scripts and measurements are local in `C:/repos/chat2.0/output/playwright/shado-mobile-audit-dec14/`. Use `persistent.log` for the corrected sends, `ranges-*.json` for layout, `rotate-*.json` for staged files, `confirmed-*.json` for control geometry, `offline.log` for recovery, and `focused-tests.log` for Jest. Earlier integration proof lives in the main worktree’s `output/tasks/shado-tabs/HANDOFF.md` and `output/tasks/play-suite-integration/HANDOFF.md`. The interactive edition embeds selected screenshots. It opens offline.

## Repair sequence

**Prepare the baseline first.** Freeze the three source identities, hostnames and flags. Inventory the deployed functions and migrations before any server work. Capture device baselines and promote each local reproduction to a regression test against the live component hierarchy using isolated data. Include account, conversation, operation ID and revision in diagnostic comparisons. Keep tokens, user content, location and media out of logs.

**Run stage 1 in parallel where ownership permits.** Prioritize private content, recording and irreversible loss. Each row has a lead discipline and a passing condition. Split the row into small reviewable changes by finding. Coordinate any shared composer, AuthProvider, inbox or Settings edits under a single owner. Start each later package as soon as its dependencies pass. A high-risk failure in a later package, especially U01, M09, R01 or R02, deserves an early targeted fix as soon as its dependency is covered.

| Stage and lead | Requires | Issues | Deliverable and check |
|---|---|---|---|
| **1A · Protect account boundaries** · Identity + data | Baseline | A04 A05 A06 G01 G03 | Track the signed-in owner across async work and local data. Keep the queue on failed exit. Reverse two users’ response order and verify complete isolation. |
| **1B · Protect capture and message intent** · Composer + privacy | Baseline | M01 M02 M03 M10 M14 | Enforce one active recorder. Require intentional commands and review before AI sharing. Test rapid taps, IME and teardown. No orphan track or unintended request. |
| **1C · Protect edits, saves and attachments** · Creator + Library | Baseline | V01 V02 V04 V05 V07 N03 | Preserve dirty revisions, freeze or confirm the outgoing caption and parent, and make retries safe. Drop a receipt and restore one correct item. |
| **1D · Protect privacy and operator history** · Safety + backend | Baseline | N02 A12 A13 A14 A22 A23 | Default to private previews, preserve case evidence, load actual restrictions and protect linked records. Prove safe partial failures with permissioned fixtures. |
| **1E · Keep sign-in and public iPhone access working** · Auth + iOS | Baseline | I01 I02 I03 I05 I11 A01 A02 A03 A07 | Patch Store 45 policy readiness independently. Fix signup and reset transitions. Test interrupted launch, deletion recovery and an in-place upgrade before broadening the beta. |
| **2A · Keep conversations usable through rotation** · Mobile layout + composer | 1B | U01 U02 U03 U04 U05 U06 U07 M09 | Choose one responsive pane policy and keep the composer mounted. Gate on the width sweep, touch targets, staged attachments, keyboard, large text and focus. |
| **2B · Make delivery and history recoverable** · Messaging + data | 1A, 1B | M04 M05 M06 M07 M08 M11 M12 M13 M15 M16 | Reconcile by client ID, restore missing roots safely and separate delivery from cursor state. Pass two-person network loss and history replay without duplicates or hidden work. |
| **2C · Open alerts once and clear the right event** · Notifications + iOS | 1A, 1D, 1E | I04 I06 I07 I08 N01 N04 N05 N06 N07 N09 A10 A28 | Verify deployed versions first. Align push contracts, receipt, route, read, mute and badge behavior. Replay cold, foreground, grouped, delayed and mixed-version events. |
| **2D · Make restarts and failed downloads recoverable** · Platform + PWA | 1A, 1E | R01 R02 R03 R04 U08 G09 I09 I10 | Preserve unsent work. Prove one bounded recovery, a working exit and actual version confirmation through offline launch, missing modules and refresh. |
| **2E · Fix repeated actions and blocked journeys** · Media + Play | 1C, 2B | V03 V06 G02 V08 V09 V13 V15 V16 | Apply confirmed operations once. Make results, drafts and Back reliable. Test failed refresh, pending edits, 5+ category matches, accepted invites and Live reconnect. |
| **3A · Finish inbox, discovery and relationships** · Search + social | 2B, 2C | N08 N10 N11 N12 N13 N14 N15 N16 N17 N18 A08 A09 A11 | Page beyond current limits. Protect query, owner and return context. Revoke access during search and verify counts, availability, focus and scroll. |
| **3B · Complete feedback and admin workflows** · Operations + safety | 1D | A15 A16 A17 A18 A19 A24 A25 A26 A27 A29 | Preserve notes, history and approvals. Test expired roles, concurrent edits and queues over their limits. Confirm no action repeats on read retry. |
| **3C · Restore trustworthy weather and Play state** · Weather + games | 1A, 2C, 2D | G04 G05 G06 G07 G08 G10 G11 G12 G13 G14 G15 | Handle expiry and GPS, fix targeted invites, split optional downloads and govern audio. Benchmark on the same phones, then test every return path. |
| **3D · Clarify creation and playback** · Media + composer | 1B, 2E | V10 V11 V12 V14 M17 M18 M19 | Name audiences and irreversible actions. Reconcile player state with controls. Run permission, playback interruption, chapter progress, Hype and picker checks. |
| **3E · Finish accessible design and onboarding** · Design system + mobile | 2A, 2D | U09 U10 U11 U12 A20 A21 R05 R06 | Compare navigation and a leaner entry flow. Exercise all themes, Comfort, focus, install and first-run states. Require legible labels and understandable outcomes. |

## How to accept and release the work

1. **Require a failing test or a documented design baseline for every ID.** Keep one responsible owner, affected editions, a before/after capture or test trace, and the exact source revision. Close a conditional risk with evidence if its preconditions cannot occur. Separate delivery, receipt, UI freshness and device observation.
2. **Make backend changes compatible first.** Compare deployed schema, RLS, RPCs and functions to source. Prove changes on isolated infrastructure. Preserve flat General history and server-owned reply projections, private collections and weather, reciprocal blocks, DM independence, one full admin and existing paused features. Keep old clients working through rollout. Stage additive changes and rehearse rollback before any cleanup.
3. **Run the checks on the frozen repair branch.** Use Node 24, lint, app TypeScript, build, affected Jest and Node tests, build budgets and paused-feature checks. Include both edition builds and native tests for shared changes. Run the broader suite at integration, review migrations independently and record fixture cleanup. A passing build does not resolve a visual or hardware issue.
4. **Use a device matrix.** Keep Store 45 as a control alongside a fresh 46 install and an in-place upgrade. Include a compact supported iPhone, a current large iPhone, Safari and Home Screen, Android Chrome and installed PWA. Use two accounts across platforms. Repeat foreground, locked, cold, background, interrupted upload, audio interruption, permission denial, weak connectivity, low-power mode and account switch. Check light and dark variants, every theme, large type and touch, reduced motion and transparency, VoiceOver and TalkBack. Include desktop and tablet widths around 768 and 1024.
5. **Define the pass bar before testing.** Require zero silent losses or duplicate sends, one visible recipient update and one intended alert per eligible event, exact target and read reconciliation, no stale owner data, no lingering capture, and a usable exit on every failed load. Compare first usable chat, first local echo, recipient latency, reconnect catch-up, battery and dropped frames against the same device and network baseline. Proposed initial targets are a local echo within 150 ms at p95 and no more than 10% regression in other measured p95 timings. Collect at least 30 comparable attempts per critical path before relying on a timing comparison. Treat these as proposed targets, not achieved results.
6. **Validate design with tasks.** Put the current and candidate build in front of five representative members. Ask them to recover a sign-in, locate an unread DM, send a photo with a caption, return to the matching reply, find a saved item and change one alert setting. Observe completion, duplicate taps, backtracks and moments of uncertainty. Require unassisted completion of the critical tasks. Repeat failures after revision and verify access with assistive technology.
7. **Release in reversible increments after authorization.** Use the main-only web release policy and preserve separate iPhone binaries and hosted aliases. Verify the authorized production manifest and immutable assets, then do controlled two-account checks. Keep known-good bundles available for rollback. Stop expansion for wrong-owner state, duplicate delivery, inaccessible chat, data loss, failure to start or a new recording leak. Roll back the affected client or flag while preserving compatible data. Watch initial rollout and the next full day for recurrence before widening.
8. **Before public iPhone review**, reconcile upgrade recovery, accurate safety and deletion guidance, review access, listing and privacy disclosures, SDK warnings and documented GIF provider coverage. The previous beta receipt notes a pending KLIPY approval question. Verify it before real provider testing. No purchase or provider permission is assumed.

**Design resources.** Reuse the existing mobile footer, focus handling, Comfort provider, theme variables and native primitives. Radix, Base UI and Vaul were considered for overlays. The existing shared approach is the first choice. Revisit an external primitive only for a demonstrated behavior gap. No library, artwork or license change is required by this plan.

## Detailed findings

Each entry includes the affected behavior, evidence or source location, proposed repair and verification. Paths refer to the edition named in each section. W means full web, S means public Store 45 and B means beta 46. The package table is the work order. The register is grouped by product area for lookup.

## Phone layouts, navigation and PWA behavior

Web is the local production-mode bundle from main `24b59f89`. Store 45 is a separate clean local build of `50aceff9`. Beta 46 uses the existing QA build marked `777fd8fc`. Both iPhone clients were exercised as hosted web content in WebKit with a stub bridge. The signed-in screens use fictional members and intercepted responses. The device keyboard, app installation and physical rotation still require on-device checks. Dimensions below are CSS pixels. A 44 × 44 control is a proposed app design target, not a compliance judgment.

### U01 · P1 · Opening a DM at landscape widths leaves the thread off screen

*Package 2A · Observed*

**Reproduced · web, Store 45 and beta 46.** Open an existing conversation, change width and select it again. At 768, 812, 844, 915 and 1023 px the active message stack measured zero pixels wide in all four runs. At 844 the composer started at x=917 on web WebKit. Its center failed hit testing. The selected row still looks valid. On a fresh deep link the floating down arrow can cover the row menu as well. Controls returned at 767 and 1024. No page-wide overflow warning caught this. See `ranges-*.json` and `web-wide-thread.jpg`.

**Trace and fix.** `src/hooks/useIsDesktop.ts:4–21` switches at 768. `src/components/dms/DirectMessagesView.tsx:1477–1501,1627,1662` shows both panes then, while the nonshrinking list keeps full width until 1024. Store overrides have the same mismatch at 1513,1535–1536. Choose one pane based on actual available content width. Keep the selected chat and a visible Back button until both panes fit. Coordinate with M09 and make room for the sidebar.

**Pass when** picking, deep linking, rotating, split view, resuming, opening the keyboard and typing all leave a visible conversation and tappable Send. Repeat at the tested widths, one pixel around both breakpoints and at 130% text. Assert child width, hit testing and the active recipient, not just document width.

### U02 · P2 · Large text turns DM filters into initials and hides useful previews

*Package 2A · Observed*

**Reproduced · all three.** At 320 × 568 with Comfort text at 130%, full web and beta reduce Inbox, Unread and Archived to “I…”, “U…” and “A…”. The web labels each have 32 px for 49, 63 and 78 px of text. A short name and its preview truncate to “Mir…” and “Y… P…”. Store 45 also loses the name, Inbox and Archived. At 390 the web Unread and Archived tabs still clip, and at 412 Chromium Archived clips. At 390 with default text, the search hint cuts off despite room reserved for an absent Clear control.

**Repair and acceptance.** In `src/components/dms/hub/DMHubInboxControls.tsx:42–60,103–121` and `DMHubConversationRow.tsx:156–209` give search a whole line when needed, use a short hint, reserve Clear only when present, omit zero counts and allow a scrollable labeled filter row or a compact picker. Move time below the name at high scale. Keep names and a useful preview ahead of decoration. Test 0, 1 and 99+ at 320, 375, 390 and 412 with standard and maximum text. All filter names must be readable.

### U03 · P2 · Connections loses the distinction between people and requests

*Package 2A · Observed*

**Reproduced · all three.** At 390 × 844 the selected Connections label truncates even at the default size. At 375 × 667 and 130% text the first two choices read “Co…” and “Re…”. A person cannot reliably tell pending requests from the current list. See `confirmed-web-se-connections.jpg` and `src/features/connections/ConnectionsHubSheet.tsx:457–490`.

**Repair and acceptance.** Give the second level its own responsive layout. Use clear, short labels such as Friends, Received and Sent only if they match the relationship model. Prefer retaining Connections and Requests in a horizontally scrollable tab strip. Hide zero badges, keep the selected item visible and announce the full label and count. Test pending requests, circles, large counts, keyboard focus, close and return.

### U04 · P2 · The attachment menu can run above the screen and ignores Escape

*Package 2A · Observed*

**Reproduced · full web.** At 320 × 568 with text at 130%, the first Image button began at y=−28 with a 57 px height. Its upper half and label are clipped. The menu is positioned above the composer with hidden overflow. Pressing Escape after opening it left Voice visible in portrait on Chromium and WebKit, including both hosted editions. See `src/components/chat/MessageInput.tsx:345–361,1156–1239` and `confirmed-web-mini-attachments.jpg`.

**Repair and acceptance.** Bound the panel to the live visual viewport with safe-area padding and a scrollable interior. Keep edge actions reachable when the keyboard opens. Announce expanded state, support Escape and outside dismissal, and restore the trigger without reopening the keyboard. Check all items in both orientations with a reply, multiline draft and large text. Dismissing must never invoke an action.

### U05 · P2 · A multiline draft leaves almost no conversation above the keyboard

*Package 2A · Observed*

**Reproduced geometry · mobile web.** In a simulated 258 px visible height at 320 px width and 130% text, a 44-character draft wrapped to five lines. The text field grew to 166 px, starting at y=78. The composer began around y=63. The status pill and only remaining message compete for the same strip. The standard 390 px control retained usable history. See `confirmed-web-mini-keyboard.jpg`, `src/components/chat/MessageInput.tsx:395–401,1278–1295` and `src/App.tsx:220–258`.

**Repair and acceptance.** Limit the composer by the remaining usable height as well as line count. Scroll inside it after the cap, keep the caret visible and collapse attachment previews first. Preserve the latest message or reply context and Send. Test dictation, predictive bar, landscape, hardware keyboard and a 10-line paste. Confirm on real iOS and Android keyboards.

### U06 · P2 · Header, reconnect and jump controls cover conversation text

*Package 2A · Observed*

**Reproduced layout · web and hosted clients.** In a populated DM the floating identity and actions draw over the previous bubble at the top. The down-arrow disc obscures a line near the bottom when reading older content. A simulated disconnected transport also shows the recovery pill over the sender or timestamp. The fixture caused the offline state. It does not indicate a production outage. See `web-ios-thread-sent.jpg` and `second-web-ios-thread-sent.jpg`.

**Repair and acceptance.** Reserve a readable header band with an opaque or faded boundary and one place for connection status. Move Jump to latest to an inset rail or reserve enough scroll clearance. Preserve the first visible message’s offset when status changes. Check `src/components/dms/DirectMessagesView.tsx:1662–1718,1840–1849`, `src/components/chat/everyday-chat.css:351–381` and `conversation-status.css:4–35`. Reconnect with new messages, large text, a long name and an open keyboard. No control should obscure a stationary row or intercept its actions.

### U07 · P2 · Avatar actions have smaller touch areas than other message controls

*Package 2A · Observed*

**Measured · all three clients.** WebKit measured incoming DM profile buttons at 24 × 26 and Group chat at 32 × 32, next to 44 px message actions and 48 px composer buttons. The beta sign-in Terms and Safety links also measured 38 and 40 px wide. See `src/components/dms/DirectMessagesView.tsx:402–421` and `src/components/chat/MessageItem.tsx:497–514`. The issue is precision and consistency. Other nearby controls can be large enough despite small icons.

**Repair and acceptance.** Keep the avatars visually compact. Expand the interactive target into real, reserved space, or combine avatar and sender name as one named profile button. Aim for 44 × 44 or the larger Comfort setting. Wrap policy links when needed. Verify edges by tapping them and ensure targets do not overlap reply, scroll, long-press or adjacent links.

### U08 · P2 · Offline relaunch offers no recovery screen

*Package 2D · Observed*

**Reproduced · Chromium phone profile, signed out.** After a normal load the page was controlled by `/sw.js`. A forced offline reload returned `net::ERR_INTERNET_DISCONNECTED`. Going online and navigating again restored Sign in. `public/sw.js:1–30` manages worker activation and cleanup but supplies no navigation fallback. `src/main.tsx:56–65` and `src/lib/push.ts:141–185` tie worker registration to push support. This is an availability gap, not evidence that a live signed-in queue was lost.

**Repair and acceptance.** Provide a versioned, public, offline-only fallback with Retry, connectivity feedback and a safe return route. Keep private pages, conversations, auth data and media out of that cache. Separate shell recovery from push capability. Test installed cold start, fresh and updated worker, denied push, older tabs and restored network. No reload loop, cross-account replay or stale signed-in screen.

### U09 · P2 · More and Back can hide the current destination

*Package 3E · Design*

**Design with source trace · web and 46.** Two rows of navigation occupy the same space one at a time. Back changes the row without leaving Settings. More hides a selected Chat. The visible Back label conflicts with the history behavior a user may expect. DMs and Active use very similar people icons, with 10 px labels at standard scale. Store 45 already distinguishes DMs with an envelope. See `src/components/layout/MobileNav.tsx:70–78,133–143,203–224,271–291,329–338` and `src/components/chat/ActiveUsersButton.tsx`.

**Repair and acceptance.** Prototype a persistent primary row with a clearly named More sheet that identifies the selected utility and any unread state. As a lower-risk first step, distinguish the DM icon and rename the row switch Main tabs. Preserve all routes, gestures and badges. Compare finding Settings, Weather and search and returning to a DM without coaching. Require an unambiguous active destination and one predictable dismissal.

### U10 · P3 · Make account entry easier to scan

*Package 3E · Design*

**Design · all editions.** The same Sign in phrase appears as heading, switch and action. On the compact large-text signup view the logo, heading and switch consume most of the first screen. Store, beta and web also vary between signs of the old and new names. See `src/components/auth/LoginForm.tsx:368–410,460–565`, `index.html:10–18` and `public/manifest.webmanifest:2–5`.

**Repair and acceptance.** Reduce decorative height on short screens, keep a single prominent submit action and retain a small visible invite requirement on registration. Use persistent inline success/error steps from A01–A03. Compare approved display names across the icon, browser title, account form and email return. Do not change the store identity or app ID as a styling fix. Test autofill, show-password, one-handed use and a long inline error without losing the next step.

### U11 · P3 · Give sparse screens one useful next action

*Package 3E · Design*

**Design · mobile web and shared routes.** Active now explains silence and offers refresh. An empty Pins feed refers to a control at the top. Both leave most of the phone blank. The Connections sheet repeats several levels of navigation before the search field. See `src/components/chat/ActiveUsersView.tsx:94–145`, `src/features/shadow-pin/ShadowPin.tsx` and `src/features/connections/ConnectionsHubSheet.tsx:457–490`.

**Repair and acceptance.** Pair a truthful empty state with a useful, already permitted action, such as Find people or Create category. Keep a failed lookup separate from a valid zero. Respect profile visibility, audience and blocked relationships. Check a new member, no connections, no Pins, no visible people, offline and restricted roles. Do not add decorative cards or another global navigation layer.

### U12 · P3 · Preserve the visual strengths and simplify competing accents

*Package 3E · Design*

**Design · full web and beta.** Play’s illustrated banners, Weather’s sky and the plain Settings list already make distinct tasks recognizable. In chat, gold strokes and glows compete across outgoing messages, header buttons, the selected tab and Send. Group and DM also use different alignment and spacing. Check `src/index.css:1247–1266`, `src/components/chat/everyday-chat.css` and `src/components/layout/mobile-nav.css:22–41`.

**Repair and acceptance.** Keep existing obsidian and gold tokens. Use the strongest accent for Send or the selected destination. Quiet repeated borders and avoid giving ordinary messages the visual weight of Hype. Define shared sender, time, reply, unread and error typography while keeping group authors identifiable. Compare dense and sparse conversations, media, light and dark schemes, increased contrast, reduced transparency and motion. Preserve unmistakable failed and unread states without relying on color alone.

## iPhone app and hosted editions

The [US App Store listing](https://apps.apple.com/us/app/shadochat/id6792533179) shows 1.0.3, released December 2 for iOS 16.4 and later. The local App Review receipt in `output/tasks/app-store-reviewed45/apple-review-receipt.json` ties that version to build 45. The [45 member manifest](https://dec01-build45--shadowchat-streamlined.netlify.app/.well-known/shadowchat-health.json) reports streamlined source `50aceff9` in `C:\repos\sc-ios44-preview-trace`. This edition has its own group chat, DMs, ShadowPin, active users, search and settings surfaces.

The [46 member manifest](https://ios46--shadowchat-streamlined.netlify.app/.well-known/shadowchat-health.json) reports full iOS source `777fd8fc`. The December 14 receipt in `C:\Users\tayle\.codex\worktrees\ios46\chat2.0\output\tasks\ios-testflight-46\HANDOFF.md:97–103` records TestFlight 1.0.4 (46) as an internal beta, with native source `75e9b2d2`. It derives from web `24b59f89` and adds full tabs, GIFs and iOS account controls. Only Vite checks changed between native and hosted revisions. The two iOS versions use separate WebView origins. Repairs on the main website alone will miss those releases.

**Evidence.** I fetched both public member manifests and compared the served HTML, entry JavaScript and policy chunks byte for byte with their archived release files. All six matched. I ran the archives in isolated Playwright WebKit at 375 × 667 with each app's launch script, a recording bridge stub and outside network traffic blocked. I also reran 72 Node tests under build 46's `apps/mobile/tests` across launch, navigation, community, notification routes, transport, native scope and release configuration. All passed. These checks did not exercise a physical iPhone, APNs or member data. Path references below are relative to the named editions. Shared native paths are under `apps/mobile/src/` and are identical at the cited locations for builds 45 and 46.

### I01 · P1 · Four policy links stall behind the launch screen

*Package 1E · Observed*

**Reproduced · App Store 45.** From sign-in, tap Privacy, Terms, Safety or Delete Account. All four documents rendered underneath a fixed cover at 25%. A hit test over Back found the cover, and Playwright could not activate Back. Safety and Delete Account still showed the busy cover after 8.5 seconds. All four destinations became interactive in the 46 control. This affects access to instructions and support. Account removal itself was not exercised.

**Cause and fix.** In 45, `src/streamlined/main.tsx:19–25` mounts the progress cover globally. `src/streamlined/StreamlinedApp.tsx:169–181` returns policies before AuthGuard and MembershipGate, skipping milestones in `src/streamlined/loading/startupHooks.ts:4–23`. The cover stays interactive until completion in `src/streamlined/loading/StartupLoadingScreen.tsx:27–51`. Give public documents a separate readiness path that completes on document commit and exposes a recoverable error on chunk failure. Patch the actual 45 hosted edition first.

**Accept when** all four links, direct launches, membership links and Back work signed in and signed out, with the cover absent from hit testing and VoiceOver. Keep the 46 passing control.

### I02 · P1 · Beta safety guidance sends members to missing controls

*Package 1E · Observed*

**Reproduced link and confirmed build mismatch · 46.** Safety presents “Open my safety reports” and directions for reporting content. The 46 archive has no MyReportsPanel. The 45 archive has it. See `src/streamlined/StreamlinedPolicies.tsx:119–121,143–148`, `output/testflight46/stage-web.mjs:107–113`, `src/components/settings/settingsDirectory.ts:54`, `src/components/chat/MessageItem.tsx:406` and `src/components/dms/DirectMessagesView.tsx:325`. The beta disables general member reporting. Live has a separate provider path in `src/main.tsx:17–21`.

**Repair and acceptance.** Preserve the pause and operator center. Render guidance and destinations from the actual feature flags. Offer an accurate, reachable support path and blocking instructions. Reconcile the App Store safety promise before expanding rollout. Test member and demo builds with reporting paused, including a direct safety URL and Live's separate behavior. Every advertised action must land somewhere useful.

### I03 · P1 · A missing startup module can strand the native loader

*Package 1E · Observed*

**Reproduced bridge failure · 45 and 46.** Blocking only the entry module left 45 on “Opening your community…” and 46 with an empty root. A synthetic 404 document also produced no completion or failure signal. Normal sign-in reached 100% in both controls. Native page progress stops at 70% without the bridge. A 4xx response does not invoke the shell's 5xx recovery branch. See `lib/nativeLaunch.ts:8–10,23–35`, `community/NativeCommunityBoundary.tsx:169–171,194–227` and `app/index.tsx:616–644`.

**Repair and acceptance.** Detect failed main documents, module errors and stalled startup independently. Offer Retry and an offline explanation after a bounded wait, retaining true milestones. Never claim readiness on a timer. Test missing script, 404, 503, airplane mode, network restoration and a genuinely slow successful launch. Require one usable retry, no reload loop and no sign-out caused by transient loss.

### I04 · P1 · Notification taps clear alerts before the destination succeeds

*Package 2C · Source*

**Source · 45 and 46.** `hooks/useNativeNotifications.tsx:357–381,489–493` publishes the route then immediately starts marking every grouped event read. `lib/nativeAppBridge.ts:76–86` can merely queue that route. A failed remount, inaccessible destination or unsupported route falling back to Chat can therefore clear the alert before the person sees the target. This concerns notification event state, distinct from conversation read cursors.

**Repair and acceptance.** Acknowledge the exact destination, event and account from the visible web view before clearing an ordinary tap. Keep explicit Mark Read immediate. On cold or warm tap, fail the load, switch accounts and retry. The original alert must stay recoverable until correct rendering, with one badge transition and no unrelated read.

### I05 · P1 · Moving from 45 to 46 can interrupt sign-in and local work

*Package 1E · Risk*

**Upgrade risk · physical proof needed.** `apps/mobile/eas.json:71–90` changes the member and demo origins. In 46, `src/lib/supabase.ts:165–181,194–204`, `src/hooks/useDraft.tsx:19–23` and `src/lib/accountDeletionReceipt.ts:31–35,101–103` rely on origin-local storage. Native Auth has persistence off in `apps/mobile/src/lib/supabase.ts:32`. A new origin cannot assume access to old sign-in state, drafts or pending receipts. After a null session, `app/index.tsx:403–449` can revoke a prior notification installation after two seconds.

**Repair and acceptance.** Define upgrade behavior before broad release. Prefer stable community origins across compatible releases. For a required origin change, provide explicit reauthentication, prior-origin recovery and an unfinished-work warning. Never pass credentials through links. Upgrade a test device with a draft, queued send, registered alerts and synthetic pending receipt. Verify recovery, no double-send, intentional re-enrollment and member/demo isolation.

### I06 · P2 · Every notification route recreates the WebView

*Package 2C · Risk*

**Source and interruption risk · 45 and 46.** `app/index.tsx:212–217,599–601,653–655` changes the WebView key on every tap, including repeating the same destination. A process termination also reloads from the last notification or launch URL at lines 616–619. The 46 attachment queue in `src/hooks/useStagedAttachments.ts:51–56,210–219` lives in memory. An unsent staged photo or active voice take has no continuity guarantee when a tap replaces the document.

**Repair and acceptance.** Prefer an acknowledged in-page route for an already responsive app. Keep declarative navigation for cold starts. Protect unsubmitted work before leaving, and restore the last safe route after process loss. Stage media, open another DM from a notification twice, then return. Keep or explicitly resolve the staged item, avoid duplicate uploads and never reopen an unrelated stale target.

### I07 · P2 · Opting out can trigger another enable prompt

*Package 2C · Source*

**Source · 45 and 46.** Disabling alerts persists opt-out and sets enabled false in `hooks/useNativeNotifications.tsx:784–805,824–843`. The prompt in `app/index.tsx:131–134,588–591,695–752` uses enabled and a temporary dismissal. It ignores explicit opt-out and whether setup has finished. It can reappear on a later launch or immediately after a deliberate disable.

**Repair and acceptance.** Separate loading, undecided, declined, denied and disabled states. Offer setup once in context. Keep manual recovery in Settings. Disable, cold-start twice, sign out and back in, then manually re-enable. No unsolicited card should obscure the composer or recur after explicit opt-out.

### I08 · P2 · Lock-screen privacy copy overpromises

*Package 2C · Source*

**Source · 45 and 46.** `app/index.tsx:700–707` promises private lock-screen text. The binding in `hooks/useRichNotificationPolicy.ts:126–150` can apply full or sender-only previews, and `lib/notifications/richPolicy.ts:24–44` supports multiple modes. The CTA opens settings instead of directly enabling alerts.

**Repair and acceptance.** Label the action “Set up notifications”. Show the saved disclosure level or a neutral explanation while loading, then preview what may appear before requesting permission. Compare the card, in-app example, locked phone and expanded notification for every mode with system previews enabled and disabled.

### I09 · P2 · Native prompt and error layers need accessible, keyboard-safe layouts

*Package 2D · Design*

**Design risk · 45 and 46.** `app/index.tsx:671–698,759–770,818–832,853–865,887–913` puts a fixed prompt over the page, allows simultaneous error and prompt layers, and uses a horizontal button row. The retry panel has no scroll fallback. A separate notice truncates the error to two lines and uses the whole card to dismiss. Denied permissions and large text increase the chance of hiding the next action.

**Repair and acceptance.** Show one priority state at a time. Keep retry above setup, place optional setup inline when typing, allow vertical scrolling and stack buttons at large text sizes. Give dismissal an explicit name and restore focus. Verify VoiceOver traversal, keyboard open and closed, largest Dynamic Type, compact iPhone and landscape where supported. No action may sit behind the keyboard or escape the visible area.

### I10 · P2 · External help links can fail silently

*Package 2D · Source*

**Source · 45 and 46.** `lib/webViewNavigation.ts:15–29,33–47` correctly limits external handoff. `app/index.tsx:580–585,718–725` discards the result of opening an external URL or system Settings. A failed mail handoff offers no explanation or inline recovery.

**Repair and acceptance.** Keep the trusted-frame policy. Catch failed launches and show a selectable support address or a concise path to Settings. Check a configured and unconfigured mail app, a regular HTTPS source link, a blocked embedded link and return to the same screen.

### I11 · P2 · Account deletion confirmation differs before membership acceptance

*Package 1E · Source*

**Source · 46.** `src/streamlined/StreamlinedMembershipGate.tsx:96,137` offers account management before acceptance. `src/components/auth/StoreAccess.tsx:24–36,54–55` requires typing DELETE and pressing the destructive button, then calls deletion directly. The ordinary screen in `src/components/settings/SettingsView.tsx:592–606` additionally asks for confirmation, as described by the policy at `src/streamlined/StreamlinedPolicies.tsx:159–169`.

**Repair and acceptance.** Share one confirmation and recovery flow across both paths while preserving access without accepting terms. Use a stubbed deletion handler. Cancel, Back, incorrect text and repeat taps must never start extra requests. Confirm once, interrupt the response and verify the same receipt resumes.

#### Device and release verification

1. Test an installed 45 control and a 45-to-46 upgrade alongside a fresh 46 install. Include the oldest supported iOS family and a current compact and large iPhone. Verify installation, member/demo switching, sign-in, reset email return and private data isolation.
2. Use two authorized test accounts. Exercise General, DM, reply, Pin, foreground delivery, a lock-screen tap, quick reply, badge clearing, process death, offline restart, low memory and network changes. Record exact destinations, counts, drafts and a cleanup receipt.
3. Check denied and restored camera, photos, microphone, location and notification permissions. Verify typing, paste, dictation, attachment review, Live audio interruption, hardware mute, Reduce Motion and VoiceOver. Collect on-device evidence before marking these accepted.
4. The recorded 46 review at `output/tasks/ios-testflight-46/HANDOFF.md:101–103` used intercepted GIF results. Confirm current provider approval and authorized test coverage before enabling live GIF tests. Reconcile review access, support and privacy links, listing disclosures, safety availability and the recorded SDK warning separately. No provider purchase or release action was taken.

## Accounts, people, settings and operator safety

**Scope.** W is the mobile web/PWA source at `24b59f89`. S is the hosted streamlined source paired with Store 45 at `50aceff9`. B is the full iOS beta 46 source at `777fd8fc`. Shared paths start at the repository root. For S authentication, `S/` below expands to `apps/streamlined/src-overrides/`. S routes operators to the full website. Its member reporting flag is on (`apps/streamlined/vite.config.ts:111`), while W keeps the flag optional and paused by default (`vite.config.ts:29`). Preserve that distinction. Check beta flags against the built artifact.

**Evidence.** Reproductions ran locally in Node 24 with React, jsdom and Testing Library. The in-memory checks loaded each revision's actual AuthProvider, AuthGuard and LoginForm, including B's StoreAccess, with synthetic auth callbacks, delayed promises, a pass-through membership gate and stubbed presentation components. Additional checks mounted the shared blocked-list and presence providers, Active Users and the full case center against synthetic responses. No real passwords, account writes, operator actions, mail or external services were used. These prove client behavior under the stated inputs. The SQL references describe repository contracts, with hosted parity still to verify.

### A01 · P1 · Signup loses verification and resend

*Package 1E · Observed*

**Reproduced · W, S, B.** Submit a valid invitation and return a user without a session after 35 ms. All three landed back on Sign in. There was no verification screen or resend control. A successful Forgot password request also returned to Sign in, losing the persistent success state. Global loading unmounts the form before its async continuation sets local state. A toast can survive but cannot resend the link.

**Repair and proof.** Separate initial session restoration from in-form submission. Keep the current step, nonsecret fields, focus, resend timer and validation errors mounted. Clear passwords on completion. Test slow success, invalid invitation, unconfirmed sign-in, interrupted resend and reset delivery with the actual guard around the form. Offer resend after an unconfirmed sign-in even after relaunch.

**Trace.** W/B `src/hooks/useAuth.tsx:536–568,602–628`, `src/components/auth/AuthGuard.tsx:43` (B line 46), `src/components/auth/LoginForm.tsx:230–255`. S `S/hooks/useAuth.tsx:562–588,624–649`, `S/components/auth/AuthGuard.tsx:35–40`, `S/components/auth/LoginForm.tsx:232–256`. See also `tests/authInviteEmailVerification.todo.test.ts:5–6`.

### A02 · P1 · Leaving recovery traps the next sign-in

*Package 1E · Observed*

**Reproduced · W, S, B.** Open the reset route, tap Back to sign in, then complete ordinary sign-in. The callback delivered a user but the provider kept recovery active and displayed Set new password again. Back clears only the URL and the form view.

**Repair and proof.** Provide a single recovery-cancel transition that clears the provider flag, its ref, URL markers and any temporary recovery session safely. Exercise cancel → valid sign-in, cancel → different account, refresh, and successful reset → fresh sign-in. A normal sign-in must never present a reset for the incoming account.

**Trace.** W `src/components/auth/LoginForm.tsx:572–580`, B lines 575–583, W/B `src/hooks/useAuth.tsx:79–101,227–232,630–637`. S `S/components/auth/LoginForm.tsx:578–587`, `S/hooks/useAuth.tsx:230–235,652–658`.

### A03 · P2 · Expired confirmation can announce success

*Package 1E · Observed*

**Reproduced · W, S, B.** A synthetic callback carrying both `?auth=verified` and `#error=access_denied&error_code=otp_expired` displayed “Email verified. Sign in to continue.” The redirect label alone drives success. The actual mail provider's expired-link URL remains untested.

**Repair and proof.** Give explicit callback errors precedence and wait for confirmation evidence before claiming success. Offer a fresh link on expiration. Cover valid, expired, reused, malformed and already-consumed callbacks without logging codes.

**Trace.** W `src/components/auth/LoginForm.tsx:82–99`, B lines 85–102, S `S/components/auth/LoginForm.tsx:84–101`. The redirect is constructed in `src/lib/auth.ts:155,185`.

### A04 · P1 · A delayed profile save can restore the previous account on screen

*Package 1A · Observed*

**Reproduced · W, S, B.** Start a profile update under A, receive a direct account change to B, then resolve A's save after 75 ms. The provider changed from B back to A. Profile refresh has ownership checks, but profile edits and image completions call `applyUser` unconditionally. The test shows an incorrect client identity. Although the visible editor remounts on account change, the AuthProvider above it can accept a stale completion. The blocked-list provider likewise sits outside the membership key. It did not test backend authorization.

**Repair and proof.** Capture owner and auth generation before each operation. Check both before writing a profile after an upload and before applying results, errors or success UI. Reset editor data on owner change. Test A → B, A → signed out, and out-of-order saves for name, visibility, avatar and banner. Confirm no wrong-owner UI or orphaned upload.

**Trace.** W/B `src/hooks/useAuth.tsx:678–713,721–740`, `src/lib/auth.ts:341–359,362–391`. S `S/hooks/useAuth.tsx:686–746`, `S/lib/auth.ts:430–493`. Entry points include `src/components/profile/ProfileView.tsx:362–394` and S lines 374–406.

### A05 · P1 · A private block list can survive an account switch

*Package 1A · Observed*

**Reproduced · W, S, B.** Load a synthetic blocked member X for A. Change the signed-in user directly to B without an intervening signed-out render, then reject B's refresh. The provider returned B as current, loading false and X still in the list. On a cold failure the same UI can instead say “You have not blocked anyone.” This concerns stale client data. Server block enforcement was not exercised.

**Repair and proof.** Scope entries, pending actions and errors to the current owner at render time. Clear them immediately on owner transition, ignore obsolete responses and show a retryable unavailable state. Exercise direct switch, sign-out, interrupted block/unblock and delayed old results. Confirm B cannot see or act on A's rows and an outage never reads as an empty list.

**Trace.** `src/hooks/useBlockedUsers.tsx:58–109,121–150`, `src/components/settings/BlockedUsersSettings.tsx:8–23` (S lines 15–35), `src/main.tsx:29–52`, S `src/streamlined/main.tsx:23–36`.

### A06 · P1 · Failed sign-out deletes the local outbox

*Package 1A · Observed*

**Reproduced · W, S, B.** With a synthetic outbox key present, reject sign-out as offline. The same user remained signed in and the stored key was gone. Cleanup runs in `finally` across all outbox scopes. W/B also run that cleanup on failed deletion. Successful logout should still clear private local data.

**Repair and proof.** Separate confirmed account exit from rejected or indeterminate operations. Keep the current user's retry queue while still authenticated, isolate it from any new owner and clear the appropriate data on confirmed exit. Verify a failed General message and a failed DM survive rejected sign-out, then retry each exactly once. Verify successful exit, community switch and deletion expose no old content.

**Trace.** W/B `src/hooks/useAuth.tsx:570–599,647–675`, `src/lib/localMessageOutbox.ts:80–91`. S `S/hooks/useAuth.tsx:592–620`, `S/lib/localMessageOutbox.ts:89–99`.

### A07 · P1 · Full web cannot resume a partially completed deletion from a receipt

*Package 1E · Risk*

**Source risk · W.** The web request sends the legacy confirmation alone. The handler supports that shape and server reconciliation, but W's guard has no pending-deletion route. Losing a response after access is restricted can leave the member without a working self-service retry. S and B have a receipt-based route. No live deletion was attempted.

**Repair and proof.** After verifying server protocol support, adopt the existing expected-owner receipt and public recovery surface in W. Keep legacy job support. Use disposable isolated accounts to simulate timeout before acceptance, lost response after acceptance, missing Auth, account switch and successful final cleanup. A different account must never authorize the saved operation.

**Trace.** W `src/lib/auth.ts:254–274`, `src/components/auth/AuthGuard.tsx:39–46`, `supabase/functions/delete-account/index.ts:86–114`. Compare S `S/lib/auth.ts:316–375` and B `src/lib/auth.ts:255–259`, `src/components/auth/StoreAccess.tsx:41–57`.

### A08 · P2 · Active Users announces a failed refresh as current

*Package 3A · Observed*

**Reproduced · W, S, B shared implementation.** Reject both the initial presence request and a manual refresh while the browser reports online. The view rendered zero people, “It is quiet right now” and “Active users are current.” The provider swallows the rejection.

**Repair and proof.** Return freshness and failure state, retain a timestamped last good list for the same owner and distinguish pending, empty and unavailable. Verify screen-reader announcements on initial failure, stale refresh, offline and recovery.

**Trace.** `src/hooks/usePresence.tsx:165–186`, `src/components/chat/ActiveUsersView.tsx:46–58,121–142`.

### A09 · P2 · A slower profile tap can replace the selected person

*Package 3A · Observed*

**Reproduced · W, S, B shared view with a stubbed profile dialog.** Open and close A to cache it. Tap uncached B and then A while B is loading. The cache hit returns before incrementing the request counter, so B can replace A's open dialog. Cached entries also have no invalidation in the view.

**Repair and proof.** Advance the selection token on every tap and dismissal, revalidate cached visibility and evict on block, owner or profile change. Delay B and check that A remains selected through completion. Verify Message and Block always target the displayed person.

**Trace.** `src/components/chat/ActiveUsersView.tsx:42–43,60–84,162–164,203–206`.

### A10 · P2 · Opening a circle can mark unrelated requests read

*Package 2C · Source*

**Source · W, S, B.** Opening the Connections sheet triggers a blanket read of unread requests and acceptances, including when landing directly in Inner Circles or before a failed list load. The request remains actionable, but its notification can disappear unseen.

**Repair and proof.** Mark only events actually presented to the person or explicitly acknowledged. Keep canonical incoming counts independent. Seed one incoming request and one acceptance, deep-link to a circle, fail the people fetch, then open incoming requests. Verify only the intended event clears.

**Trace.** `src/features/connections/ConnectionsHubSheet.tsx:82–85,122–138,192–199`, `src/features/connections/useConnectionNotifications.tsx:32–42,66–69`.

### A11 · P2 · Saving an old Inner Circle picker can undo another device's edit

*Package 3A · Risk*

**Source risk · W, S, B.** The picker snapshots selected IDs and submits the entire set without the circle's expected revision. The transaction checks accepted connections and locks rows, but a later, stale selection can remove a valid new member added elsewhere.

**Repair and proof.** Version the bulk update and handle conflicts by showing which members changed before resubmission. Retain server ownership, block and capacity checks. Open two editors, save different additions, and confirm neither disappears silently. Repeat after a disconnect, a block and at 50 members.

**Trace.** `src/features/connections/ConnectionsHubSheet.tsx:371–382,392–424`, `src/features/inner-circles/innerCirclesApi.ts:156–169`, `supabase/migrations/20260713235745_inner_circles_foundation.sql:631–644,713–757`.

### A12 · P1 · A failed safety case can strand an operator before Claim

*Package 1D · Observed*

**Reproduced client failure and source contract · W, B operator center.** An initial detail rejection left one spinner, zero buttons and no error message. A sub-admin must claim an eligible case before accessing evidence under the checked-in SQL. The UI offers Claim only after detail loads. Store 45 sends operators to W.

**Repair and proof.** Offer a version-checked claim on eligible queue rows. Show explicit loading, retry, refusal and Back states. Keep evidence inaccessible until authorization succeeds. Exercise first claim, concurrent claims, offline detail, a protected operator case, and revoked access with distinct roles. Recheck the separate Live center where enabled.

**Trace.** `src/features/moderation/ModerationCaseCenter.tsx:89–100,152–162,192–200,242,289`, `supabase/migrations/20260712003000_member_reporting_case_center.sql:1242–1257,1353–1382`. S `src/streamlined/components/StreamlinedSafetySettings.tsx:59–64`.

### A13 · P1 · Operators miss the reporter's explanation and additional evidence

*Package 1D · Observed*

**Reproduced · W, B operator center.** A case containing two snapshots and a report with specific details rendered only the first snapshot text. The detail interface provides multiple reports, attachments and evidence. The screen omits the written report and silently skips attachments without a signed URL.

**Repair and proof.** Group each authorized report with its reason, timestamp, text and corresponding protected evidence. Show unavailable or expired attachment status with safe retry. Keep private notes separate from reporter-visible updates and preserve the limited scope of DM evidence. Verify a two-report case with multiple captures, failed media and a long explanation on a narrow phone.

**Trace.** `src/lib/moderationCases.ts:155–174,515–556`, `src/features/moderation/ModerationCaseCenter.tsx:243–246,281–286,316`.

### A14 · P1 · Channel restrictions start from hard-coded choices

*Package 1D · Observed*

**Reproduced UI and source contract · W, B operator center.** Supply a case with an active all-interaction restriction. The controls checked General only and defaulted to 24 hours. Saving submits the desired full set. An operator could unintentionally narrow or replace an existing restriction. The test did not submit an action.

**Repair and proof.** Load the active scopes and expiry, present a named before/after summary, and require explicit review of removals and duration changes. Block stale submissions. Preserve legacy-scope refusal and DM independence. Test permanent, mixed, expired and unchanged sets plus concurrent profile moderation.

**Trace.** `src/features/moderation/ModerationCaseCenter.tsx:229–240,249–264,307–313`, `src/lib/moderationCases.ts:556`, `supabase/migrations/20260712003000_member_reporting_case_center.sql:1708–1736`.

### A15 · P2 · Realtime refresh erases unsaved case notes

*Package 3B · Observed*

**Reproduced · W, B operator center.** Enter a private draft and emit a case-table event. The 120 ms refresh reloaded the selected detail and erased the draft, even with the same version. The same effect clears the reporter summary and resets the review choices.

**Repair and proof.** Filter events by selected case when refreshing detail. Preserve dirty drafts for that case in memory, flag version conflicts and clear only on successful save, explicit discard or owner transition. Test an unrelated case update, same-case conflict and failed save while typing with the keyboard open.

**Trace.** `src/features/moderation/ModerationCaseCenter.tsx:109–123,224–242,296–302`.

### A16 · P2 · The safety queue stops at 30 results

*Package 3B · Source*

**Source · W, B operator center.** Only one default page is requested. Search and filtering can narrow results but cannot reveal a complete queue in order. The SQL sorts by severity first while the existing cursor compares timestamp and ID only. Simply enabling the current cursor can skip rows.

**Repair and proof.** Align pagination with the entire sort order and add Load more with a visible end state. Discard responses for superseded filters. Test 65 mixed-severity cases with identical timestamps, concurrent updates and rapidly changing search. Every matching ID must appear once in a stable snapshot.

**Trace.** `src/features/moderation/ModerationCaseCenter.tsx:70–87,192–207`, `src/lib/moderationCases.ts:383–413`, `supabase/migrations/20260716013443_shado_live_safety_notifications.sql:1162–1170`.

### A17 · P2 · Report screenshots cannot be reviewed or removed individually

*Package 3B · Source*

**Source and design · S member reporting.** “Add screenshots” replaces the entire selection. Only the count is displayed. If a new selection fails validation, the prior files remain attached. A member may send the wrong private image or lose a previous selection.

**Repair and proof.** Preview each file locally with Remove, show whether the picker appends or replaces, and explicitly identify the retained selection after an invalid file. Lock the submitted selection until completion. Verify select → add → reject invalid → remove → submit with synthetic images, confirm the exact receipt and clean up test storage. Keep W intake paused.

**Trace.** `S/features/moderation/MemberReportSheet.tsx:45–71,141–154,169`, S `apps/streamlined/vite.config.ts:111`.

### A18 · P2 · A revoked invitation can still be offered for copying

*Package 3B · Observed*

**Reproduced · W operator hook.** Generate a synthetic invite, revoke it successfully and reject the follow-up list load. The hook retained one stale row and the copyable code, with a null error. Revocation never clears the matching creation result. The refresh records an error which its caller immediately clears.

**Repair and proof.** Retire the code after confirmed revocation, redemption or expiry. Mark the row locally and preserve refresh warnings independently of action success. Check creation, copy, revoke, refresh failure, retry and operator change. Do not persist plaintext codes.

**Trace.** `src/hooks/useAdminInvites.ts:36–45,53–74`, `src/components/settings/AdminInvitesPanel.tsx:165–186,262–290`.

### A19 · P2 · Role changes need a deliberate confirmation

*Package 3B · Design*

**Design · W full administrator.** From either a public profile or the admin list, one tap calls the role mutation. A mistaken tap while scrolling can grant operator tools or remove a colleague's access.

**Repair and proof.** Add a short confirmation showing the exact handle, current role, proposed role and access affected. Verify cancellation, stale role, failure, focus return and double taps. Keep changes restricted to the full admin and preserve the single-admin rule.

**Trace.** `src/components/settings/SettingsView.tsx:735–743,1414–1415`, `src/components/profile/PublicProfileDialog.tsx:280–295,596`.

### A20 · P3 · Make Comfort reset reversible on the full interface

*Package 3E · Design*

**Design · W, B.** Full Settings applies the default preferences immediately. S already provides an Undo action. Users who rely on large controls or low motion can lose several settings in one tap.

**Repair and proof.** Keep Reset reachable at 130% text and offer an accessible Undo using the same device-local provider. Restore the full prior custom combination, announce the result and prevent an older Undo from overwriting a newer change. Test rotation, screen reader, theme changes, reduced motion and same-device tab synchronization.

**Trace.** `src/components/settings/SettingsView.tsx:1682–1689`, `src/hooks/useComfortPreferences.tsx:79–101,157–159`. S `src/streamlined/components/StreamlinedComfortSettings.tsx:32–52`.

### A21 · P2 · A late setup response can overwrite newer activation progress

*Package 3E · Risk*

**Source risk · W, B full journey.** Enrollment reads use a request token, but a completed step applies its result without checking the current owner or revision and does not invalidate an older read. The first-action step also refreshes on focus and resume. A late result can bring back an older presentation or progress state.

**Repair and proof.** Use one account and revision check for reads and writes. Prevent stale updates after minimize, account change or first-action completion. Test an invited account across two devices with responses deliberately reversed, delayed avatar upload and notification denial. Confirm non-invited members stay outside this journey. Keep S membership acknowledgment independent.

**Trace.** `src/features/activation/FirstRunActivationCoordinator.tsx:87–131,174–205,222–240`, `src/features/activation/activationApi.ts:72–88`.

#### Coverage and open checks

- **Entry and account.** Reviewed invitation validation, unconfirmed signup, resend, reset, session restoration, switch, profile mutations, first-run setup, membership acknowledgment and deletion recovery. Still require real mail redirects, credential autofill, background and cold launch, an unavailable membership service, and disposable-account deletion proof on both editions.
- **People.** Reviewed presence, profile dialogs, blocking, Connections, requests, circle membership and scope changes. Verify reciprocal visibility, history preservation, notification suppression, blocked-user search and role badges across two signed-in devices.
- **Settings and safety.** Reviewed directory routing, Comfort reset, account controls, invite management, operator access, standard case workflow and S member evidence intake. Separately exercise live-room cases, feedback, operational health, approval records and publishing tools under appropriate test roles. No production tenant, role mutation, enforcement, provider configuration, delivery or physical screen-reader acceptance is inferred.

## Feedback, approvals and operator tools

This second pass covered full web at `24b59f89`. File names for panels are relative to `src/components/settings/`. Reproductions used synthetic services and records in memory. Validate deployed database behavior independently. Never use a real member’s content to test deletion.

### A22 · P1 · Feedback deletion can erase linked build history

*Package 1D · Risk*

**Source risk · web operators.** `AdminFeedbackReview.tsx:271–280,881,929–953` hides built submissions only in the full-admin view. A sub-admin can still see Delete. The prompt describes the submission and images. The operator deletion policy and cascading relationships in `supabase/migrations/20260502063839_feedback_admin_delete_access.sql:9–15` and `20260507010000_feedback_build_runs.sql:12,70` can also remove associated runs and logs.

**Repair and acceptance.** Protect linked records at the server. Offer archive, preserve necessary history and avoid revealing restricted details to a lower role. Seed active, complete and unlinked cases in isolation. Test both roles and simultaneous run creation. Require preserved history and matching UI permissions.

### A23 · P1 · A feedback removal can report false success

*Package 1D · Observed*

**Reproduced locally · web operators.** With a zero-row delete result and a Storage error result the real helper still attempted file removal and resolved. The hook removes the card. See `src/lib/feedback.ts:304–329` and `src/hooks/useAdminFeedback.ts:94–96`.

**Repair and acceptance.** Check the affected record before acting on attachments. Record cleanup server-side and show a recoverable partial result. Simulate zero rows, denied removal and interrupted retry. Confirm the correct card remains until resolved and each file is accounted for.

### A24 · P2 · A missing feedback receipt can break screenshots and duplicate submissions

*Package 3B · Observed*

**Reproduced locally · web.** Simulating a committed insert followed by a lost response caused attempted removal of a referenced image. Retry generated a new ID in `src/lib/feedback.ts:493–553`.

**Repair and acceptance.** Persist the submission ID until confirmed. Check for a matching owner-visible row before retrying and remove only proven orphan files. Test accepted-but-lost, rejected and interrupted uploads. Require one report and intact attachments.

### A25 · P2 · The oldest queued decisions can disappear

*Package 3B · Source*

**Source · web operators.** `src/lib/automationApprovals.ts:94–103` and `src/lib/feedback.ts:263–269,332–338` limit results to the latest 100 before local filtering. `AdminAutomationApprovals.tsx:259–269,332–336` can show no open items and `AdminFeedbackReview.tsx:645–652,893–898,941–961` can hide Retry.

**Repair and acceptance.** Filter at the server, page by stable cursor and load the selected record by ID. Test with 101+ entries and only the oldest still open. Verify exact counts, retry and role changes while paging.

### A26 · P2 · Operations Health can stay Ready after the evidence expires

*Package 3B · Observed*

**Reproduced locally · web operators.** One hour after a valid result, focus and visibility changes left Ready on screen while the freshness check returned false. A timestamp 24 hours ahead also qualified. See `OperationsHealthCenter.tsx:97–113,138–158` and `src/lib/operationsHealth.ts:68–76`.

**Repair and acceptance.** Expire the visible status at the existing 35-minute cutoff, refresh on resume and reject implausible future times. Test just before and after the cutoff, clock skew and a failed refresh. Show the time of the last observation.

### A27 · P2 · An approval can show a stale event trail

*Package 3B · Observed*

**Reproduced locally · web operators.** A successful decision followed by failed history and fallback reads yielded an approved status, only a creation event and no error. The handlers can also rethrow failures to unobserved promises. See `src/hooks/useAutomationApprovals.ts:40–49,61–83,90–115` and `AdminAutomationApprovals.tsx:271–285`.

**Repair and acceptance.** Separate decision confirmation from history freshness. Handle the failed read and retry only the read. Repeat with approved, rejected and archived synthetic packets and both reads offline. Require an explicit stale indication and a single recorded decision.

### A28 · P2 · Updating the quiet-hours time zone erases custom hours

*Package 2C · Source*

**Source · web Settings.** The off/on instructions in `SettingsView.tsx:1142–1166` lead to `SettingsView.tsx:673–684`, where disabling clears both times and enabling sets 22:00–07:00.

**Repair and acceptance.** Provide an explicit time-zone action and preserve the last custom window across disable and enable. Test a 21:15–05:30 schedule through travel, daylight-saving changes and a failed save. Confirm delivery uses the selected zone before promising a change.

### A29 · P3 · A selected approval stays below the whole mobile queue

*Package 3B · Design*

**Source and design · web operators.** `AdminAutomationApprovals.tsx:330–373` uses one column until the wide breakpoint. Selecting a row updates the ID without moving focus or scroll to the detail.

**Repair and acceptance.** Open a focused detail screen or scroll and focus its heading. Restore the selected row and filter on Back. Test item two of fifty at 320 px with 130% text and keyboard navigation.

## Update prompts, installation and rewards

These checks target full web `24b59f89`. Recheck shared screens in the hosted beta when enabled. Phone install prompts should remain absent from native WebViews and already installed contexts.

### R01 · P1 · A reduced-motion celebration can leave the screen covered

*Package 2D · Observed*

**Reproduced timer failure · visual consequence from source.** After a synthetic Golden Egg claim, the mounted component had no remaining dismissal timer. The listener effect clears the new 5.6-second timer on the render that displays the celebration. Without the standard fade, the fixed cover can stay opaque while taps pass through. See `src/components/easter-egg/GoldenEggDiscovery.tsx:36–50,71–83` and `src/index.css:1730–1746,1975–1988,2139–2164`.

**Repair and acceptance.** Tie dismissal to the celebration ID and separate listener cleanup. Prefer a compact static award with reduced motion. Verify ordinary, OS-reduced and Comfort-reduced modes. By 5.6 seconds the overlay must unmount. No visually hidden action may accept a tap through it.

### R02 · P1 · A refresh can cancel a critical update countdown

*Package 2D · Observed*

**Reproduced in an isolated effect · web.** With real cooldown logic and controlled timers, replacing the release with equivalent data at five seconds changed a 15-second timer to no timer. The countdown depends on a release object that is recreated on refresh. The old effect cancels the timeout. The two-minute guard already recorded at scheduling can then reject its replacement. Manual restart remains. See `src/components/releases/AppReleaseGate.tsx:44–52,127,160–164,231–256`, `src/lib/supabase.ts:2367–2371` and `src/lib/appReleases.ts:119–135`.

**Repair and acceptance.** Keep a deadline by release ID and record cooldown on a real attempt. Preserve safe draft recovery. Refresh the same release after five seconds. Expect one restart at the original 15-second deadline. Test an actual superseding release, offline recovery and avoiding a restart loop.

### R03 · P2 · A restart receipt precedes the new build

*Package 2D · Observed*

**Reproduced decision helper · web.** A restart receipt with a mismatched build returned no prompt and no dismissal block. `src/components/releases/AppReleaseGate.tsx:220–229` waits for a receipt before attempting reload. `src/lib/appReleases.ts:54–72,187–216` can treat that receipt as enough even when old assets remain.

**Repair and acceptance.** Bound the write and separate attempted restart from confirmed boot on the intended build. Test a lost receipt, a stale cached build and a second device. Never mark an older version updated or repeatedly reload it.

### R04 · P2 · Release dialogs need consistent focus management

*Package 2D · Source*

**Source and design · web.** `src/components/releases/AppReleaseDialog.tsx:220–235,257–263,313–355` declares a modal without the shared focus handling already used by `src/components/onboarding/PhoneInstallGuide.tsx:76`.

**Repair and acceptance.** Reuse the shared focus pattern. Place initial focus, contain Tab, allow Escape on optional updates and restore focus. Verify mandatory updates keep their required action reachable with VoiceOver and a hardware keyboard.

### R05 · P2 · The Android installation video ignores playback preferences

*Package 3E · Source*

**Source · Android web.** `src/components/onboarding/PhoneInstallGuide.tsx:84–94,223–237` attempts muted looping playback, preloads automatically and offers no player control. It can animate even when the member selected no autoplay.

**Repair and acceptance.** Respect the shared Comfort settings and data-saving mode. Offer static instructions and an explicit play/pause control. Verify no automatic playback with autoplay off, useful instructions on media failure and no continuing audio or video when closed.

### R06 · P2 · A rejected install prompt can leave no usable next step

*Package 3E · Source*

**Source · web.** `src/hooks/usePwaInstallPrompt.ts:55–69` consumes the available prompt and can propagate a rejection. `src/components/settings/SettingsView.tsx:714–732` and `src/components/onboarding/PhoneInstallOnboarding.tsx:73–89` lack the fallback in `src/features/activation/FirstRunActivationCoordinator.tsx:352–359`.

**Repair and acceptance.** Centralize one pending request and a manual install guide on rejection. Test double taps, dismissal, unavailable browser support, already installed, previously seen, iPhone Safari and native WebView. No unhandled error or repeated prompt.

## Messaging, delivery and phone interaction

**Source map.** Web includes mobile browser and PWA source at `24b59f89`. The full iOS 46 candidate at `777fd8fc` matches the reviewed web composer, messaging hooks and thread UI. Build 45 uses the separate hosted source at `50aceff9`. Paths prefixed with `45/` mean `apps/streamlined/src-overrides/` at that revision. Its group chat presents inline replies (`45/components/chat/ChatView.tsx:173–189`). Do not apply the full app’s thread-sheet findings to that experience.

**Evidence.** Local reproductions ran the real TypeScript React components or hooks transpiled in memory on Node 24 with React Testing Library and jsdom. The harness used synthetic members, local storage, stubbed network calls, microphone tracks and realtime events where needed. No member content, external AI, live microphone or backend writes were used. The probes establish client behavior under the stated inputs. Physical iOS recording, production data, notification delivery and actual event ordering still need device testing. Source findings below trace code paths. Risks identify race conditions or effects requiring confirmation. Design items are proposed behavior.

### M01 · P1 · A second Voice tap can leave the first microphone active

*Package 1B · Observed*

**Reproduced on web and 45 source. Also applies to 46.** Open Add attachment → Voice, wait until recording starts, reopen the menu and select Voice again. Two streams opened. Stop and unmount stopped only the second track. The first recorder still owned a live track in the test. The shared audio buffers and timers also permit the two sessions to interfere. See `src/components/chat/MessageInput.tsx:866–888,940–957,971–983,1164,1207–1217` and `45/components/chat/MessageInput.tsx:902–924,976–1019,1208,1254`.

**Repair and acceptance.** Allow only one requesting, recording or finalizing session per composer. Guard the entry function as well as the menu, bind timers and buffers to one recorder, and release every track in all exit paths. Test repeat taps, denial, interruption, lock, room switch, background and unmount. Verify one stream, at most one upload, no lingering recording indicator and no audio in another conversation on a real iPhone.

### M02 · P1 · An ordinary mention can invoke AI, and DM questions request a General reply

*Package 1B · Observed*

**Reproduced on web source, also applies to 46.** In a DM, sending `@aiden hi` called the AI adapter with `den hi` and `postToChat: true`. The same input in the 45 composer produced no such call. The full composer uses a prefix match, posts an AI request after sending and swallows failures. A real DM-only `@ai` command ordinarily fails the server’s recent General command check. A matching thread command can produce a root answer because the insert lacks a parent. This probe did not establish external disclosure or a public post. See `src/components/chat/MessageInput.tsx:543–568`, `src/components/dms/DirectMessagesView.tsx:1866–1879`, `supabase/functions/openai-chat/index.ts:61–66,124–149,235–244`, `supabase/functions/_shared/ai.ts:291–303` and `45/components/chat/MessageInput.tsx:551–601`.

**Repair and acceptance.** Parse a complete command, bind it to the intended conversation and message, and require an explicit destination. Keep unsupported contexts disabled with a short explanation. Surface failures without resending the member’s text. Test a normal mention, `@ai:`, a DM, a nested reply, a failed request and switching conversations before the answer arrives.

### M03 · P1 · Summarizing can share recent conversation text without a review step

*Package 1B · Source*

**Source, web and 46.** The slash menu advertises “Summarize recent messages.” The handler passes up to 20 message bodies to the AI endpoint, then sends the result as the member’s message. DMs supply their own conversation history. The compatibility path accepts absent sharing consent. Build 45 already asks the member to review the request. See `src/lib/utils.ts:127–145`, `src/lib/ai.ts:23–41`, `src/components/chat/MessageInput.tsx:538–557`, `src/components/dms/DirectMessagesView.tsx:1874`, `supabase/functions/_shared/ai-sharing.ts:32–35` and `45/components/chat/MessageInput.tsx:553–570`.

**Repair and acceptance.** Bring the provider, text preview and sharing decision into the full composer. Return a private editable draft before posting any summary, explain the audience and exclude failed or unsent content. Recheck the scope after each await. Cancel, account switch and a changed provider must lead to zero unintended requests or posts. Check DM and thread behavior separately.

### M04 · P1 · Failed inline replies can disappear without a retry control

*Package 2B · Source*

**Source, web and 46.** Reply in the Lounge without opening a thread. Once queued, the draft clears. Fail the send before the first reply reaches the server. A reply failure is dispatched only as a thread event while that sheet is closed. On reload the main feed excludes replies. The failure can remain in local storage with no visible failed item in the Lounge. See `src/components/chat/ChatView.tsx:107–110,170–179,228–237`, `src/components/chat/MessageInput.tsx:516–534`, `src/hooks/useMessages.tsx:797–802,1514–1526,1600–1624` and `src/features/general-chat-threads/useGeneralChatThread.ts:188–195,217–238`.

**Repair and acceptance.** Associate each pending reply with its thread root and direct parent. Show a pending or failed row beneath the initiating root, or a room-level outbox if that root is outside the window. Keep retry and discard reachable after reload. Disconnect while sending the first reply, reopen the app, then retry with the same client ID. Expect exactly one canonical reply and no persistent error.

### M05 · P1 · A stale outbox entry overwrites a confirmed thread reply

*Package 2B · Observed*

**Reproduced, web and 46.** Seed local storage with a pending reply, then load a thread whose server page contains that same client ID. The merged list contained only the local ID marked failed. A crash between server acceptance and local cleanup can yield this state. The hook treats all matching entries as failed and merges them after confirmed rows. See `src/features/general-chat-threads/useGeneralChatThread.ts:29–51,123–136`, `src/features/general-chat-threads/generalChatThreadsApi.ts:95–108` and `src/hooks/useMessages.tsx:1504–1508,1567–1575`.

**Repair and acceptance.** Reconcile by sender and client ID with committed data taking precedence. Remove a local record only after verifying the matching server row. Distinguish in-flight, unknown and failed. Exercise delayed acknowledgement, lost response, app termination and reload. A confirmed reply must appear once with its server ID and no Retry button.

### M06 · P1 · An unavailable thread root hides surviving replies

*Package 2B · Observed*

**Reproduced, web and 46.** The thread hook returned one visible reply and the error “This thread is no longer available.” That combination selects the full unavailable panel before the missing-root placeholder can render. The SQL read window deliberately returns an unavailable root separately from permitted replies. See `supabase/migrations/20260930114927_chat_windows_and_cursor_integrity.sql:499–507`, `src/features/general-chat-threads/generalChatThreadsApi.ts:50–53`, `src/features/general-chat-threads/useGeneralChatThread.ts:121–143` and `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:300–342`.

**Repair and acceptance.** Represent unavailable root, denied thread and transport failure separately. Render only authorized replies with a neutral root placeholder. Keep invalid parent actions unavailable. Delete a root in a fixture, then open an exact surviving reply from a link, search and a saved item. Confirm its position, read cursor and visibility. A blocked member’s content must remain absent.

### M07 · P1 · DM Retry cannot recover a failed cursor read

*Package 2B · Source*

**Source, web, 45 and 46.** With a cursor fetch failure, DM restoration requires the error to clear before the stack is revealed. Retry reloads only the message window. Jump to latest also leaves the failed cursor untouched. The cursor hook has bounded automatic retries for uncached reads, so the defect is clearest after exhausting them or when the cached cursor refresh fails. The thread sheet can also keep its rows hidden after a cursor error or after a failed initial request with a cached root. See `src/components/dms/DirectMessagesView.tsx:919–924,1232–1251,1268–1281,1731–1740`, `45/components/dms/DirectMessagesView.tsx:917,1227–1229,1784–1793`, `src/hooks/useReadCursor.ts:109–131,288–299`, `src/hooks/useRoomReadRetry.ts:24–35` and `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:138–154,300–314`.

**Repair and acceptance.** Retry the failed operation, including the cursor refresh, with conversation and account guards. If position recovery stays unavailable, offer a clearly labeled latest view without advancing unread state until a valid row is presented. Fail cursor reads independently of history, exhaust automatic retries, restore transport and tap Retry once. The selected conversation must render without reopening it.

### M08 · P1 · A timed-out DM can still complete after the member sees Failed

*Package 2B · Risk*

**Risk, web, 45 and 46.** A 12-second race wraps session checks, media preparation and insert. It does not cancel the work. At timeout the client saves a failed item and clears the pending guard. The original operation may still issue an insert or complete. A sender could discard or manually retype a message that is still going through. Stable client IDs protect same-ID retries but cannot deduplicate new text typed as a separate intent. See `src/hooks/useDirectMessages.tsx:108,1436–1476,1498–1546`, `src/lib/supabase.ts:238–249`, `45/hooks/useDirectMessages.tsx:111,1444–1528` and `45/lib/supabase.ts:250–261`.

**Repair and acceptance.** Abort work that has not reached the insert when possible. Keep ambiguous outcomes in a checking state and reconcile with the server using the original ID. Disable destructive wording until resolved. Inject slow authentication, slow media preparation and lost responses separately. Verify one delivered row, accurate status on both phones and consistent behavior after restart.

### M09 · P1 · Rolling the phone into landscape can discard an attachment or recording

*Package 2A · Observed*

**Reproduced file loss, web and 46. Recording risk from source.** In web WebKit, web Chromium and beta WebKit, two staged local app-icon images dropped to zero when the viewport widened to 844 × 390. They stayed missing on return to portrait, while the text draft survived. In Store 45 both staged images and text survived. No upload was attempted. See the rotate logs and before/after screenshots. The Lounge switches between distinct desktop and phone composer instances at 768 CSS pixels. Unmount clears staged files, aborts active upload controllers and discards a running recording. Mobile also unmounts the Lounge composer while opening a thread. Build 45 has a useful precedent for preserving one composer across width changes. See `src/hooks/useIsDesktop.ts:4–21`, `src/components/chat/ChatView.tsx:182–225`, `src/components/chat/MessageInput.tsx:960–983`, `src/hooks/useStagedAttachments.ts:210–220` and `45/components/chat/ChatView.tsx:183–189`.

**Repair and acceptance.** Keep one scope-bound composer across width changes. Preserve staged work when inspecting a thread, while explicitly pausing or asking before leaving active capture. Rotate 390 × 844 to 844 × 390 and back with a caption, reply, two photos and an in-progress upload. Check progress and previews remain stable, then verify a single send and complete media cleanup.

### M10 · P1 · Enter during text composition sends unfinished text

*Package 1B · Observed*

**Reproduced on web and 45 source, also applies to 46.** A synthetic Enter with `isComposing=true` and key code 229 called the send handler once with uncommitted text. Both handlers submit every unshifted Enter. See `src/components/chat/MessageInput.tsx:696–702,1282–1295` and `45/components/chat/MessageInput.tsx:731–737,1330`.

**Repair and acceptance.** Ignore Enter during IME composition and handle the WebKit composition-ending event sequence. Preserve multiline input and provide an explicit phone Send action. Test Japanese and Chinese candidate confirmation, predictive input, hardware Enter, Shift+Enter and touch Send on real keyboards. The candidate-confirmation step must send nothing.

### M11 · P2 · A single new thread reply can count twice

*Package 2B · Observed*

**Reproduced, web and 46.** While reading history, one projection INSERT and a hydrated message event for that same ID gave a pending count of **2**. Each path increments its own counter. Actual event overlap depends on subscriptions and timing. See `src/hooks/useMessages.tsx:820–827,1329–1336`, `src/features/general-chat-threads/useGeneralChatThread.ts:154–163,198–204,253–268` and `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:446–453`.

**Repair and acceptance.** Keep a set of pending canonical IDs per account and thread, remove deleted IDs and reconcile after reconnect. Deliver duplicate events in both orders. Expect one badge for one reply, no jump while reading, and clearing only after the latest page is visible.

### M12 · P2 · Paging in an older parent misses its failed reply

*Package 2B · Observed*

**Reproduced, web and 46.** Seed a failed nested reply whose parent is older than the opening page. After Load older replies brings in that parent, only the two server messages appear. The outbox checks parent IDs exclusively from the initial or refreshed server window. Paging never reconciles newly seen parents. See `src/features/general-chat-threads/useGeneralChatThread.ts:123–136,299–349` and `src/features/general-chat-threads/generalChatThreadsApi.ts:8`.

**Repair and acceptance.** Store the canonical thread ID with the pending intent, retain the direct parent and reconcile local entries across all page changes. Test an older parent more than 40 replies back, a nested reply and a deleted parent. Provide safe recovery without turning a reply into a new root.

### M13 · P2 · History errors are silent and can leave paging stuck

*Package 2B · Source*

**Source and race risk, web, 45 and 46.** DM older-page errors propagate through a discarded promise with only a finally handler. Newer-page errors are swallowed. Older paging clears its loading flag only if the request ID still matches. A concurrent Jump to latest can supersede it without resetting that flag. The thread hook also conditions its finalizer on the old thread ID without clearing the flag in the scope reset. See `src/hooks/useDirectMessages.tsx:1057–1064,1160–1199,1365–1380`, `src/components/dms/DirectMessagesView.tsx:1330–1339,1372–1376`, `45/hooks/useDirectMessages.tsx:1167–1205`, `45/components/dms/DirectMessagesView.tsx:1331–1333` and `src/features/general-chat-threads/useGeneralChatThread.ts:165–182,299–349`.

**Repair and acceptance.** Tie loading and errors to a specific account, conversation, direction and operation. Cancel or retire old operations on navigation. Expose an inline retry at the failing edge. Delay page A, jump to latest or switch threads, then fail A. Confirm the current page can still load both directions and the first visible row retains its offset.

### M14 · P2 · Stop sends a voice note and the limit claims success too early

*Package 1B · Observed*

**Reproduced Stop behavior, source for limit, all three clients.** The recording panel’s only action says Stop. Pressing it called upload and send immediately. At two minutes, the app says the clip was sent before the upload even begins. A failed upload or invalidated reply can leave the sender with contradictory feedback. See `src/components/ui/RecordingIndicator.tsx:17–25`, `src/components/chat/MessageInput.tsx:904–945`, `45/components/chat/MessageInput.tsx:940–981` and `tests/MessageInputRecording.test.tsx:159`.

**Repair and acceptance.** Make Stop enter review with play, discard and send controls, or at minimum label the existing action “Stop and send” and add Cancel. Show recording, upload and delivery as distinct states. Announce success only after acknowledgement. Test at the limit, offline, oversized, interrupted and after revoking access. Canceled clips must not upload.

### M15 · P2 · Removing a thread reaction requests a new reaction notification

*Package 2B · Source*

**Source, web and 46.** The sheet delegates reply reactions to the main feed hook. That hook looks for prior membership in a roots-only collection. A nested reply is absent, so removal can take the add branch and request push. The server looks up the reaction, so this is an unnecessary notification request and a stale UI risk. A false delivered notification was not demonstrated. See `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:384–395`, `src/hooks/useMessages.tsx:245–253,820–828,1746–1795`, `src/lib/push.ts:715–726` and `supabase/functions/send-push/index.ts:1237–1258`.

**Repair and acceptance.** Resolve membership from the actual row and reconcile the resulting toggle with the sheet immediately. Trigger notification work only for confirmed additions. Test rapid add/remove, timeout and reconnect with two members. The recipient sees one addition event and no notification for removal.

### M16 · P2 · Merely restoring an unsent draft can show “typing”

*Package 2B · Source*

**Source, all three clients.** The effect keys off nonempty message state, including restored drafts, without requiring a new input gesture. Both the composer and message view instantiate typing listeners. The full thread composer also publishes a typing scope but the sheet has no matching visible indicator. See `src/hooks/useDraft.tsx:43–46`, `src/components/chat/MessageInput.tsx:125–130,164,309–311,337–343`, `45/components/chat/MessageInput.tsx:131,177,351–356`, `src/components/dms/DirectMessagesView.tsx:918,1879`, `src/hooks/useTyping.ts:254–266,339–349` and `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:422–432,456–466`.

**Repair and acceptance.** Publish typing only on actual edits, reuse one listener per visible scope, and stop promptly on background, block or navigation. Either render a discreet thread indicator or suppress unused traffic. Reopen a saved DM draft without touching the keyboard. The other person should see no typing until the first edit.

### M17 · P2 · The GIF slash command posts placeholder text

*Package 3D · Source*

**Source, all three clients.** The shared command advertises a GIF search, but its handler returns a “Searching for … GIF…” string. This becomes message content. The real GIF picker is separate, and the 45 edition gates that picker. See `src/lib/utils.ts:121–125,135–145`, `src/components/chat/MessageInput.tsx:539–557,746–751,1088–1105` and `45/components/chat/MessageInput.tsx:129,570–586,1136`.

**Repair and acceptance.** Route the command into the available picker with the query prefilled, keeping content local until selection. Hide the command when search is disabled. Test select, cancel, empty results, unavailable service and an active reply. No placeholder may reach another person.

### M18 · P2 · Holding Send inside a thread spends a General Hype

*Package 3D · Design*

**Design, web and 46.** A 650 ms hold in a thread invokes the General action. The menu says “Hype General Chat,” but the primary control announces only “Hold for Hype” with the quota. A member expecting to Hype a reply can spend a room-wide action. See `src/lib/hypePresentation.ts:23–24` and `src/components/chat/MessageInput.tsx:46,609–622,637–671,1229–1238,1332–1339`.

**Repair and acceptance.** Keep the explicit room action in the menu. For the gesture, show its audience before commitment, allow cancellation and distinguish a message Hype from a room Hype. Verify drag-away cancellation, assistive access, zero quota, failed action and that the typed draft survives without sending.

### M19 · P3 · Emoji insertion ignores the caret and selected text

*Package 3D · Source*

**Source, all three clients.** Emoji selection appends to the end. Pasting already uses selection start and end. This is awkward while correcting a long phone message. See `src/components/chat/MessageInput.tsx:718–723,801–809` and `45/components/chat/MessageInput.tsx:755`.

**Repair and acceptance.** Save the text selection before the picker takes focus. Insert or replace at that position, restore the caret and preserve keyboard intent. Check multiline selections, family emojis and skin-tone modifiers.

#### Messaging release checks

- Use two isolated test members across iPhone 45, iPhone 46 candidate, iPhone Safari and installed web, and Android Chrome. Include one mixed-version conversation in each direction. Check Lounge, first and nested replies, first DM, existing DM, archive, mute, block, unblock, pins, edits, deletes, saves, mentions, reactions and Hype.
- Exercise text, pasted media, two attachments with a caption, upload cancellation, voice and permitted GIFs. Combine a network drop with a background transition and a second device. Verify one canonical row, one recipient update, no duplicate push, stable drafts and no abandoned media.
- Seed more than 200 messages. Open an exact target, read partway, receive a burst, rotate, switch conversations and resume. Compare the visible row with server cursors, unread dividers, inbox and launcher badge after each step. A background or obscured view must never count as read.
- Verify narrow and large screens, large text, large touch targets, reduced motion, VoiceOver and TalkBack, a software keyboard, hardware keyboard and an IME. Check that the latest message, upload progress, recording controls, error recovery and send action remain reachable.
- These are proposed release checks. The local probes above did not validate end-to-end delivery, protected media retrieval, physical gestures, live read persistence or system notifications. Clean up test messages, uploaded objects and their derivatives after authorized testing.

## Notifications, Catch Up, Discover and Library

Web references use `24b59f89`. The full iPhone 46 source at `777fd8fc` shares the web Catch Up and Discover files. Findings there apply when those routes are enabled. Public iPhone 45 uses `50aceff9` and its own Discover and notification settings. In the iPhone 45 references, **45 Discover** means `apps/streamlined/src-overrides/features/discovery/UniversalDiscoveryDialog.tsx` and **45 Settings** means `src/streamlined/components/StreamlinedNotificationsSettings.tsx`. Its limited navigation omits Catch Up and Play by design.

Local reproductions ran in Node 24 with the indicated source functions, synthetic data and simulated browser or database dependencies. They establish behavior at the code boundary. They do not establish the installed backend version, device delivery, or customer incidence.

### N01 · P1 · Visible web users can receive the same alert twice

*Package 2C · Observed*

**Reproduced locally, web push.** The worker posts the ID inside `data`. The foreground listener looks for it on the outer object. A synthetic DM already displayed by a visible client still reached the worker’s OS display call after the 1.3-second timeout. This matters when push overlaps an active session, including a resume race. The two unit tests mock opposite ends with different shapes.

**Evidence** · `public/sw.js:275–298,327–329`, `src/features/notifications/NotificationCoordinatorRuntime.tsx:720–741`, `tests/serviceWorkerBadge.test.ts:171–187`, `tests/NotificationCoordinator.test.tsx:738–746`. The probe sent the actual worker hint to the transpiled listener over a MessageChannel, with “seen-1” already displayed.

**Fix and check** · Use one versioned message shape, accepting both forms during worker upgrades. Connect the real sender and listener in a regression test. An exact visible receipt suppresses OS display. A hidden tab, wrong ID or timeout must still produce one OS alert. Test two tabs and the transition from background to foreground.

### N02 · P1 · A failed inbox preview lookup can reveal content that was hidden

*Package 1D · Observed*

**Reproduced locally, web and 46 Catch Up.** The same synthetic event rendered “Generic / Open app” without an actor with a private projection. Failing only the projection query produced “Test name / Synthetic body / Test Member” from the raw event. This affects what a signed-in member sees on screen. No cross-account access was observed.

**Evidence** · `src/features/catch-up/catchUpApi.ts:240–268,350–380,423–437`, `src/features/catch-up/CatchUpCard.tsx:30–62`. The test invoked the real inbox loader with mocked event and projection reads.

**Fix and check** · Distinguish a legacy account from an unavailable privacy decision. Default to generic title, no actor or media, and preserve the exact link when privacy is unknown. Test timeout, partial result, malformed row, private, sender-only and full modes, including screen-reader labels.

### N03 · P1 · Repeated Save can undo a member’s filing

*Package 1C · Observed*

**Reproduced request, source-confirmed write semantics, web and both iPhone sources.** File a message in a collection and tap Save again from General or a DM. The real helper sent both collection and note as null in the mock RPC. The upsert overwrites both fields. A member sees “Message saved” while the item silently leaves its folder. Existing notes, if present, are also at risk. The save itself still exists.

**Evidence** · `src/components/chat/MessageItem.tsx:364–368`, `src/components/dms/DirectMessagesView.tsx:283–286,315–319`, 45 `apps/streamlined/src-overrides/components/chat/MessageItem.tsx:288` and `components/dms/DirectMessagesView.tsx:280` under the same overrides folder, `src/lib/messageLibrary.ts:292–305`, `supabase/migrations/20260710043132_universal_search_saved_collections.sql:335–368`. The 45 Discover move at line 421 also omits any note.

**Fix and check** · Separate “save if missing” from explicit move, unfile and edit. Make quick saves idempotent on the server. Save a filed message twice, then concurrently from two devices. The same row, collection and note must survive. Verify an explicit move and unfile still work.

### N04 · P1 · Mark all read can sweep up new arrivals

*Package 2C · Source*

**Source, web and 46 Catch Up.** The confirmation quotes the current total. The server marks every unread row present when the request runs, including later arrivals. The web client then clears every notification from the origin’s system tray. An alert arriving after the database operation but before its response can also disappear from the tray while still unread.

**Evidence** · `src/features/catch-up/useCatchUp.ts:283–298`, `src/features/catch-up/catchUpApi.ts:451–458`, `supabase/migrations/20260718134454_catch_up_notification_persistence.sql:11–48`, `src/features/notifications/notificationApi.ts:188`, `public/sw.js:238–247`.

**Fix and check** · Capture a server snapshot boundary before confirmation. Return a bounded confirmation of the affected events, reconcile only those tray entries and refresh the total. Inject a new event during confirmation and another before the response. Both should stay unread and visible. Preserve DM and General read cursors.

### N05 · P1 · Delivery behavior depends on which backend revision is deployed

*Package 2C · Risk*

**Release risk, web push.** The current main sender lacks the 45 branch’s background sound, vibration and quick-action policy. Main’s retry path also omits the General mute check for reactions that the immediate path applies. A queued General reaction can remain eligible after muting. This is source drift. The active production function was not identified in this check.

**Evidence** · Main `supabase/functions/_shared/web-push-policy.ts:2–37`, `supabase/functions/send-push/index.ts:538–544,1290,2406–2417,2476–2483`, `public/sw.js:347–364`. Compare 45 `supabase/functions/_shared/web-push-policy.ts:40–54` and `supabase/functions/send-push/index.ts:2431–2435`. The Settings switches are conditional on returned capabilities at `src/components/settings/SettingsView.tsx:1220–1229`.

**Fix and check** · Compare deployed function digests and migration versions before touching the backend. Reconcile the reviewed policy into the release source and exercise both immediate and recovered alerts. Toggle General mute after queuing, leave an unrelated DM unmuted, and verify private mode, silent, vibration off and quick actions with and without supported account fields.

### N06 · P2 · One web notification tap dispatches twice and reloads the app

*Package 2C · Observed*

**Reproduced locally, web and installed PWA.** A synthetic DM click with one open client logged click intent, document navigation, another intent, then focus. Even a responsive app gets a document navigation request. This can interrupt an in-progress interaction. A Mark read action can additionally be consumed through URL parameters.

**Evidence** · `public/sw.js:424–475`, `src/App.tsx:341–394`. The worker was run with a mocked window client recording each call.

**Fix and check** · Use one intent ID and an acknowledgment from a ready app. Reserve navigation or opening a window for fallback. Verify one destination, one read request and retained draft on a warm tap. Repeat from suspended, closed and signed-out states, including after a worker update.

### N07 · P2 · A recovered thread alert can stay in the web notification tray

*Package 2C · Observed*

**Reproduced matcher, source trace.** Immediate pushes include the thread ID. Recovery omits that field even if the route carries it. Reading the reply sends a thread-specific clear request. The actual worker matcher returned false for a recovery-shaped alert carrying the correct message ID and a route containing the correct thread. The click handler also rebuilds legacy replies without the thread, leaving the app to resolve the mapping again.

**Evidence** · `supabase/functions/send-push/index.ts:1586–1597,2509–2526`, 45 sender `index.ts:2533–2550` in the same folder, `public/sw.js:195–205,390–395`, `src/features/general-chat-threads/GeneralChatThreadSheet.tsx:82–88`, `src/components/chat/ChatView.tsx:115–120`.

**Fix and check** · Carry the canonical thread and message IDs through retry, click and clear. Clear every confirmed through-cursor event by ID. Test multiple replies, a second thread and a newer unread reply. The second thread and newer reply must remain.

### N08 · P2 · Catch Up makes older notifications hard to reach

*Package 3A · Source*

**Source, web and 46.** The inbox counts all matching events but lists only the latest 30. Available categories are derived from that slice. There is no next page. An older DM can be invisible under 30 newer reactions, and filtered-out malformed entries can leave a nonzero total with no actionable rows.

**Evidence** · `src/features/catch-up/catchUpApi.ts:404–437`, `src/features/catch-up/CatchUpView.tsx:85–88,221–261`.

**Fix and check** · Use a stable creation-time and ID cursor, apply categories before paging and offer Load earlier. Keep the list anchored across inserts. With 31 and 413 unread, find the oldest DM without marking unrelated events read. Cover duplicate timestamps and unusable legacy targets.

### N09 · P2 · Opening a notification waits behind a read request

*Package 2C · Source*

**Source, web and 46.** Opening one item disables the rest of the list until acknowledgment resolves. Navigation waits for that request even though the hook already records pending reads. If the request fails, the route can change immediately after setting an error in the departing view. This is especially disruptive on a slow connection.

**Evidence** · `src/features/catch-up/useCatchUp.ts:216–259`, `src/features/catch-up/CatchUpView.tsx:249–256,319–322`.

**Fix and check** · Open the destination promptly with an account-scoped pending state. Keep swipe dismissal and badge clearing tied to confirmation. Delay the RPC 15 seconds, reject it and then reconnect. The source should still open once, the row should remain recoverable and the count should converge after retry.

### N10 · P2 · Summary can fall behind the inbox

*Package 3A · Source*

**Source, web and 46.** Realtime badge hints refresh the inbox only. The summary cache’s 30-second age is checked on mount or resume, but moving to Summary checks only whether its timestamp was explicitly reset to zero. A member staying in Catch Up can see an old “caught up” summary beside new unread activity.

**Evidence** · `src/features/catch-up/useCatchUp.ts:26,133–165,179–183,307–310`, `src/features/catch-up/CatchUpView.tsx:176–183,275–287`.

**Fix and check** · Invalidate on relevant updates and revalidate on Summary selection when stale. Coalesce bursts and keep the current scroll anchor. Leave Catch Up open, inject an incoming DM from a second session, then mark it read elsewhere. Summary should converge without a manual refresh or flicker.

### N11 · P2 · Public iPhone Library can display the wrong collection

*Package 3A · Observed*

**Reproduced locally, 45.** The actual refresh callback was run with two delayed collection lookups. B arrived first and displayed B’s row. A arrived late and replaced it with A’s row while B remained selected. Moving an item to another collection also changes its metadata in place without removing it from the current filtered list. Saving a search result can silently inherit a previously selected folder.

**Evidence** · 45 Discover lines 275–308, 375–385, 418–425, 445–450 and 586–609. Compare the full client’s cancellation and move handling in `src/features/discovery/DiscoveryLibrary.tsx:63–78,174–179`.

**Fix and check** · Scope work to the active account, filter and request generation. Discard superseded reads, separate bookmark membership from filtered results, and make the save destination explicit. Repeat A → B with reversed completions. Move an item out of B, open search and save a new item. Verify the selected collection, visible rows and eventual persisted result.

### N12 · P2 · Older saves disappear beyond the first page

*Package 3A · Source*

**Source, all three clients.** The two private lists stop at 200 entries each. A member with 201 unfiled messages cannot browse the oldest from All saved. On 45, saved Pin membership also comes from the limited media list, so an older filed Pin can be offered as new. The app filters out unsupported Play items after fetching that page.

**Evidence** · `src/lib/messageLibrary.ts:212–229`, `src/features/discovery/DiscoveryLibrary.tsx:69–78,153–156`, 45 Discover lines 279–295, 435–437, 489 and 620. See `supabase/migrations/20260710043132_universal_search_saved_collections.sql:318` and `supabase/migrations/20260712224323_discovery_library_non_message_items.sql:292–301,592`.

**Fix and check** · Add permission-preserving cursor pagination for saved messages and media, with a visible next page and honest totals. Query membership for the actual search results, as full Discover already does. Verify 201 messages and 201 media entries with ties, mixed editions, revoked sources and an older filed Pin.

### N13 · P2 · Collection loading fails as a whole if one source is down

*Package 3A · Source*

**Source, all three clients.** Messages and media share a single all-or-nothing request. A media outage hides otherwise usable text saves and vice versa. On 45, the Library renders the thrown error message directly.

**Evidence** · `src/features/discovery/DiscoveryLibrary.tsx:69–78,140–149`, 45 Discover lines 275–289 and 603–607.

**Fix and check** · Keep successful rows, identify the missing source in plain language and retry it independently. Preserve ownership checks and the selected filter. Fail each provider in isolation and both together. Verify successful rows stay operable and retries neither duplicate entries nor reset the scroll position.

### N14 · P2 · Public iPhone search can briefly show the previous query’s results

*Package 3A · Source*

**Source, 45.** The text changes immediately but loading starts only after a 250 ms timer. Previous visible results remain actionable during that interval, or an empty screen can say “No results” before the request starts. Scope changes have the same gap.

**Evidence** · 45 Discover lines 310–355, 368–369 and 601–618. Compare the keyed result region at `src/features/discovery/UniversalDiscoveryDialog.tsx:318–339` in full web.

**Fix and check** · Associate results with both scope and normalized query. Hide stale actions immediately and show a pending state through debounce and loading. Type two distinct names rapidly, switch to Pins while typing, then clear. Never expose a stale result as a match or announce “No results” prematurely.

### N15 · P2 · Close behavior depends on the destination

*Package 3A · Source*

**Source and design, web and 46.** Catch Up adds a return marker that DM and Pin close handlers recognize. Thread and Play close handlers discard it. Discover also gives General message results no return marker. A member opening a reply or game can land on the room or game list after closing, even though closing a DM returns to the originating list. Browser Back can still work separately.

**Evidence** · `src/App.tsx:416–420,504–531,576–609`, `src/lib/appRouting.ts:62–89,152–179,232–235,438–441`, `src/features/discovery/discoveryNavigation.ts:103–117`, `src/components/chat/ChatView.tsx:115–129`.

**Fix and check** · Preserve the source entry through thread resolution and Play item changes. Return to the source on closing a direct drilldown, while retaining normal nested navigation and cold-link behavior. Exercise Back and the in-app close button for General replies, DMs, Pin comments, game turns, TV and story links. Restore the originating filter, scroll and focus.

### N16 · P2 · iPhone 45 lacks controls for some account alerts

*Package 3A · Source*

**Source and design, 45.** The streamlined notification menu covers chat and Pins. Its foreground coordinator also accepts member-return alerts, yet the account-specific in-app, push and audience choices presented on web are missing. The home-screen badge category controls are also absent. Users can mute everything or leave the app to adjust those choices.

**Evidence** · 45 Settings lines 85–98 and 259–301, 45 `apps/streamlined/src-overrides/features/notifications/NotificationCoordinator.tsx:11–20`, 45 `src/features/notifications/notificationModel.ts:334–338`. Web `src/components/settings/SettingsView.tsx:543–555,1029–1109`.

**Fix and check** · Offer the relevant controls for enabled features, or direct members to the exact supported settings section. Confirm app-only and background-only choices separately. Verify Connections-only, Everyone, hidden presence, the 15-minute threshold and rolling one-hour cooldown using controlled accounts. Preserve the streamlined product boundary.

### N17 · P3 · Clarify which unread count the member is seeing

*Package 3A · Design*

**Design, full web and 46.** Catch Up’s tab counts interactions plus connections. Its Inbox counts all unread unresolved notifications. DMs use the greater of conversation unreads and the badge result. The launcher has its own user-selected categories and cap. A new DM alone can leave no Catch Up badge beside a nonempty Inbox.

**Evidence** · `src/components/layout/MobileNav.tsx:66–76,247–255`, `src/features/catch-up/catchUpApi.ts:404–420`, `src/components/settings/SettingsView.tsx:1060–1109`, `public/sw.js:31–37`.

**Fix and check** · Make the tab represent the inbox or explicitly label its narrower meaning, including the accessible name. Preserve the independent icon preferences and conversation cursors. Compare one DM, one reaction, mixed muted categories, 100+ items and a read on another device. Explain why clearing Inbox may leave conversation unreads.

### N18 · P3 · Improve public iPhone search cues and spoken feedback

*Package 3A · Design*

**Source and design, 45.** The input always suggests General and DMs, even when People or Pins is selected. The live region counts search providers, which are empty for Library, so it can announce zero results while saved rows are visible. The clear button is 40 px inside a 48 px field.

**Evidence** · 45 Discover lines 368–369, 549–561, 567–577, 600–611 and 45 `apps/streamlined/src-overrides/features/discovery/discoveryModel.ts:21–24`.

**Fix and check** · Give each scope a clear prompt and accessible name. Announce the active Library’s count and loading or failure state. Bring Clear to the app’s 44 px baseline. Check VoiceOver, large text and keyboard-open layout at the smallest supported width.

#### Coverage and remaining acceptance

Reviewed the event-to-banner path, visible-device suppression, worker click handling, tray matching, muted reaction retries, presence scope, permission and sound control visibility, badge relationships, Catch Up read and retry flows, source routing, provider search, saves and collections. Kept paused surfaces and separate AI trials out of the recommended scope.

Before release, use isolated members on two physical phones and include a signed-out browser, foreground and locked iPhone, installed PWA, denied permission, Focus, reconnect and account change. Correlate event IDs with a foreground receipt or OS presentation, exact destination and subsequent badge and tray state. Recheck the deployed sender, database routines and worker revision. These local probes made no account, database, delivery or deployment changes.

## Media, publishing and listening

The full web source is `24b59f89`. The public iPhone source reference is `50aceff9` (45). The full iPhone beta reference is `777fd8fc` (46). “All” below means all three source paths. “Full” means web and 46. The public edition has ShadowPin and omits Play. The full edition exposes TV, Mystery and Will & Kirk from `src/features/games/GamesHome.tsx:475–496`. Live also requires the real-room feature flag and server eligibility. A source match does not establish what a particular phone downloaded.

Paths starting with `creator/`, `components/`, `hooks/` or `api/` in the Pin findings are relative to `src/features/shadow-pin/`. Entertainment paths start under `src/features/entertainment/`. Public Pin overrides are under `apps/streamlined/src-overrides/features/shadow-pin/` at 45. See `apps/streamlined/shared-overrides.json:26–29` there. The 46 full build selects full source in `vite.config.ts:9–33`.

### V01 · P1 · Opening the draft status check can erase an unsynced edit

*Package 1C · Observed*

**Full · Reproduced with actual local storage and attention helpers in jsdom, simulated server rows.** With a saved edit still matching its original Pin on the server, save a newer title locally at revision 2 while revision 1 is synced. Checking for work returned false and deleted the newer local title. The remote filter excludes untouched copies. The cleanup treats absence from that filtered list as permission to erase the local copy. Focus, resume and Studio close trigger the check. Save & exit also closes after a failed flush. An unavailable or full local store can leave neither copy current.

See `creator/creatorAttention.ts:111–116,152–165,225–235`, `creator/creatorLocalStore.ts:4–22`, `creator/ShadowPinCreatorStudio.tsx:587–616,770–787`, `ShadowPin.tsx:3412–3434,4406–4411`. Public 45 uses the transient composer even for Edit through its override `creator/ShadowPinCreatorStudio.tsx:16–21`.

**Repair and prove.** Make the badge read-only. Scope local edits by owner and target. Clear only after an explicit discard, a verified matching saved revision or a terminal receipt for that draft. Confirm a safe recovery copy before closing, otherwise offer Retry or deliberate discard. Simulate an offline edit, background, close, another target, storage denial and recovery. Reopen to the exact title and tags. Untouched copies must stay out of the list.

### V02 · P1 · Drafts can advertise an edit that the destination never lists

*Package 1C · Source*

**Full · Source.** A changed edit makes the attention banner appear. Tapping it sets the manager flag without a target. Studio then filters to rows with a null target. A member with only an unfinished edit can reach a blank creation form. See `creator/creatorAttention.ts:129–165`, `ShadowPin.tsx:3399–3403,4114–4124,4403–4406`, `creator/ShadowPinCreatorStudio.tsx:397–398,430–445`.

**Repair and prove.** Open a unified list of resumable creations and edits. Label edits with a current thumbnail and title. Recheck edit access and the target before loading. Test one edit only, mixed work, removed targets and a replacement still processing. Each visible badge must lead to the matching item or an explicit recovery state.

### V03 · P1 · Matching categories hide matching Pins in search

*Package 2E · Observed*

**All · Reproduced on isolated full-web JSX in WebKit and Chromium.** At 390 × 844, the search wrapper clipped at 352 CSS pixels. With five matching categories the Pins scroller began around 390 pixels down. With three, the eighth result had zero visible height even after scrolling that inner list to the end. With no categories the final row was fully visible. The fixture used the actual search JSX with stub artwork, eight synthetic matches and local compiled styles `index-Cbj9SmKG.css` and `ShadowPin-bQr9Bt73.css`. No signed-in session was involved. Public 45 has the same height and overflow structure.

See `ShadowPin.tsx:3906–3910,3965–3974,4126–4131,4158–4201,4206–4227` and 45 override `ShadowPin.tsx:3870,3928–3935,4077–4083,4150`.

**Repair and prove.** Keep the input fixed and put both headings and both result groups in one scroll region bounded by the visible viewport. Remove the nested clipping. Test 0, 3 and 5 category matches with 8 Pins, keyboard raised, large text, touch and VoiceOver. Open the last result and return to the same query and position.

### V04 · P1 · Retrying a failed attachment can post an old caption under an old reply

*Package 1C · Source*

**All · Source.** A batch captures text and the parent on the first attempt. An upload failure leaves the file staged. Change the caption or cancel the reply, then retry the same file. The old batch still matches by file ID and supplies the original caption and parent, even if the first attempt never got past upload. The revised words can remain in the field while the old words are posted. See `components/ShadowPinCommentsDialog.tsx:904–941,1115,1127–1135` and 45 override at the same lines, plus `src/hooks/useStagedAttachments.ts:116–164`.

**Repair and prove.** Rebuild unsubmitted metadata from the visible form when upload failed before insert. When the insert outcome is uncertain, reconcile the existing attempt first and show its frozen caption and recipient. Test upload failure, caption correction, changed parent, cancellation, two attachments and a lost insert response. Assert exactly the intended text and parent on each persisted row.

### V05 · P1 · Text-only comments can be submitted twice after a lost receipt

*Package 1C · Observed*

**All · Reproduced request behavior with a simulated failure.** Two attempts with the same text produced two inserts with no explicit ID. Only attachments receive a stable ID and a read-back on error. The database supplies a fresh UUID by default. If the first write committed before its response was lost, a retry can create another comment. No duplicate was written to the shared service. See `api/shadowPinApi.ts:1426–1456`, `components/ShadowPinCommentsDialog.tsx:948–966`, 45 override at the same lines and `supabase/migrations/20260710044050_shadow_pin_social_search.sql:280–290`.

**Repair and prove.** Create a stable ID per deliberate send, retain it across uncertain retries and resolve against the same author, Pin and payload before declaring success. On an isolated backend drop the response after commit. Require one comment, one count change and one notification. Sending the same words intentionally again should work.

### V06 · P1 · Live can retry an already confirmed room message

*Package 2E · Observed*

**Full, real Live only · Reproduced in the API helper with a simulated command endpoint and room read.** The command acknowledged success. A subsequent room fetch failed, so the combined operation rejected and the stage retained the draft. Sending it again generated a second distinct request ID. The backend replay key includes that ID. See `shado-live/real/shadoLiveApi.ts:293–326`, `shado-live/real/useShadoLiveRoom.ts:433–442,496`, `shado-live/real/ShadoLiveStage.tsx:139–151` and `supabase/functions/shado-live-command/index.ts:84–94,132–133`.

**Repair and prove.** Separate command acceptance from refreshing the room. Clear only the acknowledged draft and offer a refresh if the read fails. Reuse the same request ID for uncertain delivery. Fault both legs independently and verify one message from a second listener, preserved follow-up typing and correct host controls.

### V07 · P1 · Publishing can discard unsaved Studio changes

*Package 1C · Source*

**Full, operators · Source.** In TV Studio, edit an episode or content item and tap Publish without saving. The action changes visibility only. The refresh replaces edit fields with the stored version. In Mystery Studio, Publish saves story metadata but chapter and source editors have independent saves. Refreshing after a sibling save or publishing resets those unsaved fields. Old material can become visible despite the edits on screen.

See `src/components/settings/ShadoTvStudio.tsx:145–172,237–251,395–401,755–778`, `src/components/settings/ShadowMysteryStudio.tsx:199–222,270–285,346–362,391–397` and `src/components/settings/SettingsView.tsx:1530–1531`.

**Repair and prove.** Track dirty sections independently. Require a saved, validated revision for publication, show the version being published and preserve other edits through refresh. Test two dirty sections, a save failure and a visibility change against disposable content. A reader must see the reviewed revision only. A failed save must leave the previous publication intact.

### V08 · P2 · A failed heart resets unrelated successful changes

*Package 2E · Observed*

**All · Reproduced in the shared React hook with delayed responses.** Heart A and B. A remains pending, B succeeds and both display 1. Reject A. Both fall to 0 because the entire earlier list is restored to state and cache. See `hooks/useShadowPinImages.ts:351–399` and `ShadowPin.tsx:4615–4621`. The hook matches across all three revisions.

**Repair and prove.** Roll back only the failed Pin’s heart fields, preserving newer counts, loaded rows and other changes. Reverse success and failure order, paginate during the request and reopen the category. B must stay hearted throughout.

### V09 · P2 · Load More can fail silently and leave Theater stuck

*Package 2E · Observed*

**All · Reproduced in the shared React hook.** After a cached first page, the second request reported loading false while pending. On rejection the hook returned no error and still reported more pages. Theater also remembers the attempted automatic request, and pressing Next with no neighbor loads data without storing the desired advance. See `hooks/useShadowPinImages.ts:151–200`, `components/ShadowPinImmersiveViewer.tsx:485–496,546–557` and 45 viewer override at the same lines.

**Repair and prove.** Separate initial load and append states. Keep existing tiles, show an inline Retry in both views and retain one pending advance tied to the active Pin. Slow, fail and retry page two. Require one request at a time, one advance on success, unchanged scroll position and no advance if the viewer moved away.

### V10 · P2 · The Theater sound button can disagree with an embedded player

*Package 3D · Source*

**All · Source.** With autoplay off, the button still switches its icon and pressed state. Embedded YouTube and Bunny URLs start muted and both player synchronization paths are skipped. With autoplay enabled the audio helper also issues Play, which can restart paused media. This concerns iframe playback. Direct video owns a separate control bar. See `ShadowPin.tsx:525–568,694–719,3181–3184,3245–3248`, 45 override `ShadowPin.tsx:691–716,3179–3181,3244` and both viewer files `components/ShadowPinImmersiveViewer.tsx:885–893`.

**Repair and prove.** Split explicit volume commands from autoplay. Reflect confirmed provider state or defer to the provider’s control. Test paused, manually started and blocked embeds with autoplay on and off. A volume change must never start playback or report an unsupported state.

### V11 · P2 · Player controls stay broken after a temporary script failure

*Package 3D · Observed*

**Full TV and Will & Kirk, all ShadowPin Bunny embeds · Reproduced in the TV loader with a simulated script failure.** Both loader calls rejected after one failed script insertion. The rejected promise stays cached. Reloading the chapter remounts the player but cannot retry this dependency. ShadowPin keeps a separate loader with the same failure pattern. TV also treats an iframe load as ready even if the control bridge never connected. See `shado-tv/ShadoTvStreamFrame.tsx:57–93,180–185,249–255`, `shado-tv/Screening.tsx:128–137`, `will-kirk/StoryPlayer.tsx:115–119,207–210`, `src/features/shadow-pin/ShadowPin.tsx:643–675` and 45 override at 640–671.

**Repair and prove.** Share a retryable loader, remove only its own failed script, clear the rejected promise and distinguish frame visibility from control readiness. Simulate a first-load failure, reconnect, reload and switch chapters. Require one working bridge, working pause and seek, and preserved progress without refreshing the app.

### V12 · P2 · Looking up credits can mark an unfinished Mystery story finished

*Package 3D · Observed*

**Full · Reproduced in the reading hook with synthetic layout measurements.** For an 800-pixel reading pane and credits shorter than the pane, a jump to Sources gets clamped at the scroll limit. The top anchor remains a paragraph, bypassing the protection for a Sources anchor. The saved position moved from 23% to 100% in the fixture. See `shadow-mystery/ShadowMysteryScreen.tsx:107–117,153–165` and `shadow-mystery/readingPlace.ts:42–64`.

**Repair and prove.** Record the explicit credits excursion separately from the reading bookmark. Keep the previous position through resize, background and exit. Test short and long credits on portrait and landscape phones. Verify Return to text and reopen restore the same paragraph, and reading naturally to the end still counts.

### V13 · P2 · A comment draft disappears on Reply or Edit

*Package 2E · Source*

**All · Source.** Type a standalone comment and choose Reply on a prior row. The handler immediately clears the text. Edit replaces it with that row’s body and Cancel clears it again. See `components/ShadowPinCommentsDialog.tsx:869–883,1112–1116` and the 45 override at the same lines.

**Repair and prove.** Preserve the pre-edit draft and parent within the member and Pin scope. Keep text when choosing a reply target. Restore it on Cancel. Verify typing, switching targets, editing, cancelling and changing accounts without text leaking into another discussion.

### V14 · P2 · Show the actual audience before posting from a filtered feed

*Package 3D · Design*

**All · Design recommendation.** Creator text says a Pin appears in ShadowPin and may notify members. Connections and Circle filters can suggest a narrower audience. The creation form does not set such a restriction. Both web and public iPhone route a successful Connections post to Discover. See `creator/CreatePinComposer.tsx:1158–1159`, `creator/creatorApi.ts:134–154`, `ShadowPin.tsx:4412–4425` and 45 override `ShadowPin.tsx:4361–4374` and `docs/SHADOW_PIN_FEED_MODES.md:22–36`.

**Repair and prove.** Label the destination beside Post with wording such as “Posts to Discover. Your feed filter doesn’t limit who can see this Pin.” Keep the current access rules. Test entry from a Circle, Connections, category, chat and DM share. Confirm a member can identify the audience before posting and the exact Pin opens after success.

### V15 · P2 · Pin search briefly offers results for the previous query

*Package 2E · Source*

**All · Source.** Search for one term, wait for results and type another. Categories update immediately, but the prior Pins remain tappable until the 250 ms delay expires. A first query can show “No matching pins” before the request even starts. The Clear control is also just 2 rem square at default scale. See `ShadowPin.tsx:3906–3939,4148–4155,4201–4231` and 45 override `ShadowPin.tsx:3870–3903,4152–4182`.

**Repair and prove.** Store the normalized query with its results and disable old matches from the first keystroke. Show a quiet pending state until the matching request settles. Increase the clear hit area to 44 CSS pixels while retaining the same icon. Test slow typing, fast replacement, clearing and delayed out-of-order responses. Only a completed query can show an empty result.

### V16 · P2 · A single successful room refresh conceals a broken Live subscription

*Package 2E · Source*

**Full, real Live only · Source.** On a channel error the hook marks the room stale and starts a refresh. Any successful room read immediately marks it synced even if realtime is still down. The delayed-sync hint disappears and a viewer can be waiting for the 12-second fallback instead. This can make the next comment or stage change appear late. See `shado-live/real/useShadoLiveRoom.ts:198–205,612–632` and `shado-live/real/ShadoLiveStage.tsx:156,285–289`.

**Repair and prove.** Track subscription health and snapshot freshness separately. Keep degraded-state feedback while polling and clear it only after resubscription and a fresh snapshot. Simulate a dropped channel with healthy reads and a second speaker. Updates should recover within the stated fallback interval, then resume promptly without duplicates.

#### Remaining media acceptance

- Recheck transient new uploads separately from persistent edits. Test interrupted photo replacement, oversized media, video encoding, ambiguous finalization, duplicate taps, background eviction and cleanup of every original, preview and provider asset on isolated infrastructure.
- Verify accepted, disconnected and blocked accounts in Discover, Connections, Circles, Theater, search, deep links, share, comment reactions and read cursors. Preserve feed scope across Back, close and rotation. Check one visible reaction per intended action and no stale content after a visibility change.
- Check real device playback with native interruptions, route changes, captions, signed URL renewal, fullscreen, seeking, premieres, chapter handoff and cross-device progress. Verify Live microphone denial, mute on background, reconnection, role changes, host departure and terminal teardown with an eligible host and listener. Keep access gates intact.
- Local probes used Node 24, TypeScript transpilation of the named source, React/jsdom or Playwright with synthetic data, and no live credentials. Actual provider delivery, physical iPhone behavior, production mutations and persisted backend outcomes were not tested in this review.

## Play, games and Weather

These findings cover the full web app and installed PWA at `24b59f89`, including an iPhone that opens those web routes. The reduced client explicitly omits Play and Weather (`apps/streamlined/README.md:47`). Apply them to a native build only if its embedded client includes these routes. All source paths in this section are relative to that revision.

For G01 and G03, limit the account-swap finding to full web with a mounted provider or screen. Beta 46 remounts the authenticated subtree by user ID in "src/streamlined/StreamlinedMembershipGate.tsx:151". Store 45 omits these features. The web Weather page also checks the owner. Browser identity replacement is the risk, not an ordinary logout through the sign-in screen. The component probes used Node 24, TypeScript transpilation, React and jsdom in memory. They used synthetic owners, local history and stubbed responses. A mounted account transition means a new authenticated user replaces the previous one without the shell first unmounting. An ordinary sign-out through the login screen may unmount it. Verify both paths before calling this a production incident.

### G01 · P1 · A late weather response can display the previous member’s city

*Package 1A · Observed*

**Reproduced in components · General Chat and mobile Weather navigation.** I mounted the real weather preference hook, provider and compact widget with stubbed authentication and forecasts. I delayed A’s read, switched to B and returned B’s result first. The button correctly read “Open weather for B-City, 40 and clear.” Returning A’s response changed the label to “Open weather for A-City, 20 and clear” while B was still active. The full Weather page checks the user ID. The shared provider and widget lack that protection. This exercises local state only. It demonstrates no server access to another member’s rows.

**Trace** — `src/hooks/useWeatherPreference.ts:29–38,53–81,98–130`, `src/hooks/useWeatherForecast.ts:69–84,169–178`, `src/components/chat/WeatherWidget.tsx:13–17`, `src/App.tsx:887`, `src/features/weather/WeatherView.tsx:76,238–241`.

**Repair and pass condition** — Reset the provider on identity changes. Check owner and request generation before committing asynchronous reads, saves and clears, including cache writes. Render a neutral label until ownership matches. Force delayed A → B, A → B → A, cross-tab changes and sign-out during GPS/save. No prior city, coordinates, conditions, accessibility label or pending share may appear under the next account.

### G02 · P1 · Back reopens an accepted Checkers invitation

*Package 2E · Observed*

**Reproduced in components · notification link and browser history.** Starting with `?view=games&experience=shadow-checkers&invite=inv-1`, I rendered the real invite host with an already accepted row. It pushed the match URL. On both Back attempts the host received the old invite URL and immediately pushed the same match again. The host watches history and the original invite stays actionable. A normal invitation has this URL shape in `supabase/migrations/20260927233457_shadow_checkers_direct_invitations.sql:349`.

**Trace** — `src/features/games/shadow-checkers/components/ShadowCheckersInvitations.tsx:9–41,149–156`, `src/features/games/shadow-checkers/hooks/useShadowCheckersInvitations.tsx:189–191`, `src/App.tsx:583–609`.

**Repair and pass condition** — Consume the invite with a replace before pushing the match, or replace the consumed route with the match when no parent is appropriate. Use the normal Play history layers. Test accepting from chat, revisiting an accepted notification, declining, expiry, Back, Forward and edge-swipe on iPhone. Each navigation should move once and preserve the intended parent.

### G03 · P1 · Shadow War can overwrite another local solo campaign after a user change

*Package 1A · Observed*

**Reproduced in components · solo play.** I seeded two separate session saves with the actual campaign engine. I mounted the War screen as A, switched to B without unmounting, pressed Continue and submitted a legal suggested order through a stand-in board. B’s saved campaign ID changed from B to A. The storage key follows the current user while the game and film preferences initialize only once. Only the online child is keyed. This affects the browser’s session save. Multiplayer server records were outside this probe.

**Trace** — `src/features/games/GamesHome.tsx:444–447`, `src/features/games/shadow-war/ShadowWarScreen.tsx:82–95,113–116,224–230,245`. Runner already keys its account session in `src/features/games/shadow-runner/ShadowRunnerScreen.tsx:112–120`.

**Repair and pass condition** — Mount a separate War session per owner, stop previous playback, cancel pending actions and verify ownership before writes. With two unfinished games and different film settings, swap accounts during a turn and at the menu. Both saved rounds and preferences must survive independently.

### G04 · P2 · Incomplete or old compact weather can look current

*Package 3C · Observed*

**Reproduced in mapper plus source · chat and navigation.** A synthetic response with a null current temperature produced 0° in the compact mapper. The detailed mapper rejected that same response. Further, the compact hook retains the previous observation after a failed refresh and the widget ignores the error. A stale forecast can stay visible long after the full page has flagged it.

**Trace** — `src/lib/weather.ts:149–150,407–413,441,495–501`, `src/hooks/useWeatherForecast.ts:78–84,111–126`, `src/components/chat/WeatherWidget.tsx:13–17,36–37`, `src/features/weather/WeatherView.tsx:86,198–200`.

**Repair and pass condition** — Use one current-reading validator and age policy. Show a neutral Weather button or a labeled last reading on failure, including in the accessible name. Test null, real zero, missing time, midnight rollover and a failed reconnect. Only a valid zero should display 0°.

### G05 · P2 · Alerts can outlive their validity or look current during a stalled refresh

*Package 3C · Source*

**Source · Weather.** The alert mapper retains effective and expiry times. The warning list renders every returned item without those times. During refresh, the same-location alert state stays on screen until the next response. An expired warning or an earlier empty result can persist during a stalled call. Forecast and alert requests have no application deadline, and a pending forecast also disables Refresh.

**Trace** — `src/lib/weather.ts:403,503–537`, `src/features/weather/useWeatherReport.ts:27–66`, `src/features/weather/WeatherView.tsx:34–50,124,201–203,220–225`.

**Repair and pass condition** — Record the last successful check, compare valid expiry timestamps to the current instant, label stale coverage explicitly and bound each request independently. Preserve the official-guidance footer. With a simulated expired alert, a prior empty list and a delayed response after wake, the page must distinguish checking, unavailable, stale and currently active states. Test the UI with synthetic responses.

### G06 · P2 · Weather share can strand a retry or duplicate an upload

*Package 3C · Risk*

**Source and risk · Weather → General Chat.** After any error the Post button stays disabled until the dialog is reopened. A failure during image preparation needs a simple retry. A later send failure can already have a General Chat outbox entry. The dialog surfaces the raw error without directing the member there. Starting over uploads another card with a new intent. A lost acknowledgment could leave two independent attempts.

**Trace** — `src/features/weather/ShareWeather.tsx:66–73,113–134,145–149`, `src/hooks/useMessages.tsx:1474–1479,1597–1633,1641–1671`.

**Repair and pass condition** — Distinguish capture, upload and delivery failure. Permit in-place retry before upload. After upload reuse the same intent and asset, link to the pending chat item and reconcile before resending or cleaning up. Force each failure and a lost acknowledgment. Verify one delivered card and no abandoned original or thumbnail after final cancellation.

### G07 · P2 · Saved GPS places are indistinguishable

*Package 3C · Source*

**Source and design · Weather location picker.** GPS always creates “Current location.” Distinct coordinates may both be saved. The list and removal labels repeat that same name, so a traveler cannot tell which saved point a trash icon will remove. A saved point can also be mistaken for a fresh GPS reading.

**Trace** — `src/features/weather/WeatherLocations.tsx:61–79,147–162`, `src/lib/weather.ts:263–272,310–327`, `supabase/migrations/20260715214708_weather_saved_locations.sql:23–25`.

**Repair and pass condition** — Offer an owner-only nickname or a saved date with a disambiguator, identify the active point and provide undo. Keep aliases and precise coordinates off the shared card unless explicitly selected. Save two GPS points, switch and remove the intended one using touch and a screen reader, then check the share preview.

### G08 · P2 · The stale forecast still says “Next 24 hours”

*Package 3C · Observed*

**Visual evidence and source · Weather.** In `output/playwright/shado-tabs/final-ios-weather.jpg`, local time reads 5:18 PM. The page warns that the reading came from 1:30 PM, yet the “Next 24 hours” chart starts at 2 PM. Three full prior hours and the current hour consume four of six visible columns. The card presents the local clock above an old temperature. The preview is correctly blocked from sharing.

**Trace** — `src/lib/weather.ts:416–419,455`, `src/features/weather/WeatherView.tsx:53–60,177–199,213–217`, `src/features/weather/Forecast.tsx:27–53`.

**Repair and pass condition** — Put the observation age next to the temperature. Anchor upcoming hours and precipitation summaries to the selected location’s current clock. When the dataset is short, show the remaining forecast length or explicitly label a historical snapshot. Repeat the 1:30 → 5:18 case, midnight and a cross-zone wake, preserving chart focus and exposing the age to screen readers.

### G09 · P2 · A game or radar download can leave the whole app without a useful exit

*Package 2D · Risk*

**Source and risk · Play, Circuit, Chess, Checkers, Live and radar.** The app hides its navigation when a game opens. Circuit and Live show loading content with no exit during their first deferred download. Checkers multiplayer does the same. Chess has an exit while loading. A rejected outer module import can reach the app-wide generic error boundary, whose retry only resets the boundary state. The existing inner Chess recovery handles failures later in startup. There is a similar uncovered import for radar.

**Trace** — `src/App.tsx:751,919–934`, `src/features/games/GamesHome.tsx:224–228,429–434,448–452,493–508`, `src/features/games/shadow-checkers/ShadowCheckersExperience.tsx:98`, `src/features/weather/WeatherView.tsx:204–211`, `src/main.tsx:38–46`, `src/components/ErrorBoundary.tsx:24–35`.

**Repair and pass condition** — Add a feature-level error boundary, an immediate Back to Play or Close radar action, a bounded waiting state and an actual fresh-load path after failure. Restore focus, orientation and navigation on cancel. Hold, fail and then restore each chunk in a test browser. The app must still open a chat and retain drafts without a full reset.

### G10 · P2 · A Shadow War turn cannot target a particular duel

*Package 3C · Observed*

**Reproduced in routing · conditional integration gap.** Parsing matching test URLs with `item=target` returned `target` for Checkers and `null` for War. War is a recognized badge destination and has a turn notification option, yet the launch code passes no item and starts at the film or menu. This confirms a routing gap. It does not establish that production currently emits a targeted War turn.

**Trace** — `src/lib/appRouting.ts:122–127,534–537`, `src/lib/appBadge.ts:30,116`, `src/features/notifications/notificationPresentationPreferences.ts:202`, `src/features/games/GamesHome.tsx:444–447`, `src/features/games/shadow-war/hooks/useShadowWar.ts:44–46`.

**Repair and pass condition** — Verify the producer and whether its identifier represents a session or match. Route supported events to the authorized duel, handle closed tables explicitly and clear only the corresponding unread event after the destination loads. Hide unsupported choices until functional. Exercise cold and warm opens, two tables, a stale invite and an unrelated unread count.

### G11 · P2 · A second Chess invitation may be missed while the first game is open

*Package 3C · Risk*

**Source risk · same-page invitation.** The invitation is encoded in the URL fragment. The mounted Chess screen reads that fragment during initialization. Its effect depends on account, transport, integration, audio and retry. Changing just the fragment does not repeat that step. A fresh navigation that remounts the screen is a separate case.

**Trace** — `src/features/games/shadow-chess/authenticated-transport.mjs:113–118`, `src/features/games/shadow-chess/identity.ts:10–20`, `src/features/games/shadow-chess/ShadowChessScreen.tsx:74–86,101`, `src/App.tsx:334–339,374–375`.

**Repair and pass condition** — Handle same-page invitation changes once, preserve the current game and offer a clear choice before switching. Keep invitation tokens out of logs. Test two different synthetic invites in one tab, including the same link twice, active gameplay and a fresh signed-in launch. One accept must yield one seat with a way back.

### G12 · P2 · Game audio and rotation need a single launch and exit policy

*Package 3C · Risk*

**Source risk · Runner, War, Checkers and Circuit.** Runner’s picker starts a soundtrack using only the game’s saved switch. The mounted screen then applies the shared preference and rotation gate. A muted launch can start unnecessary audio work. Runner also requests fullscreen, awaits it, then requests landscape without verifying the game is still active. Cleanup can run before this resolves. The game settings vary in scope. War and Checkers write shared sound preferences while Runner treats those same values as a lock on its own switches.

**Trace** — `src/features/games/GamesHome.tsx:92–129,263–283,329–339`, `src/features/games/shadow-runner/ShadowRunnerScreen.tsx:158–163,214–220`, `src/features/games/shadow-war/ShadowWarScreen.tsx:317–327`, `src/features/games/shadow-circuit/ShadowCircuitScreen.tsx:216–221,1234–1249`.

**Repair and pass condition** — Unlock audio on a gesture without starting a disallowed track. Distinguish device-wide game settings from per-game switches. Guard orientation requests with ownership and cancellation as Checkers does at `src/features/games/shadow-checkers/ShadowCheckersExperience.tsx:42–71`. With Calm selected, launch, rotate, exit rapidly and background each game. There should be no disallowed track request, leftover music, late lock or unexplained disabled switch.

### G13 · P2 · Reduce first-open work for the Play directory

*Package 3C · Design*

**Measured build and design · mobile data and startup.** The existing full build’s GamesHome JS and CSS total 596,686 bytes before compression and 162,739 bytes with local gzip. This excludes images and shared scripts. It is a build measurement, not a measured network delay. The directory statically imports Runner, War, Checkers entry and several media screens. Most banner art is explicitly eager even below the first screen.

**Trace** — `src/features/games/GamesHome.tsx:6–20,38–52`, `src/features/games/PlayPicker.tsx:94–118`, `dist/assets/GamesHome-Dxkl2anV.js`, `dist/assets/GamesHome-DChF1p3k.css`.

**Repair and pass condition** — Keep the picker, tiny launch adapters and first-screen art immediately available. Split the other screens behind the recovery UI from G09, reserve image geometry and fetch near-visible banners on demand. Compare cold requests, bytes, first tap and time to playable under identical phone throttling. Require lower directory transfer without delaying a selected game materially. Preserve all nine entries, captions, badges and focus return.

### G14 · P2 · Confirm Circuit frame pacing on hardware before changing graphics defaults

*Package 3C · Risk*

**Earlier local performance evidence · unresolved device risk.** The Play integration handoff recorded roughly 14 fps in a high-resolution campaign on Windows WebKit in a phone profile. That is an emulator signal. Circuit requests high-performance WebGL with antialiasing and picks resolution once per chamber. Battery mode caps frame pacing and the new resolution takes effect on the next chamber. Preserving the buffer across rotation addresses an earlier WebKit blank-screen issue.

**Trace** — `output/tasks/play-suite-integration/HANDOFF.md:140–145`, `src/features/games/shadow-circuit/renderer/circuitScene.ts:28–42`, `src/features/games/shadow-circuit/ShadowCircuitScreen.tsx:435–436,1252–1260`.

**Repair and pass condition** — Compare battery and balanced settings on a physical older iPhone and representative Android using the same demanding chamber. Log frame times, missed taps, rotation, memory and heat over ten minutes. If sustained frame time exceeds a proposed 33 ms target, trim draw cost and offer a lower resolution at the next safe scene boundary. Confirm no blank frame after rotation, lost save or retained canvas after exit.

### G15 · P3 · Make return buttons say where they go

*Package 3C · Design*

**Visual evidence and source · Play.** The main tab is Play. Entertainment is now a filter. Checkers still says “Entertainment,” Circuit announces “Back to Shadow Chat,” and Mystery visibly says “Play” while announcing “Back to Entertainment.” TV, Live and Will & Kirk use that older accessible name as well. Checkers’ multiplayer return may lead to mode selection instead.

**Trace** — `src/features/games/PlayPicker.tsx:21–25,164–177`, `src/features/games/shadow-checkers/ShadowCheckersExperience.tsx:98,123–135`, `src/features/games/shadow-circuit/ShadowCircuitScreen.tsx:795`, `src/features/entertainment/shadow-mystery/ShadowMysteryScreen.tsx:67`, `src/features/entertainment/shado-tv/ShadoTvScreen.tsx:167`, `src/features/entertainment/shado-live/real/ShadoLiveExperience.tsx:142`, `src/features/entertainment/will-kirk/StoryBinding.tsx:40`.

**Repair and pass condition** — Use “Back to Play” for the directory and name the immediate screen for internal returns. Check all nine entries from each applicable filter and a deep link. Verify the visible and spoken destinations, scroll position and focused tile.

#### What to preserve and what remains open

- The integrated 320 px and iPhone WebKit captures in `output/playwright/shado-tabs/final-small-games.jpg` and `final-ios-games.jpg` show legible filter rows and aligned captioned cards. The earlier black tile on the Circuit banner appears in the old picker capture. The current CSS addresses the offscreen filter and the newer capture is clean (`src/features/games/PlayPicker.css:172–183`). Retest repeated returns from Will & Kirk on hardware before reopening that finding.
- Existing handoff evidence records 27 successful entry checks and selected Circuit and Runner gameplay checks. Those prove the sampled entries could open. They leave full campaigns, external provider failures, physical phone audio, real multiplayer and sustained performance unverified. Retain Checkers’ simpler board during 3D load failures, Runner’s account-bound progress and Weather’s deliberate GPS prompt and preview.
- Before release, test two authorized members through Checkers invitation, moves, spectating, reconnection, completion and unread clearing. Repeat the relevant journey for Chess redemption, reconnect and rematch, and War queue, placement, resolution and return. Exercise every Runner route’s checkpoint and save recovery, Circuit resume and context loss, GPS denied and changed, radar tile failure and paused playback, and an isolated Weather share with confirmed cleanup. Keep media library, broadcast and provider acceptance separate.
