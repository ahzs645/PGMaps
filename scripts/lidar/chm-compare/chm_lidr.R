# Canopy height models from one LidarBC point-cloud tile, by the standard lidR algorithms.
#
# Run on a Colab VM by `run_on_colab.sh` (never on a person's computer): the LAZ is downloaded to the
# VM, normalised once, and each CHM written as a float32 GeoTIFF in the tile's own CRS.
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

suppressPackageStartupMessages({
  library(lidR)
  library(terra)
})

args <- commandArgs(trailingOnly = TRUE)
stopifnot(length(args) == 2)
laz <- args[[1]]
out <- args[[2]]
dir.create(out, showWarnings = FALSE, recursive = TRUE)
set_lidr_threads(0)

timings <- list()
timed <- function(name, expr) {
  t0 <- Sys.time()
  value <- force(expr)
  timings[[name]] <<- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  message(sprintf("%-18s %6.1f s", name, timings[[name]]))
  value
}

las <- timed("read", readLAS(laz, filter = "-drop_class 7 18 -drop_withheld"))
if (is.empty(las)) stop("no points after dropping noise")
message(sprintf("points %d, density %.1f /m², ground %d", npoints(las), density(las), sum(las$Classification == 2L)))

dtm <- timed("dtm_1m", rasterize_terrain(las, res = 1, algorithm = tin()))
nlas <- timed("normalise", normalize_height(las, tin()))
# FAIB: clamp below 0, drop above 80 m.
nlas <- filter_poi(nlas, Z <= 80)
nlas$Z[nlas$Z < 0] <- 0

write <- function(r, name) {
  r <- clamp(r, lower = 0, values = TRUE)
  writeRaster(r, file.path(out, paste0(name, ".tif")), overwrite = TRUE,
              datatype = "FLT4S", gdal = c("COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES"))
}

write(dtm, "dtm_1m")
write(timed("p2r_1m", rasterize_canopy(nlas, 1, p2r())), "p2r_1m")
write(timed("p2r_050", rasterize_canopy(nlas, 0.5, p2r())), "p2r_050")
write(timed("p2r_050_sub", rasterize_canopy(nlas, 0.5, p2r(subcircle = 0.15))), "p2r_050_sub")
write(timed("p2r_050_fill", rasterize_canopy(nlas, 0.5, p2r(na.fill = tin()))), "p2r_050_fill")
write(timed("tin_050", rasterize_canopy(nlas, 0.5, dsmtin())), "tin_050")
thresholds <- c(0, 2, 5, 10, 15, 20, 25, 30)
write(timed("pitfree_050", rasterize_canopy(nlas, 0.5, pitfree(thresholds, c(0, 1.5)))), "pitfree_050")
write(timed("pitfree_050_sub",
            rasterize_canopy(nlas, 0.5, pitfree(thresholds, c(0, 1.5), subcircle = 0.15))),
      "pitfree_050_sub")
first <- filter_first(nlas)
write(timed("p95_20m", pixel_metrics(first, ~quantile(Z, 0.95), 20)), "p95_20m")

info <- list(
  file = basename(laz),
  points = npoints(las),
  density = density(las),
  crs = sf::st_crs(las)$wkt,
  epsg = sf::st_crs(las)$epsg,
  timings_s = timings,
  lidR = as.character(packageVersion("lidR"))
)
jsonlite::write_json(info, file.path(out, "lidr.json"), auto_unbox = TRUE, pretty = TRUE, digits = NA)
