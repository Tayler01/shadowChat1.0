# App Release Popups

Shadow Chat publishes app-version notes through the `app_releases` domain instead
of Shado chat posts.

## Release Notes Source

Production deploys generate their release popup title, summary, and sections
from the pushed commit range by default. This keeps each app-update popup tied
to the actual update instead of reusing stale copy from the previous release.

If `release-notes/current.json` changes in the pushed commit range, the
publisher uses that file automatically for the production popup. This is the
normal path for launch copy that needs deliberate wording or theme-specific
presentation.

For a hand-authored release outside the normal push flow, pass an explicit notes
file:

```powershell
node scripts/publish-app-release.mjs --release-notes release-notes/current.json --netlify-json netlify-production.json
```

Manual release notes must include a title, summary, and at least one section
with concrete overview bullets. The publisher defaults to `required_restart` so
each production update uses the same overview-plus-restart popup unless a
different policy is chosen explicitly. The supported restart policies are:

- `notice_only`: show notes, no restart request. Use only when a restart prompt
  was intentionally ruled out.
- `optional_restart`: ask users on an older build if they want to restart now,
  but allow the popup to be dismissed.
- `required_restart` keeps the restart action available until the running
  bundle matches the target build. Another device's receipt does not prove
  this tab has updated.
- `critical_force_restart` adds a 15-second countdown on an older build.
  The same release can trigger at most one automatic restart per tab session.
  A cached old bundle keeps a manual retry. If session storage is unavailable,
  only the manual restart is offered.

An offline client waits for a connection. The app defers restart while a
composer has unsaved media. It records the local attempt when starting the
restart. Only the matching member and target build on the next boot can
confirm a `restarted` receipt. The write times out after three seconds and
a later release check retries a missed confirmation.

Use `critical_force_restart` only for changes that can break active old clients,
such as incompatible schema/API behavior or security-sensitive fixes.

### Recognition Sections

Manual release notes and recognition automation may include a special section
with `kind: "recognition"`. Recognition sections still need a normal `heading`
and `items` array so older clients can render them as ordinary release notes.
Newer clients render the section as a contributor credit card using the user's
avatar, banner, profile color, username, display name, submission title, and
shipped feature title from `sections[].recognition`.

The repo-local `shadowchat-recognition-update` skill publishes these rows as
`notice_only` releases and pairs them with a Shado General Chat post. That skill
also inserts enough system hypes for the post to reach hype count 5, which
activates the full featured glow.

## Deploy Flow

### Full web during the backend rollout hold

The [verified full-web job](DEPLOYMENT_GUIDE.md#github-full-web-publishing-during-the-backend-rollout-hold)
can ship a newer client without publishing a new release row. For a production
web build, Vite embeds the Git committer time only when both the build ID and
commit SHA match the full checked-out HEAD. The client skips a restart prompt
for a different build and different full commit SHA when its publication time
strictly predates that source. Reloading the new site would keep serving the
newer client.

The check uses the timestamp from the release service and the compiled source
time. The device clock, another tab's receipts and the target commit's age
play no part. A rollback published at or after that source time keeps its
restart policy. Current-build notes, notice-only announcements and recognition
remain eligible. Missing or ambiguous metadata keeps the existing restart
rules. Suppression never records a receipt or confirms a restart.

### Production deployments with release publication

The production GitHub Action stamps the Vite build with:

- `VITE_APP_BUILD_ID`
- `VITE_APP_COMMIT_SHA`
- `VITE_APP_DEPLOY_CONTEXT=production`

The workflow writes those values into `.env.production.local` before the Netlify
build, then runs `scripts/verify-app-build-metadata.mjs` against `dist`. If the
compiled app bundle is missing the build id or deploy context that controls the
popup gate, the deploy stops before publishing the release row.

After Netlify deploys successfully, the action runs:

```powershell
node scripts/publish-app-release.mjs --netlify-json netlify-production.json
```

The publisher upserts one `public.app_releases` row for the build id. If the
push includes `release-notes/current.json`, those notes are used; otherwise the
popup is generated from the pushed commit range.

After the row is written, the publisher also sends a Supabase Realtime Broadcast
on topic `app-release-updates` with event `app_release_published`. Signed-in app
sessions listen to that stable topic, refresh the visible release list
immediately, and fan the signal out to sibling tabs on the same device. The
Postgres change subscription, focus/online/page-show checks, realtime recovery
refresh, and the one-minute poll remain as fallback paths.

The app then shows the release popup to signed-in users and records per-user
state in `public.app_release_receipts`.

The isolated ShadowChat 2.0 trial must use
`VITE_APP_DEPLOY_CONTEXT=trial`. As a fail-safe for installed PWA caches and
mis-stamped preview metadata, the release gate is also disabled directly on
`shadowchat-2-0-wave-one.netlify.app` and its immutable Netlify deploy
hostnames. Full iOS builds and isolated deploy aliases under
`--shadowchat-streamlined.netlify.app` also skip production restart checks.
Production release rows target the production frontend only.

## Required Secrets

The production workflow needs these GitHub repository secrets:

- `NETLIFY_AUTH_TOKEN`
- `NETLIFY_SITE_ID`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Do not expose the service-role key through any `VITE_*` variable.

## Verification

Before shipping release-gate changes:

```powershell
npm run lint
npx tsc --noEmit -p tsconfig.app.json
npm run build
npx jest --runInBand tests/appReleases.test.ts tests/AppReleaseGate.test.tsx tests/AppReleaseDialog.test.tsx
```

For UI changes to the popup, run a preview/mobile browser check and inspect the
small-phone layout. After production deploy, run the normal production smoke.
