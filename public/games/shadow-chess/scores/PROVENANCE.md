# Shadow Chess music

These six original compositions were written for Shadow Chess and rendered locally. The melodies, harmonies and percussion parts were composed note by note. All instruments and room responses were synthesized for this project. No external recordings, samples, instrument libraries, voice models or music services contributed audio to these files.

## Music for play

| File | Title | Tempo and meter | Duration |
| --- | --- | --- | --- |
| `epic.mp3` | The Banners of Dawn | 96 BPM, 4/4 | 100 s |
| `relaxed.mp3` | The Orchard Door | 72 BPM, 3/4 | 100 s |
| `battle.mp3` | The Red Bridge | 128 BPM, 4/4 | 90 s |
| `melancholy.mp3` | Where the Snow Remembers | 80 BPM, 4/4 | 96 s |

The first score pairs calls from two brass sections with a wordless choir. The second trades the melody between a lute and a flute. The third sets bowed strings against hide drums, with a passage in which five strokes fall across four beats. The fourth follows a solo viol, answered by a single high flute.

Each score loops on an exact bar boundary. Notes and stone chamber reflections that extend past the last bar continue into the first. The arrangement and level changes run through the entire piece.

## Music for the ending

| File | Title | Tempo and meter | Duration |
| --- | --- | --- | --- |
| `victory.mp3` | The Crown | 75 BPM, 3/4 | 9 s |
| `defeat.mp3` | The Empty Chair | 75 BPM, 3/4 | 9 s |

Both cues mark the opening, the second bar at 2.4 seconds and the third at 4.8 seconds. At 6.4 seconds the fanfare resolves into a peal of three bells, or the lament settles on an open fifth. The final reverberation fades from 8.55 to 9 seconds.

## Production

The local Python renderer used NumPy and SciPy for synthesis and signal processing. Plucked strings use paired courses, damped partials and wood resonances. The bowed, wind and brass parts use evolving harmonic profiles with independent variations in pitch, pressure and articulation. The choir uses vowel resonances. The drums and bells use damped modes. A synthesized stereo impulse response supplies early reflections and a diffuse tail.

The masters were encoded locally with FFmpeg and libmp3lame. Only the rendered stereo MP3 audio at 48 kHz is used in the game. The existing opening film, hearth and earlier score are separate recordings with their own credits.
