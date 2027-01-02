# Texture attributions

- `bloom-camp.webp` is an original texture atlas generated with OpenAI ImageGen
  for the Desert Bloom campsite. The aluminum, walnut, striped canvas, radio
  dial and cooler enamel share a single WebP texture.

- `particles/` — Seven particle sprites (billowy smoke puffs `smoke_04/07/08`,
  star sparkles `star_06/09`, crackle branch `spark_04`, anamorphic flare
  `flare_01`) from the [Kenney Particle Pack](https://kenney.nl/assets/particle-pack)
  by Kenney Vleugels, **CC0** (see `particles/LICENSE.txt`). Composited into a
  single sprite atlas at load time by `src/particles.js`; the burst flash
  sprites use `flare_01` directly.

- `milkyway_gaia_4k.jpg` — Real all-sky image of the night sky in galactic
  coordinates (equirectangular), assembled from ESA Gaia EDR3 measurements of
  ~1.8 billion stars. Credit: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO
  (acknowledgement: A. Moitinho). Obtained via the MIT-licensed
  [mw_plot](https://pypi.org/project/mw-plot/) package
  (`MW_edgeon_edr3_unannotate.jpg`), then background-pedestal subtracted
  (−16/255, gamma 1.18) so dark sky composites to black under additive
  blending, and downscaled from 6500x3250 to 4096x2048 for web delivery.

- `moon_2k.jpg` — Full-color mosaic of the lunar near side, imaged by NASA's
  Lunar Reconnaissance Orbiter (NASA imagery, public domain). Obtained via the
  MIT-licensed [CoryG89/MoonDemo](https://github.com/CoryG89/MoonDemo)
  repository (`img/maps/moon.jpg`) and downscaled from 4096x2048 to 2048x1024
  for web delivery.

- `title.webp` and `title-portrait.webp` are first-frame renders of the game
  for landscape and portrait screens. They appear only during startup while
  WebGL loads. The live title, water and fireworks use the same scene as play.
  The Milky Way and lunar imagery visible in game captures are credited above.

- `echo-arch.webp` contains an original sandstone and mesa atlas generated
  for this project with OpenAI ImageGen. The arch wraps around a 3D mesh in
  `src/echo-shore.js`. The lake samples the same texture for its reflection.
- `pinaleno.webp` and the skyline in `src/echo-shore.js` are stylized
  derivatives of [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
  on AWS, accessed December 31, 2026. The relief uses a local elevation
  profile looking east from the Aravaipa Valley in Arizona. The scene
  exaggerates elevation and brings the dome forward. No reference photographs
  are included in the game.
- `limb.webp` is an original Earth panorama made with OpenAI ImageGen for
  Stardust 07. The 2172 × 724 source was compressed to WebP using FFmpeg.
  The game wraps it around the flight deck as the climb clears the desert.
  The cabin, wing, instruments, stars and payloads are rendered separately.
