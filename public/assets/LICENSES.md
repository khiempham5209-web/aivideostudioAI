# Built-in sticker/SFX pack — sources & licenses

Bundled with the app so a project always has a few usable overlays and sound
effects with no copyright risk on TikTok/Shopee. Keep this file in sync with
any sticker/SFX added later.

## Stickers (`assets/stickers/*.png`)
Source: [Twemoji](https://github.com/twitter/twemoji) by Twitter, Inc.
License: **CC-BY 4.0** — attribution required.
Attribution: "Graphics by Twemoji."

20 files, 72×72px PNG, downloaded 2026-11-14:
fire, laugh, wow, eyes, heart, thumbsup, check, cross, party, money, cart,
star, pin, love_eyes, clap, point_right, warning, 100, thinking, cry.

## SFX (`assets/sfx/*.mp3`)
Source: **self-generated** with ffmpeg (`sine`/`anoisesrc` synthetic tones),
2026-11-14 — not derived from any recording, so no license/attribution
applies.

6 files: ding, pop, whoosh, error, success, click.

## Shapes and extra SFX
`stickers/shape-*.png` (16 files) and swoosh, riser, boom, shutter, coin, typing,
beep, heartbeat, sparkle, drum, countdown, glitch (12 mp3).
Source: **self-generated** by `scripts/make-library-assets.py`, 2026-12-19 — no
outside material, no license/attribution applies.

## Library of 2026-12-19: animated stickers, labels, drawings, SFX, music
`stickers/g-*.gif`, `label-*.png`, `num-*.png`, `draw-*.png`, all other
`sfx/*.mp3` not named above, and the 12 songs in `music/`.
Source: **self-generated** by `scripts/make-library-extra.py` (drawn and
synthesised from code, 2026-12-19). No samples, recordings or outside artwork,
so no license/attribution applies. `sfx/*-2.mp3` are louder copies of ding, pop,
whoosh, error, success and click (the old files stay for old projects).

## Story picture styles of 2026-12-26
`styles/*.webp`: small previews for Settings. **Self-generated** on the owner's PC
with the Z-Image Turbo model (Apache 2.0); `chi-pha-mau` tinted with FLUX.2 Klein 4B
(Apache 2.0). No outside artwork.

## Voice samples of 2026-12-27
`voice-langs/*.mp3`: one English sentence per voice for "Nghe thử". **Self-generated**
machine voices, made on the owner's PC with Supertonic (model under OpenRAIL-M).

## Adding more later
- Any new Twemoji file: same CC-BY 4.0 terms, no extra step needed.
- A different source (Kenney.nl SFX/music, Pixabay, OpenMoji, GIPHY/Tenor):
  add its own license line here before shipping it. The file name must be plain
  (a-z, 0-9, - and _) and the item listed in `public/assets/timeline-more.js`.
