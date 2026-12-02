# Timber volume validation

The scripts behind [docs/forestry-timber-volume-validation.md](../../docs/forestry-timber-volume-validation.md):
inventory (VRI), the ESA CCI biomass scenario and LiDAR volume models against BC's own field plots,
on plots inside the province's published LiDAR forest product tiles. Research scripts, not part of
the app or CI.

Python 3 with `pyshp shapely pyproj rasterio remotezip numpy`. Set `WORK` to a working folder
(default `work/`) holding:

| Path                                                                     | What                                                                                        | From                                                                                                                                |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `faib/index/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX_*.shp` (+ parts) | LiDAR forest product tile index                                                             | `https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip` |
| `plots/np_faib_*.csv`, `plots/psp_faib_*.csv`                            | `faib_header`, `faib_sample_byvisit`, `faib_compiled_smries` for non-PSP (province) and PSP | `https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/`                                                     |
| `vexp/`                                                                  | outputs (made by the scripts)                                                               |                                                                                                                                     |

Run in order: `plots_in_tiles.py` (plots with real coordinates inside tiles that have a published
archive) → `plot_volumes.py` (each plot's visit closest to the flight, its compiled volumes) →
`csm_at_plots.py` (the 20 m canopy-structure metrics round each plot, read from the tile archives by
byte range) → `vri_cci_at_plots.py` (the VRI polygon and ESA CCI biomass under each plot, live) →
`analyse.py` and `robust.py` (the comparisons) → `tile_volume.py` (LiDAR volume GeoTIFFs for the
tiles with the most plots, for importing into `/dev/forestry/timber-volume`).

Plots with generalized coordinates (CMI, YSM, NFI) are never used: only PSP, VRI and supplementary
plots publish real ones.
