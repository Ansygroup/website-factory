# Site fonts (self-hosted)

Almarai and IBM Plex Sans Arabic, both SIL Open Font License 1.1, subset by script, served from the
built site so a generated page makes no third-party request and gets the same Arabic on every device.

`fonts.css` is copied into every build at `assets/fonts.css` and linked from each page by both
renderers (`services/site-renderer/render.js` and `services/style-packs/render.js`). The gate check
`type.declared_fonts` fails a build whose CSS names a family it does not ship, which is how the demo
once shipped a stylesheet asking for IBM Plex Sans Arabic while loading nothing.

Licence texts: `LICENSE-Almarai.txt`, `LICENSE-IBMPlexSansArabic.txt` (OFL 1.1, copied verbatim from
the @fontsource packages).
