# Console fonts (self-hosted)

Two typefaces, both under the SIL Open Font License 1.1, subset to Latin and served from this
directory. Nothing here is fetched from a third-party origin at runtime: the console page must not
make a request the visitor did not ask for, and `security.third_party_origins` now fails any page
that does.

| file | family | axis / weight | source package | sha256 |
| --- | --- | --- | --- | --- |
| inter-latin-wght-normal.woff2 | Inter | wght 100–900, latin subset | @fontsource-variable/inter 5.3.0 (rsms/inter) | 3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62 |
| ibm-plex-mono-latin-400-normal.woff2 | IBM Plex Mono | 400, latin subset | @fontsource/ibm-plex-mono 5.3.0 (IBM/plex) | 08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7 |
| ibm-plex-mono-latin-600-normal.woff2 | IBM Plex Mono | 600, latin subset | @fontsource/ibm-plex-mono 5.3.0 (IBM/plex) | 0d1f0b8d0722224e32e9f28261bdc86c79115be73444ae5eceb73976a1bcdf83 |
| ibm-plex-sans-arabic-arabic-400-normal.woff2 | IBM Plex Sans Arabic | 400, arabic subset | @fontsource/ibm-plex-sans-arabic 5.3.0 (IBM/plex) | 6010e7fd0dce5d527583951750728cbe3c895efbd16aa0f809ab8c824878c9d8 |
| ibm-plex-sans-arabic-arabic-600-normal.woff2 | IBM Plex Sans Arabic | 600, arabic subset | @fontsource/ibm-plex-sans-arabic 5.3.0 (IBM/plex) | 16734a5adb27b0f363e566cbbeacec480da0dc0baa19c8f0053251c2e2bc0eac |

Licence texts are beside them: `LICENSE-Inter.txt`, `LICENSE-IBMPlexMono.txt`,
`LICENSE-IBMPlexSansArabic.txt` (OFL 1.1, copied verbatim from the packages).

The Arabic face is not optional decoration. Inter and Plex Mono carry no Arabic glyphs, so before
this the Arabic headline fell to whatever the reader's device picked, and on a device with DejaVu
first in its stack the lam-alef word broke into two pieces ("قهوة لا ب"). Naming a face we ship
makes the Arabic the same everywhere, which is the point of a console used as proof of quality.

The font files are copied here rather than loaded from `node_modules` so the exported console is
self-contained: `apps/console` is copied verbatim into `dist` by `npm run export`.
