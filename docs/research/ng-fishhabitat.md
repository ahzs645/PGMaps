# New Graph Environment fish-habitat tools: what PGMaps can do in the browser

20 December 2026. Research for PGMaps' crossing tooling: which of New Graph Environment's repositories (and
bcfishpass, which most of them build on) hold methods PGMaps can run client-side, what was built, and how it was
tested. Repositories were cloned with `--depth 1` and read only; none of their code was run.

## Built

**Upstream fish habitat** at `/dev/forestry/fish-habitat` (card on `/dev/forestry`), and an **Upstream habitat**
read in the road designer's stream panel (`CrossingEvidence`, after Fish access).

- Click a stream: the point is snapped to the Freshwater Atlas (`fwa_indexpoint`), the network above it traced
  (`fwa_upstreamtrace`), its watershed read (`fwa_watershedatmeasure`), and bcfishpass's pieces of those streams read
  (`bcfishpass.streams_vw`, 150 ids a request, 4 at a time), all from the public FWA API
  (features.hillcrestgeo.ca, `Access-Control-Allow-Origin: *`). `src/lib/watershed/upstreamHabitatService.ts`.
- Summed as bcfishpass's `crossings_vw` reports a crossing (`src/lib/watershed/upstreamHabitat.ts`): network and
  stream km (edge types 1000, 1100, 2000, 2300), the part below the next human-made barrier, slope classes, the
  barriers above, and per species (bt, ch, cm, co, pk, sk, st, wct) reachable, spawning, rearing and spawning-or-
  rearing km, all and below the next barrier. The piece the point falls in is cut at it (length pro rata, line from
  the point). The network is drawn coloured by the chosen species' habitat.
- **Sub-basins** (breaks' method, `src/lib/watershed/subbasins.ts`): each point added as a break point keeps its
  watershed; the watersheds are sorted largest first and each loses every smaller one it meets
  (`polygon-clipping`, geodesic areas by `@turf/area`). Download as GeoJSON (Download and Save as).
- **Fish passage score** (`src/lib/watershed/pscisScore.ts`, port of fpr): the province's Phase 1 score from
  diameter, length, embedment, outlet drop, slope and channel width, the result (passable / potential / barrier) and
  fpr's first replacement suggestion and span.

Files: `src/lib/watershed/{pscisScore,upstreamHabitat,upstreamHabitatService,subbasins}.ts` (DOM-free, in the core
type check), `src/components/watershed/UpstreamHabitatTable.tsx` (shared by both pages),
`src/pages/dev-fish-habitat/*`, `src/pages/dev-forestry-roads/UpstreamHabitatPanel.tsx` and
`state/upstreamHabitat.ts`. Provenance and licences: `src/lib/watershed/NOTICE-NEWGRAPH.md`.

## Tests

- `pscisScore.test.ts`: 101 assessments drawn across the score range from the Fraser 2025 report's
  `bcfishpass.sqlite` (`pscis_assessment_svw`, fixture 6 KB): every final score and result, and over 400 published
  component scores, reproduced. With the whole file (`PGMAPS_FRASER_2025_BCFISHPASS_SQLITE=…`, not committed): 1,086 of
  1,086 with the province's rule for a missing measurement, 916 with fpr's. **Finding:** the province scores a missing
  measurement at the moderate band (SWR 3, embedment 5, drop 5, slope 5, length 0); fpr scores it 0. fpr's own tests
  of the fix size are reproduced (spans corrected: fill 4 m gives 18 m).
- `upstreamHabitat.test.ts`: the live answers above crossings 196332 and 126158 (fixtures without geometry, 7 and 15
  KB) reproduce the report's `bcfishpass_crossings_vw` figures to their printed precision: 196332 total 6.1 km, stream
  5.93, below barriers 4.65 / 4.62, slope classes, 5 barriers upstream, bt rearing 2.774; 126158 total 20.07, bt
  11.74, co spawning 3.176 and rearing 3.956, ch rearing 1.523. One difference: 126158's stream km below barriers is
  8.536 against the printed 8.53 (6 m).
- `upstreamHabitatService.test.ts` (fake fetcher), `subbasins.test.ts` (nested squares tile the largest),
  `habitatLayers.test.ts`, `PassageScoreSection.test.tsx` (the form scores 29 · Barrier for a known case).
- Playwright, live API, dev server: see the screenshots listed in the hand-back; the page read crossing 196332's
  stream (the click snapped to 1,224 m on blue line 356211029, a little above the crossing: 6.00 km against the
  crossing's 6.1) in 7-21 s on a cold dev server.

## Per repository

| Repository | Licence | Language | What it does | Client-side? | Outcome |
| --- | --- | --- | --- | --- | --- |
| fpr | MIT | R | Field data QA and reporting for fish passage; the PSCIS score and fix size | Yes: pure arithmetic | Ported (`pscisScore.ts`) |
| fresh | MIT | R + SQL on fwapg | Segments the FWA network at barriers, walks it, classifies habitat; `frs_watershed_split` | The walks are what the FWA API's functions already serve; the split is geometry | Split re-written (`subbasins.ts`); walks via the API |
| breaks | MIT | R Shiny | Click streams, snap, delineate, sub-basins by subtraction | Yes | Built as the page's sub-basins |
| link | MIT (+ bcfishpass's Apache-2.0 configs) | R | Builds and tests intrinsic habitat models; ships bcfishpass's threshold CSVs | Yes: thresholds on gradient, width, MAD | Not built (idea 1) |
| knowledge | MIT | R | Tests habitat definitions against FISS fish records | Needs the observations in bulk | Not built (idea 4) |
| peek | MIT | R | Occupancy and removal estimates from detection records | Small maths, but no PGMaps data to feed it | Not built (idea 5) |
| fissr_explore | CC0 | R bookdown | Electrofishing sites' gradient and width by species, to set bcfishpass parameters | Analysis, not a tool | Read for context |
| restoration_framework | MIT | R Markdown | Memos and a planning knowledge base | No method | Nothing to build |
| fish_passage_fraser_2025_reporting | CC0 | R bookdown | The 2025 Fraser report and its data (`bcfishpass.sqlite`, crossings parquet) | Data source | Test fixtures and reference figures |
| fish_passage_peace_2022_webmap | none found | HTML/JS | A MapLibre map of bcfishpass tables | PGMaps already maps these | Only its README and page read; no code used |
| bcfishpass (smnorris) | Apache-2.0 code, ODbL data | SQL/Python | The provincial connectivity and habitat model | Its published flags are read live | Metric definitions followed; no code copied |

## Ideas not built, best first

1. **Re-run bcfishpass's thresholds in the browser** (link's `parameters_habitat_thresholds.csv`): classify spawning
   and rearing from the trace's gradient, channel width and MAD, so a user can change a threshold and see the km move,
   and score streams bcfishpass doesn't model. Measure agreement with the published flags first.
2. **Score a planned culvert** in the road designer: the culvert editor already has length, diameter, inverts and
   embedment, so `scorePassage` can screen a design before it is built (fpr's rules as a design check).
3. **Rescore PSCIS crossings** in block planning's crossing evidence with the province's rule, flagging records whose
   published result disagrees with their measurements.
4. **knowledge-style checks**: compare a habitat model's reach with FISS observations above a point.
5. **peek's removal estimate** (multi-pass electrofishing depletion) as a small field calculator.
6. Lake and wetland hectares upstream (bcfishpass reports them; needs a waterbody read).

## Open questions

- The public FWA API is a volunteer-run service; the page bounds every read (45 s, 24 MB, 6,000 features) and names
  its failures, but a large river is out of reach (choose a point further up).
- **The API's cache drops the CORS header.** `fwa_watershedatmeasure` answered a browser with no
  `Access-Control-Allow-Origin` for a URL first fetched without an `Origin` (by curl, during this research): nginx
  served the cached copy (`X-Proxy-Cache: HIT`) without the header, so the browser read failed ("Failed to fetch")
  while curl got a 200. The page then shows the network and says the watershed failed. Any non-browser client
  fetching the same URL (with `client=pgmaps`) can do this to PGMaps' users for the cache's lifetime; scripts should
  use another `client` value, and the API's maintainer could add `Vary: Origin` or always send the header.
- fwapg may return the watershed of the whole FWA segment above the point rather than one cut at it: on South Yuzkli
  Creek the polygon's outlet is the segment's top, ~700 m above the click, so its area leaves out that stretch's
  catchment. The page frames both; the network and habitat are cut at the point.
- Near a confluence the watershed may also take in the neighbouring stem's basin (not checked further). On the
  Willow River crossing 126158 (December 2026 screenshots), a break point 70 m up tributary blue line 356315458 got a
  745 ha watershed holding only 1.58 km of stream, which leaves the crossing's own sub-basin at 132 ha of 10.4 km².
  Is that fwapg's fundamental watershed at the mouth, or a refine step? It needs a look at `fwa_watershedatmeasure`
  near confluences before sub-basin areas there are trusted.
- Fixed since: a neighbour that only shares a border with a watershed no longer counts as "above" it (a sliver of
  float noise had to clear 1 m², now 1 % of the smaller watershed), and the road designer reads a two-vertex stream at
  its segment's middle rather than its upstream end (where the trace found nothing).
- Which bcfishpass model version the API serves is not reported with the answer; the fixtures pin what it served on
  20 December 2026 (the report's parquet is model version 122).
