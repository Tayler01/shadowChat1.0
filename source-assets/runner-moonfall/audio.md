# Shadow Runner audio

The eleven MP3s in `public/runner-moonfall/audio/` total 3,931,067 bytes. Only the score loops. All effects are single events.

## Score

Suno v6.1 generated two instrumental takes of *The Last Dispatch* in the Shadow Runner workspace on 2026-12-16. Both came from one creation request. The original WAVs are stereo, 48 kHz. The score follows a four-note music-box motif into a clockwork orchestral chase. The finale layers a distinct electronic pulse under the strings.

| Clip | Length | Source ID | Approximate source in/out points (seconds) |
| --- | ---: | --- | --- |
| `title.mp3` | 41.706 s | `7e70dba6-53bd-442c-ab0f-b8bbd35ed4fb` | 0.158–29.814 and 52.520–64.570 |
| `run.mp3` | 94.114 s | `7e70dba6-53bd-442c-ab0f-b8bbd35ed4fb` | 29.814–52.513, 80.495–124.015 and 127.515–155.410 |
| `finale.mp3` | 103.800 s | `e27815fa-5948-4d49-b1a4-d4b15562af55` | 24.790–93.615 and 111.135–146.110 |

The edits use pre-roll across phrase boundaries, equal-power crossfades, a 37 Hz high-pass filter, and a quiet loop crossing. Each track was encoded at 44.1 kHz, 128 kb/s stereo. Prefer gapless playback from a decoded buffer when available.

## Effects

ElevenLabs generated four takes per cue with `eleven_text_to_sound_v2`, grouped in flow `PirmNA83pKomrztDGzPu`. The final cues layer edited takes with band limiting, pitch shifts and short tails. Each is 44.1 kHz, 96 kb/s mono.

| Clip | Length | Layers | ElevenLabs generation IDs |
| --- | ---: | --- | --- |
| `jump.mp3` | 0.465 s | Boot, cloth and a rising pulse | `WD1MdvCqYWOxNUiJ8D7A`, `eO9koxieIuDBMjFgDASY`, `VR4Oc1vlKgEpKsloMkQh`, `FWI0rwvNWEKhJdxEC0b0` |
| `slide.mp3` | 0.594 s | Two stone scrapes and a heel tap | `zNXObbbS1s3selbeh4Xr`, `eO9koxieIuDBMjFgDASY`, `xOSvUEWTzUuJjdGDBVq4` |
| `strike.mp3` | 0.580 s | Crescent rush and a sharply ringing edge | `VR4Oc1vlKgEpKsloMkQh`, `VOj5W85bYaxugtoV28ub`, `QQ1TTXyFN6qjEpseYD0W` |
| `hit.mp3` | 0.570 s | Brass, gears and a low impact | `12X1ekh6n2ImirenER82`, `AiRmZUdqmx3RKx5WDkxK`, `izqoPB8K06KD6snYxkmn` |
| `hurt.mp3` | 0.470 s | Damped armor and a stone accent | `uLIeHIYL6RS4t1bQbniQ`, `a5mJpvJibvll7307FnNl`, `GLBgmafs8Wd7gW93Vtpf` |
| `mark.mp3` | 0.405 s | Two soft, upward chiming pitches | `C6KyzWOTpk6wm9S1bBvq`, `TV0gD5LVCk2k284jcyze` |
| `gate.mp3` | 1.910 s | Chain release, low rumble and falling gears | `Q9nL5GPPAzRHuDsZSBau`, `hFzyIgwMhsejLpbmroa8`, `uxV3v2iQiwNvwRBZ2He7`, `AiRmZUdqmx3RKx5WDkxK` |
| `win.mp3` | 2.310 s | Seal opening and a four-note chime | `FWI0rwvNWEKhJdxEC0b0`, `2OwnXVqOzR3gIhXLfFLp`, `TV0gD5LVCk2k284jcyze` |

## Verification

The source takes, loop joins and a simulated game mix were auditioned. The 11 files decoded in Chromium 149 through Web Audio and advanced through muted HTML audio playback in WebKit 26.5 on Windows. These checks used local HTTP and Pixel 7 and iPhone 14 browser profiles. WebKit reported up to 76 ms of extra MP3 time and lacked Web Audio on this host. Check first-touch playback, pause, resume, mix and loop boundaries on a physical iPhone in the app.
