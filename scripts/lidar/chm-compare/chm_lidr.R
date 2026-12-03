# Canopy height models from one LidarBC point-cloud tile, by the standard lidR algorithms.
#
# Run on a Colab VM by `run_on_colab.sh` (never on a person's computer): the LAZ is downloaded to the
# VM, normalised once in chunks, and each CHM written as a float32 GeoTIFF in the tile's own CRS.
#
#   Rscript chm_lidr.R <tile.laz> <out_dir>
#
# Methods (lidR book, ch. 7, "Digital Surface Model and Canopy Height model"):
#   p2r_1m        highest return per 1 m cell: FAIB's provincial CHM (spec v4.0 §3.2, LAStools
#                 lasheight + lasgrid -highest, class 7 dropped, clamped below 0, above 80 m dropped)
#   p2r_050       highest return per 0.5 m cell
#   p2r_050_sub   as above, each return replaced by a 0.15 m disc (Khosravipour et al. 2014's
#                 "subcircle" trick against pits)
#   p2r_050_fill  p2r with empty cells filled by a TIN of the cell maxima
#   tin_050       Delaunay triangulation of first returns (dsmtin)
#   pitfree_050   Khosravipour et al. 2014 pit-free: TINs of first returns above 0, 2, 5, 10, 15,
#                 20, 25 and 30 m, triangles longer than 1.5 m dropped above 0 m, maximum of the layers
#   pitfree_050_sub  pit-free with a 0.15 m subcircle
#   p95_20m       95th percentile of first returns per 20 m cell, the area-based approach's height
#                 (FAIB's canopy structure metrics are 20 m)
# Spike-free (Khosravipour et al. 2016) is LAStools-only (licensed) and is not run.
#
# With CHM_REFERENCE_ONLY=1 only dtm_1m and p2r_1m are made: the reference the published maps are
# measured against (`run_maps_on_colab.sh`).

suppressPackageStartupMessages({
  library(lidR)
  library(terra)
})

args <- commandArgs(trailingOnly = TRUE)
stopifnot(length(args) == 2)
laz <- args[[1]]
out <- args[[2]]
dir.create(out, showWarnings = FALSE, recursive = TRUE)
# lidR's way to use both CPUs on a catalogue: one chunk per worker, one thread each.
future::plan(future::multisession, workers = max(1, parallel::detectCores()))
set_lidr_threads(1)

timings <- list()
timed <- function(name, expr) {
  t0 <- Sys.time()
  value <- force(expr)
  timings[[name]] <<- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  message(sprintf("%-18s %6.1f s", name, timings[[name]]))
  value
}

# A catalog processed in 200 m chunks with a 20 m buffer, so a tile of any size fits a 12 GB VM:
# pit-free with a subcircle turns every return into eight. 200 m is a multiple of 0.5, 1 and 20 m,
# so chunks join on the grids without seams.
tmp <- file.path(out, "tmp")
dir.create(tmp, showWarnings = FALSE)
# A spatial index (.lax) lets each chunk read only its own points; without it every 200 m chunk
# decompresses the whole file again (21 minutes without finishing the ground model on one tile).
timed("lax_index", rlas::writelax(laz))
ctg <- readLAScatalog(laz, progress = FALSE)
opt_filter(ctg) <- "-drop_class 7 18 -drop_withheld"
opt_chunk_size(ctg) <- 200
opt_chunk_buffer(ctg) <- 20
area <- sf::st_area(sf::st_as_sfc(sf::st_bbox(ctg)))
points <- sum(ctg$Number.of.point.records)
message(sprintf("points %d, %.1f /m² over the tile's box", points, points / as.numeric(area)))

dtm <- timed("dtm_1m", rasterize_terrain(ctg, res = 1, algorithm = tin()))
opt_output_files(ctg) <- file.path(tmp, "norm_{XLEFT}_{YBOTTOM}")
nctg <- timed("normalise", normalize_height(ctg, tin()))
opt_progress(nctg) <- FALSE
# the normalised catalogue keeps the template it was written with; canopy rasters are returned, not
# written chunk by chunk over the normalised files' names
opt_output_files(nctg) <- ""
opt_chunk_buffer(nctg) <- 20
# FAIB: drop above 80 m; below 0 is clamped on the rasters.
opt_filter(nctg) <- "-drop_z_above 80"

write <- function(r, name) {
  r <- clamp(r, lower = 0, values = TRUE)
  writeRaster(r, file.path(out, paste0(name, ".tif")), overwrite = TRUE,
              datatype = "FLT4S", gdal = c("COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES"))
}

write(dtm, "dtm_1m")
write(timed("p2r_1m", rasterize_canopy(nctg, 1, p2r())), "p2r_1m")
reference_only <- identical(Sys.getenv("CHM_REFERENCE_ONLY"), "1")
if (!reference_only) {
write(timed("p2r_050", rasterize_canopy(nctg, 0.5, p2r())), "p2r_050")
write(timed("p2r_050_sub", rasterize_canopy(nctg, 0.5, p2r(subcircle = 0.15))), "p2r_050_sub")
write(timed("p2r_050_fill", rasterize_canopy(nctg, 0.5, p2r(na.fill = tin()))), "p2r_050_fill")
write(timed("tin_050", rasterize_canopy(nctg, 0.5, dsmtin())), "tin_050")
thresholds <- c(0, 2, 5, 10, 15, 20, 25, 30)
write(timed("pitfree_050", rasterize_canopy(nctg, 0.5, pitfree(thresholds, c(0, 1.5)))), "pitfree_050")
write(timed("pitfree_050_sub",
            rasterize_canopy(nctg, 0.5, pitfree(thresholds, c(0, 1.5), subcircle = 0.15))),
      "pitfree_050_sub")
opt_filter(nctg) <- "-drop_z_above 80 -keep_first"
write(timed("p95_20m", pixel_metrics(nctg, ~quantile(Z, 0.95), 20)), "p95_20m")
}
unlink(tmp, recursive = TRUE)

info <- list(
  file = basename(laz),
  points = points,
  density = points / as.numeric(area),
  chunk_m = 200,
  reference_only = reference_only,
  crs = sf::st_crs(ctg)$wkt,
  epsg = sf::st_crs(ctg)$epsg,
  timings_s = timings,
  lidR = as.character(packageVersion("lidR"))
)
jsonlite::write_json(info, file.path(out, "lidr.json"), auto_unbox = TRUE, pretty = TRUE, digits = NA)
