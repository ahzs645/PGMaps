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
