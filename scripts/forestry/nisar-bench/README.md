# NISAR L-band bench

Tests what NISAR's free L-band products show for road planning near Prince George. Results:
`docs/research/nisar-l-band-2026-12-17.md`.

Python 3 with `h5py numpy scipy rasterio pyproj shapely requests`. Downloads need an Earthdata Login token. Send it as
`Authorization: Bearer <token>` to `nisar.asf.earthdatacloud.nasa.gov`; `rangefile.py` uses whatever the session's
proxy adds. Nothing here downloads a whole granule. `rangefile.py` reads only the HDF5 chunks a box needs, by HTTP
range requests: about 150 MB per interferogram (of 2.5 GB) and about 900 MB per backscatter date over the frame's
cutblocks.

Keep the working folder (`WORK` below) outside the repository: it holds downloaded data.

## Steps

1. List the granules in `gunw_list.txt` and `gcov_list.txt`, one line per granule. Search CMR for each
   collection over the box: `NISAR_L2_GUNW_V1`, `NISAR_L2_GUNW_PROVISIONAL_V1`, `NISAR_L2_GCOV_V1` and
   `NISAR_L2_GCOV_PROVISIONAL_V1`, with `bounding_box=-123,53.75,-122.5,54.1` on
   `https://cmr.earthdata.nasa.gov/search/granules.umm_json`. A GUNW line is the track and direction (`028D`), the two
   dates, more fields and the `.h5` URL last. A GCOV line is the track and direction, the date, the product counter
   and the URL.
2. `python3 fetch_truth.py WORK`: terrain mapping (bioterrain process codes), FWA wetlands, consolidated cutblocks
   since 2015, and tenure cutblocks with disturbance dates.
3. `python3 worldcover.py WORK/lc/wc20.npy 20` and `python3 dem.py WORK/lc/dem80.npz 80`: WorldCover 2021 and
   Copernicus 30 m on the box's grids.
4. `python3 truth80.py WORK`: the mass-movement and gully polygons on the 80 m grid.
5. `python3 extract_gunw.py gunw_list.txt 028D WORK/stack028D`, and the same for `149A`: cut the box out of each
   interferogram. It waits 3 minutes and retries when ASF's egress answers 502, which it did for minutes at a time.
6. `NISAR_WORK=WORK python3 stack2.py WORK/stack028D 20261002`: the cumulative displacement over the snow-free
   chain. Each pair has a ramp and a height term removed (the troposphere's layering reached ±50 mm per km of
   relief), and the result is taken as a local anomaly against its 2 km median.
7. `python3 eval_motion.py WORK WORK/stack028D_cum_20261002.npz` compares the anomaly with the terrain classes.
   `python3 compare_tracks.py WORK desc.npz asc.npz` compares it with wetlands and harvest, checks how well the two
   passes agree, and gives the detection limit for slide-sized patches.
8. `python3 gcov_blocks.py gcov_list.txt 028D WORK/truth/ften_wide.json WORK/gcov028D.json` measures HV and HH
   backscatter inside each cutblock and in a forest ring 100-300 m round it, date by date. Then
   `python3 gcov_eval.py WORK/gcov028D.json 2` scores the clearing detection at a 2 dB drop.

The box is UTM 10N 485-545 km E, 5950-6005 km N (Prince George). It is set in `extract_gunw.py`, `stack2.py`,
`worldcover.py` and `dem.py`.
