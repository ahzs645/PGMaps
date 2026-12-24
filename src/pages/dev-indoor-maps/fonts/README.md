# Fonts of the overhead campus map

Close, open stand-ins for the Helvetica Neue faces UNBC sets its map in (`../overheadFaces.ts`). Helvetica Neue
itself is a bought typeface: never add a file of it here.

| File                    | From                                     | Licence                                   |
| ----------------------- | ---------------------------------------- | ----------------------------------------- |
| `black.woff`            | Aileron Black, by Sora Sagano            | CC0 1.0, `LICENSE-aileron.txt`            |
| `light-italic.woff`     | Aileron Light Italic, by Sora Sagano     | CC0 1.0, `LICENSE-aileron.txt`            |
| `bold.woff`             | TeX Gyre Heros Bold, by GUST             | GUST Font License, `LICENSE-tex-gyre.txt` |
| `condensed-bold.woff`   | TeX Gyre Heros Condensed Bold, by GUST   | GUST Font License, `LICENSE-tex-gyre.txt` |
| `condensed-italic.woff` | TeX Gyre Heros Condensed Italic, by GUST | GUST Font License, `LICENSE-tex-gyre.txt` |

They are changed from the originals, by `scripts/indoor-maps/subset-sheet-fonts.py`: cut to Latin letters, scaled so
that their capitals are as tall as Helvetica Neue's, and renamed "Campus Sheet …", as the GUST licence asks. The
unchanged fonts are at https://dotcolon.net/fonts/aileron and
https://ctan.org/tex-archive/fonts/tex-gyre.
