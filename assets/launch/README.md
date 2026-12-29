# Launch sounds

All files are mono MP3. Times are seconds from the start of the decoded file.

| File | Length | Bitrate | What it is | Source and license |
|---|---|---|---|---|
| `countdown.mp3` | 12.60 s | 96 kbps | "Ten, nine, eight, seven, six, five, four, main engine start, two, one, zero. Liftoff." | AI voice, made for this game |
| `t-minus.mp3` | 0.99 s | 96 kbps | "T minus", the lead-in to `countdown.mp3` | AI voice, made for this game |
| `booster-returning.mp3` | 2.27 s | 96 kbps | "Booster is on its way home." | AI voice, made for this game |
| `landing-burn.mp3` | 1.34 s | 96 kbps | "Landing burn." | AI voice, made for this game |
| `booster-caught.mp3` | 3.40 s | 96 kbps | "Booster is in the arms. Welcome back." | AI voice, made for this game |
| `launch-rumble.mp3` | 40.00 s | 128 kbps | Real rocket launch heard at Cape Canaveral | felix.blume, CC0 1.0 |
| `countdown-nasa.mp3` | 14.2 s | 128 kbps | Real STS-135 launch commentary, T minus 10 through liftoff | NASA |

## Count times

`countdown.mp3` is built for playback to start at T-10.15 s. Measured on the
finished MP3 as the moment each word rises above -26 dB of the loudest point:

| Word | Target | Measured |
|---|---|---|
| ten | 0.15 | 0.16 |
| nine | 1.15 | 1.18 |
| eight | 2.15 | 2.15 |
| seven | 3.15 | 3.18 |
| six | 4.15 | 4.19 |
| five | 5.15 | 5.17 |
| four | 6.15 | 6.23 |
| main engine start | 7.15 | 7.18 |
| two | 8.15 | 8.16 |
| one | 9.15 | 9.20 |
| zero | 10.15 | 10.17 |
| liftoff | 11.15 | 11.17 |

"T minus" cannot fit in the 0.15 s before "ten", so it is a separate file. To
use it, start `t-minus.mp3` 0.99 s before `countdown.mp3` (T-11.14 s).

`countdown-nasa.mp3` is a live call, not an even one-second count. Approximate
times, read from the waveform and a transcript (about 0.1 s either way, less
certain where engine noise covers the voice): T minus 0.6, ten 1.2, nine 1.9,
eight 2.7, seven 3.7, six 4.6, five 5.1, "all three engines up and burning" 6.1,
two 9.9, one 10.7, zero 11.6, liftoff 12.3 to 13.2. Edited for the game: the line at 6.1 about
the shuttle's three engines is replaced with the recording's own background hiss, because
this rocket has 33, and the clip fades out after "liftoff".

## Sources and credits

- **Voice clips:** AI-generated with OpenAI text to speech (`gpt-4o-mini-tts`,
  stock voice `ash`), not a real person. Words were cut apart and placed on a
  one-second grid, "main engine start" was sped up slightly to fit its second,
  then everything got a radio band-pass (about 300 to 3300 Hz), light
  compression and faint hiss.
- **`launch-rumble.mp3`:** "Rocket Launch Rumble at Canaveral" by felix.blume,
  <https://freesound.org/people/felix.blume/sounds/613855/>, CC0 1.0. Credit is
  not required. Made from the site's public high-quality MP3 preview, because
  the original needs a login. This is 0:13 to 0:53, the loudest 40 seconds, with
  a 1.5 s fade in and a 4 s fade out.
- **`countdown-nasa.mp3`:** "STS-135" launch ringtone from
  <https://www.nasa.gov/historical-sounds/>
  (`590318main_ringtone_135_launch.mp3`). Credit: NASA. NASA audio is generally
  not under copyright in the United States. NASA asks to be acknowledged as the
  source, and its material must not suggest that NASA endorses anything. It
  includes a real commentator's voice, so ask before any commercial use:
  <https://www.nasa.gov/nasa-brand-center/images-and-media/>.

`cloud.webp` is made separately by `tools/render-launch-cloud.py`.
