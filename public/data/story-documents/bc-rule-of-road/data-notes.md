# BC rule-of-road story: data notes

## What this map can establish

This is an explanatory, land-only historical reconstruction. The two district
polygons retain the exact coordinates in the user-supplied v0.1 GIS package.
The map places Prince George in District 2, and Vancouver and Victoria in
District 1. Modern illustrative city points do not locate historical streets.

The boundaries are **provisional**, including all six numbered segments. Valid
polygon topology does not establish historical positional accuracy. Do not use
these lines for parcel-level conclusions or classify places close to the line.
The assumed offshore closure selects land; it defines no marine jurisdiction.

## Corrected changeover date

The 1920 Act originally gave District 1 a default date of December 31, 1921.
That provision was replaced by section 3 of the **Highway Act Amendment Act,
1921 (Second Session), chapter 18**, assented to on December 3, 1921. It set
District 1's change to **6 a.m. on January 1, 1922**. This is a statutory
amendment, not merely a distinction between a legal and a practical date.

- [1920 Act, section 3, printed page 212](https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/2090836532#page=2)
- [1921 amendment, section 3, printed page 70](https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/981092018#page=2)

`valid_from` and `valid_to_exclusive` describe the story's split-rule display
interval, not the formal creation or abolition of districts. The end is
`1922-01-01T06:00:00`, local civil time as stated by the Act; no UTC offset is
asserted. District 2's statutory right-hand rule begins July 15, 1920. The
statute states no hour for that date. The story describes the prescribed rules,
not proof that every traveller followed them.

## How each segment was approximated

| Segment | Legal feature | Geometry supplied in v0.1 |
| --- | --- | --- |
| 1 | Railway Belt eastern boundary | Direct link between nominal township corners |
| 2 | Eastern edges of Townships 2–5, Range 26 W6 | Approximate six-mile survey grid |
| 3 | North edge of Township 5 to Fraser west bank | Nominal township latitude |
| 4 | Fraser River west bank | Generalized modern river centreline proxy; not the historical west bank |
| 5 | Northern edges of Township 14, Ranges 27–29 | Nominal township latitude and range offsets |
| 6 | Southern Lillooet and Prince Rupert provincial electoral boundaries | Interpretation of the historical map; includes an assumed offshore extension |

The upstream reconstruction used generalized Basemap/GSHHS coastlines and a
modern river proxy. Original Railway Belt surveys, surveyed township corners,
the historical Fraser west bank and the correct period provincial electoral
boundaries remain to be reconstructed. Its point checks excluded a Prince
Rupert marker lying off the generalized coast; this story excludes that marker
and the boundary-sensitive Hope and Lytton markers instead of implying their
classification is settled by these polygons.

## Artwork and derived drawings

The 1920 and 1921 poster SVGs are the **PofBC vector reconstructions**, copied
without modification from commit `04220a6d48957e96cee33f06f6227a8a09ae824f`.
They are not original scans. Their smaller lettering uses documented substitute
typefaces. The current arms are PofBC's hatched line reconstruction of the
pre-1987 arms, a modern redraw made in 2026. PofBC identifies an AI-generated
picture as its main visual reference; it is not the original notices' engraving.
The SVG files retain their original descriptive metadata. Content-derived
filenames ensure that browsers request the refreshed artwork after an update.

- [Current PofBC notice and artwork notes](https://github.com/ahzs645/PofBC/blob/04220a6d48957e96cee33f06f6227a8a09ae824f/src/posters/rule-of-road/posters.js)
- [Hatched line arms source](https://github.com/ahzs645/PofBC/blob/1dfae957ee7e8534b9651c85d864b28d94ead59c/research/identity/arms-variants-2026-11-14/reference/reconstruction-hatched-line.svg)

The cover, boundary diagram and six selected-segment maps are new vector drawings from the supplied
coordinates. Their display projection is spherical Web Mercator, matching the
web map; no distance, area or surveyed accuracy is inferred from them. The
road-direction diagrams are explicitly illustrative.

## Regeneration

Run `python scripts/prepare-bc-rule-of-road-assets.py` from the PGMaps checkout
to regenerate the anchors, derived SVGs, notes and provenance from the committed
corrected GeoJSON. Add `--fetch-posters` only when restoring the two poster files;
the download is pinned to the commit above. Initial ingestion accepts
`--source-dir /path/to/bc-traffic-districts-1920`; source byte and coordinate
hashes are kept in `provenance.json`.
