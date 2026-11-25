# ShadowChat Mobile

## November 25, 2026 · Streamlined notification candidate

The new streamlined configuration includes the notification service extension
and an expanded notification content extension. The host and both extensions
require the App Group `group.com.shadowchat.mobile.notifications`. Basic push
and rich presentation have separate rollout controls. See the
[presentation and rollout contract](../../docs/NOTIFICATION_PRESENTATION_V2_2026-07-18.md)
and the [physical phone checks](../../docs/qa/real-device-mobile-validation.md).
The October configuration below describes the previous generic streamlined push.

## Documentation Status - October 23, 2026

The native workspace is the signed iPhone/Android notification companion for
the production ShadoChat web client. It is aligned to Expo `~57.0.31`, React
Native `0.86.3`, React `19.2.3`, and TypeScript `~6.0.3`.

Expo iOS-first native client for ShadoChat. The complete product UI continues
to come from `https://shadochat.online` inside a strict same-origin WebView, so
the signed app and installed PWA do not drift into separate feature shells.
The persistent authenticated session remains owned by the hosted WebView.
Native code owns push permissions, the scoped device installation credential,
token registration, foreground arbitration, rich presentation, actions,
badges, custom sounds, and exact notification routing.

The separate `streamlined` EAS build profile uses the same signed application
identity with build number `20` and the dedicated
`https://shadowchat-streamlined.netlify.app` origin. The default production
profile still selects the full app and its existing build number `17`.
Both editions use the configured origin consistently for navigation, clipboard
and notification/session bridges. The streamlined profile falls back to Chat
for notifications from features it omits. Only that profile substitutes the
notification service that avoids downloading member images in the background.
Full-app rich notifications keep their existing implementation.

The streamlined profile also removes unused Face ID, local-network discovery,
Bonjour and local-network ATS declarations after Expo's plugins run. Camera,
photo and microphone descriptions remain for chat attachments. This does not
change the full app's native configuration.

The dedicated web app must be deployed and its backend gates verified before
this native build is distributed. A local export is not a signed archive or
physical-device acceptance.

## Native Client Contract

- Present the complete production ShadoChat app rather than a native imitation.
- Allow only the canonical `https://shadochat.online` origin in the app
  container; external links open in the operating system.
- Use the current signed-in web session in native memory without persisting or
  auto-refreshing a second copy of its refresh-token chain.
- Register one native notification installation per signed-in account/device.
- Keep PWA and native foreground leases separate so only one presentation
  surface wins.
- Route notification taps and actions to their exact production destination.
- Revoke the native installation and clear native notification state on
  sign-out or device opt-out.

## Setup

Create `apps/mobile/.env` from `.env.example`:

```powershell
Copy-Item .env.example .env
```

Then set:

```text
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
```

Use the same public Supabase URL and anon key as the web app. Do not add
service-role keys or provider secrets to this app.

## Private Identity Contract

Authentication email belongs to the Supabase Auth session. Public profile and
message models should contain presentation fields such as `username`,
`display_name`, avatar data, color, and badges; they must not depend on
`public.users.email` or the legacy `public.users.full_name` column.

The database private-identity rollout is staged. Release A keeps those nullable
compatibility columns for one production interval while consumers move away from
them. Release B may drop them only after the web, Edge, scripts, and this native
package are verified independent of both columns. The July 10 native milestone
has completed that selector/type cutover locally: profile and General Chat
selectors and `ShadowUser` no longer request either compatibility field.
Release B still requires Release A production proof and a fresh Expo gate.

## Run

```powershell
npm run start
```

Rich notification capabilities require a development or signed native build;
Expo Go is not an acceptance surface for APNs/FCM, the iOS notification service
extension, Notifee presentation, communication intents, custom sounds, or
production routing.

## Verification

```powershell
npm ci
npm run test:dependencies
npm run test:clipboard
npm run test:dependency-security
npm run test:streamlined
npm run audit:release
npm run lint
npx tsc --noEmit
npm run doctor
npx expo export --platform ios --output-dir output/expo57-ios
```

Remove generated export output after inspection. These checks establish
toolchain and bundle health; App Store/TestFlight processing and physical-device
APNs/FCM delivery remain separate release gates.

## Notification Registration Acceptance

The Settings switch uses one correlated native command and reports these
bounded stages: session sync, permission check/prompt, installation
registration, APNs/FCM token request, Expo token request, and token
persistence. A failed stage must return control to the switch with a clear
error; it must never remain indefinitely disabled.

For build `15` acceptance on a physical iPhone:

1. install the latest TestFlight build and sign in
2. open Settings > Notifications & Audio
3. enable Phone Push Notifications and accept the iOS permission prompt
4. confirm the switch becomes enabled rather than remaining on an updating
   stage
5. verify one `ios` installation and one active `expo` token exist for the
   signed-in account
6. background and resume the app at least five times and confirm the hosted
   account remains signed in
7. run foreground, background, and terminated delivery checks against the
   single-account live canary, including ShadowPin image, sender PFP fallback,
   exact per-event sound, preview privacy, route, badge, and read clearing
8. confirm the Home Screen and TestFlight build card use the obsidian-and-gold
   ShadoChat icon; Apple's separate TestFlight app retains its own Apple icon

Build `15` is the outage-recovery candidate. It keeps the hosted WebView as the
single product frontend, canonicalizes obsolete Supabase Image Transformation
URLs before native attachment download, and must prove a newly posted
ShadowPin image in an expanded/long-pressed notification. Existing-account
sign-in must not launch the web new-account onboarding, and the native shell
must never auto-launch that onboarding.

Generate the checked-in icon and sync the mastered ElevenLabs recordings from
`public/notification-sounds/` into the native bundle before a signed build:

```powershell
npm run assets:brand
node scripts/generate-notification-assets.mjs
```

If APNs does not answer, the device-token stage times out and a later tap starts
a fresh native request. A previous unresolved request must not trap the next
attempt.

## EAS Build Hygiene

Build `16` updates the native runtime, hides the iOS WebView keyboard accessory
toolbar, and adds explicit camera, photo-library and microphone permission
descriptions. The hosted inline composer remains unchanged. Physical iPhone
toolbar removal, media capture and notification acceptance still need device
verification. This build does not claim to fix Photos video clipboard delivery.

Use Node `24.15.0`, including on EAS. The vendored CommonJS decoder preserves
the upstream fixed algorithm for Expo Router 57; Metro `0.84.5` removes the
vulnerable image-size dependency, and shell-quote is locked to a fixed version.
The install hook also applies a hash-checked node-forge structural validation
backport. A scoped Expo CLI Zod override uses its patched release. See
[tooling security evidence](vendor/TOOLING-SECURITY.md) for exact advisories,
patch hashes and why `npm run audit:release` reports the remaining raw advisory
while failing unless the installed mitigation and regression tests pass.

Build the streamlined edition with `eas build --platform ios --profile
streamlined`. Its profile supplies the edition, dedicated HTTPS origin and
build number. `app.config.js` fails closed for a missing origin, the full-app
origin, paths/credentials in the URL, or a reused build number below `20`.
The EAS production environment must supply the public Supabase URL and anon key.
Do not put service-role keys or signing secrets in Expo public configuration.

Build 20 accepts signed Storage media references in the shared notification
envelope parser so routing and mark-read do not lose otherwise valid envelopes.
The streamlined Swift extension still uses `NotificationService.streamlined.swift`:
it intentionally clears attachments and does not download media. Changes to the
separate full-app extension do not add image previews to the streamlined build.
The native dependency set also includes a narrowly patched, integrity-tested
CommonJS deepmerge adaptation; see `vendor/deepmerge-safe-cjs/README.md`.

Run signed builds from the clean `main` checkout after confirming it matches
`origin/main`. On Windows, starting EAS from a linked Git worktree can cause the
CLI to archive the shared Git object store; the July 19 incident inflated a
normal 1.4 MB mobile upload to 240 MB. Prefer the primary checkout so EAS keeps
normal Git commit metadata and excludes repository history.

The production submit profile assigns accepted iOS builds to
`ShadoChat Internal Beta`. Keep that group name aligned with App Store Connect
so an uploaded build does not remain invisible to internal testers.

For an emergency build from a linked worktree, first prove the worktree is
clean, record its exact commit SHA, inspect the archive, and use
`EAS_NO_VCS=1` only for that invocation. Do not make no-VCS mode the default.
