# Sound effects

Original creator: **Kenney**, Interface Sounds 1.0 (2020-02-11).

- Original pack: https://kenney.nl/assets/interface-sounds
- WAV distribution: https://github.com/Calinou/kenney-interface-sounds
- Verified source revision: `4596a49eaf5a533948d49a47467f606bcdea70ff`
- Licence: **CC0 1.0 Universal**, https://creativecommons.org/publicdomain/zero/1.0/
- The original pack's licence is included as `KENNEY-LICENSE.txt`.

Files are existing nonmusical sound effects, copied without altering their audio content:

| Local file | Original file | Use |
| --- | --- | --- |
| click.wav | click_001.wav | Buttons |
| countdown.wav | select_002.wav | Starting-light countdown |
| go.wav | confirmation_001.wav | Lights out / personal-best notification |
| finish.wav | confirmation_003.wav | Chequered flag |
| impact.wav | drop_004.wav | Barrier impact cue |

These five CC0 files are played with volume changes only.

Continuous engine, exhaust, wind and tyre-friction effects are original nonmusical
Web Audio synthesis in `src/audio.ts`. They use turbulent noise and mechanical
combustion pulses with speed-dependent playback, filtering and gain; they are not
recordings of an actual Formula 1 engine. No music is included.
