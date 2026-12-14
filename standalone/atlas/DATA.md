# Prince George data

The demo uses the [Statistics Canada 2021 Census of Population](https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/index.cfm?Lang=E)
for Prince George, British Columbia, census subdivision 5953023. PGMaps
adapts census variables and boundaries through its pinned bcdatamapper
snapshot. The 135 unique dissemination areas contain 76,708 residents in
total. Income is for 2020, in Canadian dollars. Spatial labels are approximate
navigation targets. A value represents the dissemination area at the marker.

The City of Prince George supplies the road centre lines. The view shows
classes 2–4 for orientation. It uses a local projection and rounded coordinates
for display. The colours on each map use independent limits to keep typical
differences visible. The marker readout retains values beyond those limits.

## How the indicators are made

The adapter in `scripts/build-census.ts` defines 40 fields across Income,
People, Households, Education, Work and Travel. Each definition records a
stable ID, title, topic, description, colour range, census vector number and
either a unit or a denominator vector. Expand a map to see the source numbers.
For example, CA21 906 is median household income and CA21 5847 / 5817 is
the share of residents aged 15 or older in private households with at least
a bachelor's degree.

The adapter joins source columns to polygon IDs, never by row position.
Direct measures retain their published values. Derived percentages divide
the two indicated counts, multiply by 100 and round to one decimal place.
Statistics Canada applies random rounding and suppresses some figures.
A missing input, zero denominator or numerator above the denominator gives
N/A. The four areas without household income estimates remain unavailable.
A measured zero stays zero. Commuting mode and duration concern employed
people aged 15 or older with a usual workplace or no fixed workplace.

## Rebuild in PGMaps

The revision of bcdatamapper used here is
`66522323c565833cb1ec00ee51b5bbaab347d0e1`. The adapter reads files below
`vendor/bcdatamapper/datascrapers/`.

- `census/output/prince_george_da.geo.json` contains the boundaries and IDs.
- `census/output/variables/catalog.json` and `census/output/variables/da/*.json` contain the definitions and values.
- `citypg/output/roads.geojson` supplies road lines.

At the PGMaps root, run `npm run projects:linked`. This writes the compressed
web data under `public/data/linked-maps/` and the Expo snapshot under
`standalone/atlas/src/`. Both files are generated locally and ignored by Git.
The separate Atlanta demo has its own source notes in [ATLANTA.md](ATLANTA.md).
