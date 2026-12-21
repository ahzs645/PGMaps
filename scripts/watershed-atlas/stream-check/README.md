# Repeat the stream and road checks

Run from the PGMaps root with Node dependencies and the Python [requirements](../requirements.txt). Pick a scratch folder outside the checkout for public source data. These manual research downloads are separate from deployed scraper data. No application edit triggers a download.

```bash
work=$(mktemp -d)
out=tmp/streams
tools=scripts/watershed-atlas/stream-check
mkdir -p "$out"
python "$tools/prepare.py" "$work"
python "$tools/structures.py" "$work"
node --import tsx "$tools/bench.ts" "$work" "$out"
node --import tsx "$tools/sections.ts" "$work" "$out"
node --import tsx "$tools/validation.ts" "$work" "$out"
node --import tsx "$tools/trial.ts" "$work" "$out"
python "$tools/summary.py" "$out"
npx playwright test tests/e2e/forestry-road-stream-screen.spec.ts --workers=1
```

See the [method, limits and results](../../../docs/forestry-road-design/stream-screening.md). Open `Prince-George.road.json` in Road design and inspect Compare. The three alternatives, pipe dimensions and prices are hypothetical. The project uses 1 m ground and only one mapped reach. It cannot establish completeness, suitability, constructability or a budget. The structure without a diameter deliberately has no width score.

- DataBC WFS supplies FISS stream sample sites and PSCIS assessments in the longitude/latitude rectangle from −124, 53.3 to −121.5, 54.6. The LiDARBC public tile index supplies the most recent elevation tile at each bin centre. Of the 26 most populated bins with positive widths, 21 had coverage. The bin size is 1/40° by 1/80°. No site is counted twice. Downloads are cached in the scratch folder. Inspect errors and the resulting tile list before comparing runs. The trial requires tile `093g049_4_4_4` and segment `700824445`.
- [FWA API](https://features.hillcrestgeo.ca/fwa/) line geometry and upstream attributes supply the nearest segment within 60 m. Remove all served channel widths first. The largest contributing cell within 30 m supplies the alternative area. No prediction uses the crew measurement. The section check centres on the mapped line nearest the sample, with zero upstream offset. All records including unmatched sites stay in the outputs.
- For an optional private report comparison, give `consultants.py` text restricted to the rows of the Blackwater Table 8-6, the atlas Parsnip CSV and the scratch folder as three arguments before running `validation.ts`. This compares instream area divided by length to a conditional class, and downstream reach width divided by barrel diameter to a printed ratio. Both are consistency checks using proxies. Keep private extracts outside Git.
- The input services can change. See `sites.csv`, `sections.csv`, `comparison.csv`, `psc-pipes.csv` and `passage.csv` for the denominators, exclusions and raw discrepancies. The script uses no fish detections to assign absence.

Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL). Contains information licensed under the Open Government Licence – British Columbia.

## Time the candidate stream extraction

After `prepare.py`, use its cached 1 m UTM zone 10 GeoTIFFs. The script reports per-tile times for one process. It never starts a cloud job. See the [BC workload and assumptions](../../../docs/research/stream-lidar-runtime.md) and the [measured timings](throughput.csv).

```bash
node --import tsx "$tools/throughput.ts" "$work" 1 > "$out/one-threshold.json"
node --import tsx "$tools/throughput.ts" "$work" 0.5 1 2 5 > "$out/four-thresholds.json"
```

## Repeat the boundary test on five pairs

See [Connected drainage and stream evidence](../../../docs/research/stream-planning/connected-drainage.md) for the decision guide. The [eight input sheets](seam-inputs.csv) are a subset of the timing sample. This standalone check uses only Node dependencies, curl and sha256sum on Linux. Use an empty scratch directory or the existing `prepare.py` cache. The hashes identify the tested GeoTIFFs even if the public index changes.

```bash
set -eo pipefail
tools=scripts/watershed-atlas/stream-check
work=$(mktemp -d)
tail -n +2 "$tools/seam-inputs.csv" | while IFS=, read -r tile year sha url; do
  file="$work/$tile.tif"
  if [ ! -f "$file" ]; then curl -fsSL --retry 2 "$url" -o "$file"; fi
  printf '%s  %s\n' "$sha" "$file" | sha256sum --check
done
node --import tsx "$tools/seams.ts" "$work" > "$work/seams.csv"
diff -u "$tools/seams.csv" "$work/seams.csv"
```

Each row in [seams.csv](seams.csv) scores two disjoint cores at the indicated padding per side. Pair totals include sheets used in more than one pair. Group by padding before adding counts. All areas use the same 1 m grid and include the contributing cell. The split is through the middle of the joined raster along its longer dimension. It tests a processing boundary, which can differ from a file edge.

- `valid` counts evaluated cells. `reference_limited` counts those with an edge or gap upstream in the joined run. `reference_ge_1ha` counts those receiving at least 10,000 m² in that run.
- `omitted` and `added` measure membership changes relative to the joined run. Divide their sum by `reference_ge_1ha + added` for disagreement over the union. `flips_without_local_flag` counts membership changes where the separate run raised no upstream edge warning.
- `area_changed` counts any difference in contributing area. The final distance subset counts cell centres strictly more than 100 m from the split.
- `replay_transfers` counts cross-split D8 edges with fixed joined directions. Count it once per pair. The script asserts equality of contributing area at every valid cell, visits every valid cell, and checks the outlet sum against total valid area. It performs the replay in memory. No inter-worker or independent depression handling is tested by that assertion.

## Publish the guide in Stream evidence

Edit the [Markdown guide](../../../docs/research/stream-planning/connected-drainage.md). Each second-level heading starts a page. From the repository root, use Pandoc 3 and the project's Playwright Chromium to refresh the PDF. To use a system Chromium, set `PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH`. Check the printed tables and links. The guide keeps web citations clickable and the Markdown holds the repository links.

```bash
node scripts/watershed-atlas/stream-check/print-guide.mjs
npx playwright test tests/e2e/forestry-road-stream-examples.spec.ts --workers=1
```

The [blank field log](../../../src/pages/dev-streams/reports/Stream-field-log.csv) records evidence for a visit in long form. Keep original records and photos separately. Enter one visit per row with ISO dates, positive widths in metres and raw bankfull measurements separated by spaces. For fish-stream and community watershed decisions use the [assessment values](../../../docs/forestry-road-design/stream-screening.md). Leave missing measurements blank. Keep sensitive field data outside Git.
