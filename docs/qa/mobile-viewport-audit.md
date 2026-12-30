# Mobile Viewport Audit

## December 30, 2026 · Mobile web and internal iPhone 48

- Keep the history control in the composer so it cannot cover the final line
  of a message. Check keyboard compression, live sends and scroll while reading.
- Test the heart and its adjacent count independently on a photo, a narrow
  pin and a story cover. Confirm the list stays above a parent dialog, scrolls
  inside the safe area and closes without dismissing the underlying viewer.
- Inspect 320px portrait and 568×320 landscape with enlarged type. The compact
  Checkers fallback must remain actionable. Runner controls, pause and exit
  must stay clear of the movement and attack targets.
- With an editor open, verify copy and selection inside the field. Outside an
  editor, hold medals and text, including in modal and fullscreen surfaces.

## December 22, 2026 · Combined mobile candidate

- At 390 × 844, the synthetic software keyboard reduced WebKit's viewport to 502 px.
  The ten-line caret initially sat below the visible field. After correction it scrolled
  to 198 of 198 px. At 320 px and 130% text it reached 468 of 468 px. Short keyboard
  layout retained 100 px of DM context, up from 51 px.
- Check the 47 px top and 34 px bottom simulated insets and the 130% text setting.
  Exercise all nine themes, solid backgrounds and high visibility. Check the secondary
  navigation group, Play return focus, DM panes, public policy Back and login recovery.
- Regress Catch Up with a short drag, full-width swipe, reversal, vertical scroll,
  delayed or failed write, unavailable canvas and Comfort reduced motion. Review a
  mid-exit frame for actual visible grains, as well as the settled list.

## December 14, 2026 · Shadow Chess menu

Check 390 × 844 portrait followed by 844 × 390 and 667 × 320 landscape.
Keep the exit, Skip, game choices and selected camera legible. Confirm
that Settings returns to the menu and that both 3D cameras are reachable
after toggling 2D during a game.

## December 13, 2026 · Shadow Chess

For the landscape Game Room, check the portrait prompt, the move ribbon,
the last ranks and the Skip button. Watch the destination square as the
full-width battle returns to the playable board. Repeat with a quick reply
and with reduced motion.

## October 5 Checkers fullscreen and camera follow-up

The fullscreen element now remains mounted across mode selection, solo and
multiplayer, with scoped exit/orientation cleanup. Chromium and WebKit verify
the landscape solo layout at 667x320 and 130% text without page overflow.
Camera drag keeps its inverted direction with quicker response. Physical
Android fullscreen and iPhone camera feel remain acceptance checks.

## September 30 keyboard gesture and bottom-scroll follow-up

Repeated identical viewport snapshots no longer rewrite CSS or dispatch layout
notifications. A bounded non-passive Send-side touch fence owns dismissal; native
pull-to-refresh is disabled. Scroll/data ownership now changes synchronously so
realtime window replacement cannot interrupt a micro-swipe. Delayed layout
corrections stay off during active gesture/momentum. See
[build 17 evidence](../features/mobile-stability-build17-2026-09-30.md); physical
PWA/TestFlight keyboard animation remains a device acceptance item.

## September 30 inline media composer

Media thumbnails now live inside the neutral entry container. No visible image/video
filename or size row appears underneath. Focus ownership belongs to the container,
with shared Comfort widths and forced-color visibility retained; the former inner
yellow rectangle is removed. The keyboard chevron is beside the attachment control
in a compact 64px pair, with 32px-wide by 48px-high targets when focused. Final mobile
Chromium/WebKit checks passed containment, placement and focus rules. Actual native
keyboard height and toolbar removal remain physical iOS 27 checks; see the
[follow-up report](../features/composer-media-followup-2026-09-30.md).

## September 30 chat smoothness checkpoint

Initial message positioning now uses the actual readable area: DM targets clear
the floating controls, and mobile composer overlap is excluded from read-cursor
sampling. First presentation waits for the restored row instead of briefly
showing a latest-page or thread-root frame. Saved message offsets remain stable.
Pins discussion viewport/read-position checks passed Android Chromium, iPhone
WebKit and desktop. See the [implementation record](../features/chat-smoothness-implementation-2026-09-30.md)
for final General/DM/thread results and release identity. Physical keyboard,
installed-PWA and OS notification checks remain with Tayler (RD-037–RD-039).

## Documentation Status - July 10, 2026

This audit separates previously verified mobile artifacts from the deployed
July 10 Release A. Keep older artifact paths as historical evidence; deployment
and Expo checks do not replace fresh viewport/physical-device proof.

Last updated: 2026-07-13

## July 13 Wave Three ShadowPin Feed Modes Checkpoint

The Connections feed, empty states, Theater, and comments passed authenticated
Pixel Chromium and iPhone WebKit proof on immutable deploy
`6a5575bcbc2a1131aab40695` and the stable isolated URL. Measured feed surfaces
remained within `412x839` and `390x664` visual viewports with no page/feed/
Theater/comments horizontal overflow. Touch mode switching, engagement,
Browser Back, and relationship teardown/recovery also passed with clean
runtime diagnostics and zero scoped data residue.

This remains automated browser evidence. Physical installed-PWA safe areas,
browser chrome, touch feel, resume behavior, and hardware keyboard animation
remain part of Tayler's final phone acceptance.

## July 13 Wave Three Connections Checkpoint

The phone-first Connections bottom sheet passed repeat authenticated Pixel
Chromium and iPhone WebKit proof against immutable deploy
`6a556190a9c126b4758b29f1`. Its measured surfaces remained inside the visual
viewport (`412x839` and `390x664`) with no page or sheet horizontal overflow.
The exact route, Back/Escape dismissal, nested public-profile focus, focus
restoration, realtime request state, and existing-DM independence also passed.

This is automated browser evidence, not a physical installed-PWA claim. The
stable isolated test URL still needs Tayler's iPhone and Android touch, safe-
area, keyboard, browser-chrome, and resume acceptance before Wave Three is
eligible to merge.

## July 10 Release A Checkpoint

Release A includes service-worker update handling, accessible dialogs and
message actions, bounded DM history, notification controls, personal blocking,
global search, and ShadowPin social surfaces. Those changes still require a
fresh `qa:mobile-pwa` artifact plus installed iPhone and Android validation.

The independent native workspace now targets Expo 57 / React Native 0.86 and
passed its local clean-install, audit, lint, TypeScript, Expo Doctor, and static-
export checks. That evidence does not validate this web/PWA viewport contract.

Historical Boards/News/Art Board rows and screenshots below describe earlier QA
coverage. Those surfaces are currently paused and omitted from the default
production build; routine mobile smoke should verify their absence rather than
re-enable them.

ShadowChat defaults to phone-first design and testing. Unless a task explicitly
states otherwise, viewport decisions should be judged against iPhone/WebKit and
Android/Chromium phone profiles before desktop convenience.

## Viewport Meta Status

- `index.html` sets `width=device-width, initial-scale=1.0` and does not disable
  user zoom.
- iOS Home Screen meta tags are present:
  - `apple-mobile-web-app-capable=yes`
  - `apple-mobile-web-app-status-bar-style=black-translucent`
  - `apple-mobile-web-app-title=ShadowChat`
- Pinch zoom remains available for accessibility.

## Manifest And Service Worker Status

- `public/manifest.webmanifest` uses `display: standalone`, `start_url: /`, and
  app icons without forcing an orientation lock.
- `src/main.tsx` registers the push service worker through `registerPushServiceWorker`.
- `public/sw.js` handles static asset caching, notifications, app badges, and notification click routing.

## Safe-Area Handling

- Shared mobile navigation owns the bottom safe-area spacer and home-indicator buffer, including the embedded nav inside chat, DM, and board footers.
- Chat, DM, and board scroll containers pad bottom content by safe area plus measured mobile footer height.
- Toast top positioning uses `env(safe-area-inset-top)` plus visual viewport offset CSS variables.
- Latest automated screenshots show composers clearing the footer and bottom edge across iPhone small, iPhone large, Android medium, and Android small profiles.

## Root/HTML/Body Height Strategy

- `html`, `body`, and `#root` use `height: 100vh` with `100dvh` support when available.
- Mobile `.app-viewport` uses `--shadowchat-app-height`, falling back to `--shadowchat-visual-viewport-height` and `100dvh`.
- `src/lib/mobileViewport.ts` centralizes the visual viewport and keyboard inset calculations.

## App Shell Height Strategy

- `src/App.tsx` listens to `visualViewport`, resize, orientation, focus, and pageshow events.
- `computeMobileViewportState` derives stable app height, visual viewport height, keyboard inset, scroll keyboard inset, and toast top variables.
- iOS keeps a stable app height during keyboard compression while moving fixed footers by keyboard inset.

## Scroll Container Strategy

- General Chat: `MessageList` owns the scroll container and pads for the mobile chat footer.
- DMs: `DirectMessagesView` owns the thread scroll container and pads for the mobile chat footer.
- Boards: `BoardChat` owns the board chat scroll container and pads for the mobile chat footer.
- Shadow Checkers: Android keyboard focus collapses the game header, player row,
  and board chrome so the match chat composer remains in the compressed viewport.
- Shadow Pin category images use deterministic responsive masonry columns on mobile; avoid CSS multi-column masonry because Android Chromium can collapse it to one visible column, and avoid row-locked grids because mixed image heights create gaps instead of the intended packed stagger.
- Settings/profile screens use internal vertical overflow and bottom safe-area padding.

## Composer Positioning Strategy

- Shared chat and DM composers render in `MobileChatFooter` on mobile.
- Board chat composer also renders in `MobileChatFooter` for active chat boards.
- `MobileChatFooter` measures its height with `ResizeObserver` and writes `--shadowchat-mobile-chat-footer-height`.
- The mobile QA harness validates focused and compressed-viewport composer states for chat, DMs, and board chat.

## Modal Positioning Strategy

- Header popovers on phone-sized viewports should prefer fixed, centered placement below the safe-area/header band instead of absolute anchoring to small header pills.
- Keyboard-adjacent bottom sheets should size from `--shadowchat-visual-viewport-height`, `--shadowchat-mobile-chat-footer-height`, `--shadowchat-keyboard-inset`, and safe-area/header clearance so focused fields do not drift into the app header.
- GIF and full emoji pickers use body-level full-screen portals on phone-sized viewports. Keep their search fields focusable on open and keep the background opaque so compressed-keyboard states do not reveal the chat thread behind them.
- Quick reaction rails and chat/DM image previews use body-level fixed portals with viewport-aware placement so grouped messages, scroll containers, and mobile chrome cannot paint above them.
- Feedback and install guide modals use fixed overlays, viewport max heights, and internal overflow.
- Public profile uses a centered fixed overlay with max height and internal scroll.
- Feedback modal coverage passed on all automated mobile profiles.
- Admin-only feedback review modals were not part of this user-flow audit and should be covered separately with an admin account.

## DM Header And Panel Notes

- The DM list panel no longer uses full-panel horizontal entrance motion on mobile, avoiding transient clipping on route entry and return-to-list.
- The DM mobile masthead now constrains the logo/title group below 380px and keeps the new-conversation plus button inside the viewport.

## QA Harness Status

- `scripts/mobile-pwa-visual-qa.mjs` runs production-preview mobile visual checks without adding a new Playwright framework.
- It writes screenshots, console logs, network failures, and `summary.json` under `output/playwright/<run-name>/`.
- Current passing artifact set: `output/playwright/mobile-header-media-pins-headed-20260517c/` with 100 passed checks across iPhone/WebKit and Android/Chromium profiles.
- Current headed smoke artifact set: `output/playwright/mobile-shell-headed-smoke-20260517g/` with `auth`, `dm`, and `mobile-dm-back` passed.
- Latest targeted regression artifacts for weather, GIF picker keyboard compression, picker portals, image modal centering, and Android Shadow Pin masonry: `output/playwright/mobile-fixes-targeted/` plus `output/playwright/mobile-picker-masonry-weather-share-final/`.

## Known Real-Device Risks

- Playwright can simulate mobile viewports and WebKit/Chromium engines, but it cannot fully reproduce installed Home Screen browser chrome, native keyboard animation, or iOS standalone status-bar behavior.
- The mobile QA harness uses viewport compression after composer focus as the closest repeatable keyboard simulation.
- Dense secondary controls, especially reaction chips and reply links, are documented as warnings and should be comfort-checked by hand.
- Final production confidence still needs at least one real iPhone Home Screen install and one Android Home Screen install.
- Do not create a production ShadowPin post merely for mobile smoke. New pins
  fan out notifications and web push to eligible members; use staged/existing
  content unless a controlled real post is explicitly approved.

November 1, 2026: Will & Kirk scheduled-cover lock/countdown, release date and
SVG picker badge fit phone/desktop frames with no horizontal overflow; header
remains 64px plus safe area. Screenshots reviewed from
`output/playwright/will-kirk/scheduled-visual/`. Physical PWA checks are pending.
