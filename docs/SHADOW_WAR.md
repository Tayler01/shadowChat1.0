# Shadow War

## Bannockburn, 1314

Local rebuild candidate, December 14, 2026. Release status is tracked separately.
Choose **Play → Shadow War**. The game fills the Game Room on phones and desktop.
The opening and final scenes can be skipped. Comfort motion, contrast and autoplay
preferences take precedence. The shield pair opens the armorial gallery. Tap a
card to turn it over and choose the opposing army to compare the same rank.

## Game Rules

- Lay three different cards from a private hand, one per front. Swap or lift a deployed
  card until locking. Suggest creates an editable formation. Unplayed cards remain in reserve.
- Add support and matchup effects to printed rank. The inset jewel shows the adjustment.
  The post-battle report shows final strength. A Shieldbearer can turn a narrow loss into a tie.
- Win two or three fronts for one point. Any result without a majority, including one win
  and two ties, goes to Sudden War. Each player chooses an unused card. Higher printed rank
  wins the point, equal ranks score nothing. No support or upgrades apply to the reserve.
- Refill to five, plus a card per defeated Scout. Draw before returning the current round's
  spent units to discard. Shuffle earlier discards back in when needed.
- **Solo** lets you choose Scotland or England, three opponent levels, and first to three
  or five. Each side gets the classic 20 cards plus a Herald, Falconer, Warden and Rider.
  The opponent chooses from its own hand before your order. Marshal samples plausible
  formations from a separate deck. One unfinished solo game is saved per account in the
  current tab. Only sealed orders survive leaving the board.
- From round two both solo players have one Valor charge per game, regardless of score.
  Tap Valor, then a deployed rank 1–6 for +2 on that front. A gold jewel marks it.
  Undo before locking to save the charge. The two factions have identical mechanics.
- **Online Classic** preserves the existing server contract. First seat is Scotland, second
  is England. Both use two copies of ranks 1–10 and race to five. No Valor. The server owns
  hidden orders, scoring, queue and outcomes. Once completed, a waiting challenger takes
  priority. Otherwise the host opens one rematch and the second player joins it.

## Database

Migration: `supabase/migrations/20260511213509_shadow_war_games.sql`

Follow-up fix migration:

- `supabase/migrations/20260511225157_shadow_war_fix_resolver_array_append.sql`
  fixes server resolver text-array appends and adds private player state updates
  to Supabase Realtime.
- `supabase/migrations/20260511231811_shadow_war_sudden_war_phase.sql`
  adds the player-selected Sudden War phase and reserve-card RPC.

The active round resolver also incorporates the function update in
`supabase/migrations/20260709215933_database_function_lint_cleanup.sql`.
This edition introduces no database change.

Tables:

- `game_sessions`: shared game lobby/session records.
- `shadow_war_matches`: match score, round, phase, and public state history.
- `shadow_war_player_states`: private per-player deck/hand/discard state.
- `shadow_war_moves`: hidden round placements, visible after reveal.
- `game_session_queue`: queued challengers for an active/completed session.

RPCs:

- `create_shadow_war_session`
- `join_shadow_war_session`
- `queue_shadow_war_session`
- `leave_shadow_war_queue`
- `submit_shadow_war_placement`
- `submit_shadow_war_sudden_war_card`
- `resolve_shadow_war_round`
- `rematch_shadow_war_session`
- `start_shadow_war_next_challenger`

## Security Notes

- Browser clients do not insert sessions, moves, scores, or queue transitions directly.
- Hidden moves are stored in `shadow_war_moves`; RLS only exposes a user's own move until `revealed_at` is set.
- Private hands/decks are stored in `shadow_war_player_states`; RLS exposes only the current user's row.
- Match score and winner fields are updated only through RPCs.
- Non-players can read lobby information and queue, but cannot submit active match moves.
- Realtime is enabled for `game_sessions`, `shadow_war_matches`, `shadow_war_player_states`, `shadow_war_moves`, and `game_session_queue`.

## Art, history and sound

The previous soundtrack is preserved in `source-assets/shadow-war/chronicles-of-a-hero.mp3`.
The new assets live under `public/games/shadow-war/crossing/`. The game resolves
portraits by unit and army, regardless of legacy URLs in existing hands. The same
engraved arms appear on card backs, face shields, score markers and the army selector.
All 28 unit illustrations, heraldic panels and scene paintings are original generated art.
The deck devices represent the ruling houses. Period styling, individual soldiers,
card abilities and the three fronts are artistic choices.

- [Bruce of Annandale](https://scotarmigers.org/bruce/) supplies the red saltire and
  chief on gold. The [royal arms of Scotland](https://www.royal.uk/royal-banner-royal-arms-scotland) are distinct.
- [English royal arms](https://www.heraldica.org/topics/britain/royalarm.htm) supply the
  three gold lions on red used before Edward III quartered the arms of France.
- [Historic Environment Scotland](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CBTL4) and
  [National Trust for Scotland](https://www.nts.org.uk/schools/learning-at-bannockburn/locations) inform the chronicle.
- The portraits interpret the [proposed reconstruction of Robert I](https://www.gla.ac.uk/news/archiveofnews/2016/december/headline_503481_en.html)
  and [Edward II’s Gloucester effigy](https://historicengland.org.uk/images-books/photos/item/AA80/00093).
  The historical result remains separate from how a match ends.

Three Bridges, Dawn and Ashes are original compositions rendered with FluidSynth and
[GeneralUser GS 2.0.3](https://schristiancollins.com/generaluser.php). Only recordings
are included. The SoundFont and player are not shipped. Seven additional cues use
procedural synthesis. The game uses foreground Web Audio with separate shared music
and effects preferences. Backgrounding or exiting releases the audio context.

## Local testing

Run the focused suites with `npx jest --runInBand shadowWar`, then the standard
lint, typecheck and build checks in the repository guide. Check the real Play
picker, guide, seat-specific arms, cinematic skips, optional sound, save/resume,
Valor undo, reports, reserves and rematches in WebKit and Chromium. Rotate the viewport
after selecting a unit. Verify short landscape layouts and desktop separately.

For online acceptance, exercise two independent signed-in clients on an approved test
backend, including visibility changes, reconnect after locking, and both command seats.
A third account is required for full queue handoff. Local PostgreSQL fixtures can verify
the resolver and role separation but do not establish hosted Realtime delivery.
The older visual playtest targets the previous lobby and audio controller. Do not use
its session cleanup against a live community.

## Known Follow-Ups

- The rematch host restriction is enforced in this UI. Strong cross-version deduplication
  and mutual consent would require a separate server change.
- Validate the installed PWA on physical devices and the hosted queue with approved test accounts.
