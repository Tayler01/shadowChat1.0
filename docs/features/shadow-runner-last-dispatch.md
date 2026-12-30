# Shadow Runner · The Last Dispatch

## Direction

Play a courier crossing a city built above the clouds. Your sister died on this road. Tonight her letter arrives, addressed to a machine. A two-knock family signal becomes the key to releasing the voices trapped inside the guards.

The first seconds must establish a place, a person and a decision. Use an in-engine title portrait, then cut between the red seal, the ward and a guard's answering heart. Keep the gold route legible through midnight, eclipse and sunrise. Each route changes the architecture and tells a new part of the same story. The final delivery lets the player decide what happens to the letter.

## Milestones and acceptance

1. Reuse Play's hosted origin, lazy Babylon engine and existing game slot. Preserve the Phaser source, save and local regression route. Check that chat never loads the new engine or art on entry.
2. Rig a Tripo courier and sentry in Blender. Build modular roads, props and a gate, author the sky mattes, score two themes with Suno and cut eight ElevenLabs cues. Verify the exported models, audio and first painted frame.
3. Build ten courses. Use swipes to move, jump and slide, tap to strike. Teach each gesture at the point of use. Optional story difficulty, keyboard parity and shared Comfort settings. Prove deterministic wins and meaningful failure, including three bosses.
4. Stage the letter in real-time closeups, city flyovers and confrontations with readable captions, skip, pause, retry and a choice at dawn. Store unlocks and best scores per account on the device. Keep existing medal calls for signed-in completions, with no backend change.
5. Inspect portrait, landscape, desktop and background return. Review screenshots, playthroughs, memory, load size and frame timings. Run the repository baseline and independent review. Treat physical iOS WebView, Safari and Android tests as distinct from local emulation. No live rollout in this task.

## Further revisions · December 16

The courier carries a Dawn Sabre. A perfect strike stores an Echo for the next hit or one missed sentry. Deliveries two and five award a Crescent Glaive and Rune Hammer. Moon Tide collects nine marks and the hammer can smash low hurdles and earn a Ward. Open Armory to inspect a locked weapon or try a different one. Previewing a weapon does not grant ownership.

Turn a horizontal swipe up or down without lifting to jump or dive. A ring closes around the guard’s heart. A perfect hit lights the weapon indicator. Each chapter has three persistent seals for arriving unhurt, gathering every mark and landing at least one perfect hit. They can be earned on separate attempts. Replaying a chapter preserves prior honors and personal bests.

A ledger, split seal, illustrated promise and three pinholes make the family code visible. Tap twice at the final guardian, or wait for Ren to finish the signal. The last choice survives an interruption and the completed journal can revisit either ending. The two illustrations are original stills. Movement in the city and character scenes uses the 3D camera and animated models.

## Free campaign · runner-freedom

All ten roads now start with manual movement. Drag to walk, run, strafe or retreat. Release to stop. Jump low barriers and slide under high beams. Close in to cut, hold Guard or tap it just before impact to parry. Move out of danger with Dodge, break shields with Heavy and spend a full charge on the equipped weapon's special. The gate waits for the last guard. How to play also offers Guided run for the earlier three-lane courses. The Arena remains available separately.

On a keyboard use WASD or the arrow keys, Space to jump, C to slide, J to cut, K for Heavy, F to guard, L to dodge and Q for Special. Switching sides mirrors the touch layout. Changing the control mode keeps chapter and armory progress.

The original Tripo and Blender cast now has separate 4096 × 4096 color maps for Ren, the sentry and the regalia shared by the three guardians. These combine the original painted bases with new surface detail. The 4K color set adds 5,652,194 bytes on demand. Lower tiers retain the embedded maps. The complete optional detail tier includes the existing cloth and street surfaces and can consume about 469 MiB for seven mipmapped RGBA textures alone. Devices reporting at least 8 GB with data saving off can start in 4K. On unclassified phones use the quality control on the title screen to opt in. Check texture recovery after a lost context.

The build packages 78 media files totaling 34,049,601 bytes, including six models, 48 spoken lines and seven optional surfaces. The Blender mailbox appears in the final delivery. The voices and score remain intact. The road mix responds to movement, guard proximity and impact timing.

## Free combat · runner-siege

Choose Arena on the title screen for an immediate fight. Select one guardian or All three. All three weapons are available for practice without changing campaign equipment or unlocks. Gauntlet carries health between fights and restores 20 percentage points per win. A loss ends the attempt.

Drag the stick to move relative to the screen. Ren turns to face his opponent. Two cuts set up a heavy finisher. Dodge across the red floor markings, or time Guard just before a blockable hit. Spend earned charge on a weapon special. The keyboard offers WASD or arrows, J for Cut, K for Heavy, L for Dodge, F for Guard and Q for Special. Switch hands or enable road buttons in the controls. Chapters 5, 9 and 10 now ask the player to break a final seal in the arena. Story mode allows skipping that fight.

The Blender revision adds animated melee rigs, articulated guardian gear, shields, three arenas and new district silhouettes. All 74 media files occupy 28,053,815 bytes across alternatives. Dialogue uses 1,186,512 bytes and surface options use 6,636,158 bytes. The other named assets share a 20.9 MB gate, including a 6.6 MB district limit and 4.25 MB per other GLB. The earlier 4K surface settings still apply.

## Cinematic refinement · runner-encore

Ren now wears a fitted mask, wirework, a hood crest and arm guards. The sentries wear visors and mechanical bezels. The wax and the guard carry the same 01. Boss panels, regalia, light colors and timed replies distinguish each guardian. The raised armor and weapons are part of the rigged GLBs and remain visible in HD. Drag in the Armory to rotate, or use its three buttons for rotation, magnification and a slow strike. The strike does not equip a locked weapon.

Collecting gold and fighting charge Shadow Rush. Tap the ready dial or press Q for four seconds at 1.35× road speed. Rush can break one matching boss seal. Land a manual hit and tap the reply cue while still in that lane for 150 points and one missing heart. A jump at its apex or a centered slide earns Flow. Four consecutive precise crossings take the bonus to 200 points. Each road supports a mid-run retry, with a new restore point for a duel. These snapshots last for the current attempt and preserve damage, marks, score, power and enemy state. Changing difficulty on a defeat screen offers a fresh start.

The title screen texture control changes the 3D surfaces independently of display resolution. The optional brocade texture stores luminance, two tangent slopes and roughness in one 4096² map. Court is 4096² and Kingsway is 2048 × 4096. The character art retains the original Tripo 2K color underneath the woven material. Vertex-colored raised trim uses direct reflections. HD uses a 2048² fabric pass unless Data Saver is on. The 4K set can occupy about 213 MiB with mipmaps before other scene resources, so the game requests it automatically only when the browser reports at least 8 GB of device memory with Data Saver off. Unknown memory uses HD by default. Selecting 4K explicitly enables the richer pack. Interrupted enhancement falls back to HD for recovery.

## Risks and recovery

GPU budgets vary. Cull distant scenery, pool repeated props, lower render scale under sustained load and suspend hidden scenes. Preserve an exit and retry if WebGL or a file fails. Voice and envelope captions carry the story when muted. New progress and old progress must never overwrite each other. Reverting the game entry restores the previous route.

## Build measurements

Vite produced 124,178,932 bytes with the original Play entry and 135,602,467 bytes with the voiced edition. Initial compressed HTML and preloads measured 289.71 KiB and 289.76 KiB respectively. The build check reserves only actual bytes for the named game files, capped at 10.3 MB for models, art and sound plus 1.55 MB for dialogue. Individual models are capped at 2.7 MB and the main audio at 4 MB. Entry, engine, JS and unrelated asset limits are unchanged.

The refinement build includes four models and six images. The model and art revision adds 3,381,968 bytes to the first edition, including two optional story illustrations. Total game media is 14,739,017 bytes. Only the shared district model has a separate 4.2 MB ceiling. The other models retain the 2.7 MB limit. The named non-dialogue files share a 13.7 MB cap. Initial HTML and preloads measured 289.75 KiB compressed.

The subsequent runner-encore art revision totals 24,754,051 bytes across all alternatives, including dialogue. The three optional 4K textures total 5,737,494 bytes. The lighter weave is 898,664 bytes. The two tiers are loaded on demand. The asset gate now budgets the four named surface files separately at 6.9 MB, the closed list of remaining non-dialogue media at 17.8 MB, the district GLB at 5.25 MB and each other GLB at 4 MB. Entry, engine and unrelated asset caps remain unchanged. The Blender recipes for these surfaces are in `world_detail.py` and `brocade.py`.

## Reproduction

From the repo root, run `npm run build` and `npx vite preview --host 127.0.0.1 --port 4174`. Open [local Play](http://127.0.0.1:4174/?view=games&localPreview=shadow-runner). The preview does not report medals. See [the testing guide](../TESTING_GUIDE.md) for the six browser profiles, campaign and alternate ending. Blender 4.5 source scripts under `scripts/runner-moonfall` describe the source model IDs. See [music and effects](../../source-assets/runner-moonfall/audio.md) and [voice takes](../../source-assets/runner-moonfall/voice.md).
