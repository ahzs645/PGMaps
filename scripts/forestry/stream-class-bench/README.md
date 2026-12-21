# Stream-class bench

Scores published ways of suggesting an FPPR riparian class from desk data against crew widths and fish records round
Prince George. Results and the review of methods: [`docs/research/stream-class-methods-2026-12-17.md`](../../../docs/research/stream-class-methods-2026-12-17.md).

Python 3 with NumPy, plus `curl` and `unzip`. No GDAL: the province's GeoPackage is read as SQLite, attributes only.
Every download and result goes in `$SCLASS_WORK`, a scratch folder outside the repo (about 7.5 GB with the
GeoPackage). Nothing downloaded is committed.

```bash
export SCLASS_WORK=/path/to/scratch
B=scripts/forestry/stream-class-bench
python3 $B/fetch_truth.py        # FISS sample sites, fish observations, PSCIS (measured fields only)
python3 $B/access_model.py       # the province's access model: barriers, PSCIS positions (3.1 GB download)
python3 $B/snap.py data/fiss_sites.json snap/fiss.json CHANNEL_WIDTH
python3 $B/snap.py data/fiss_sites.json snap/fiss_all.json
python3 $B/snap.py data/fish_obs.json snap/obs.json
python3 $B/fwa_segments.py       # FWA attributes for the PSCIS crossings' segments
python3 $B/width_eval.py         # modelled width vs crew widths -> results/width.json
python3 $B/fish_eval.py          # fish-stream rules vs fish records -> results/fish.json
node $B/browser_check.mjs 300 4  # the designer's width module in headless Chromium -> results/browser.txt
python3 $B/model_contents.py     # the model's columns and each piece's place and bytes -> model/contents.json
python3 $B/density_map.py        # heat maps of where the bytes are -> results/density.png
python3 $B/compact_model.py      # smaller versions, read back and measured -> compact/, results/compact.json
```

The last three need NumPy, Matplotlib, PyArrow and zstandard (`pip install numpy matplotlib pyarrow zstandard` in a
virtual environment).

`browser_check.mjs` bundles `src/pages/dev-forestry-roads/modelledWidthService.ts` with esbuild, serves it from
localhost and runs it in Chromium through the repository's Playwright. Set `PLAYWRIGHT_CHROMIUM` to a browser binary
when that Playwright has no browser of its own.

- `common.py`: the test area, API addresses and helpers.
- `snap.py`: nearest FWA segment within 60 m through the public FWA API (`features.hillcrestgeo.ca/fwa`), six
  requests at a time. The sample sites take a few minutes; the fish observations about ten.
- `width_eval.py`: bcfishpass's width formula (recovered from its modelled segments), the same form refitted with
  watershed groups held out, area alone, and the median by stream order. Each is scored by ratio and by FPPR class.
- `fish_eval.py`: the FPPR's 20 % presumption, gradient barriers at 15–30 %, falls and subsurface flow,
  bcfishpass's step that clears barriers below fish records (two-fold), and the province's salmon access.

Data licences: the FWA API's channel widths come from bcfishpass (ODbL: "Contains information from BCFISHPASS, which
is made available here under the Open Database License (ODbL)"). The access model and DataBC layers are under the
Open Government Licence – British Columbia.
