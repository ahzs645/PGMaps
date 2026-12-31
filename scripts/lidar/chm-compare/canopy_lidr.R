# Canopy step only, with lidR, on points already normalised to heights above ground (round 2's
# shared input). Every product is rasterised on one template grid: origin x0, y1, so the libraries'
# rasters compare cell for cell.
#
#   Rscript canopy_lidr.R <normalised las> <out dir> <x0> <y0> <x1> <y1> <freeze distance m>
#
# Returns dropped as in every library's canopy step: noise (7), high noise (18), withheld, above 80 m.
# Heights below 0 are clamped to 0 on the rasters.
suppressPackageStartupMessages({ library(lidR); library(terra) })
a <- commandArgs(trailingOnly = TRUE)
las_path <- a[[1]]; out <- a[[2]]
b <- as.numeric(a[3:6]); freeze <- as.numeric(a[[7]])
dir.create(out, showWarnings = FALSE, recursive = TRUE)
set_lidr_threads(as.integer(Sys.getenv("CHM_THREADS", "2")))
th <- c(0, 2, 5, 10, 15, 20, 25, 30)
edge <- c(0, 1.5)

timings <- list()
t0 <- Sys.time()
las <- readLAS(las_path, filter = "-drop_class 7 18 -drop_withheld -drop_z_above 80")
timings$read <- as.numeric(difftime(Sys.time(), t0, units = "secs"))
first <- filter_first(las)
crs_wkt <- sf::st_crs(las)$wkt
template <- function(res) rast(ext(b[1], b[3], b[2], b[4]), resolution = res, crs = crs_wkt)

make <- function(name, res, alg, cloud = las) {
  t0 <- Sys.time()
  r <- rasterize_canopy(cloud, res = template(res), algorithm = alg)
  timings[[name]] <<- as.numeric(difftime(Sys.time(), t0, units = "secs"))
  r <- clamp(r, lower = 0, values = TRUE)
  writeRaster(r, file.path(out, paste0("lidr_", name, ".tif")), overwrite = TRUE, datatype = "FLT4S",
              gdal = c("COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES"))
}

make("p2r_1m", 1, p2r())
make("p2r_050", 0.5, p2r())
make("p2r_050_sub", 0.5, p2r(subcircle = 0.15))
# highest = FALSE triangulates every first return, as the other libraries do; highest = TRUE is
# lidR's default, which keeps only the highest first return per cell first
make("tin_050", 0.5, dsmtin(highest = FALSE))
make("tin_050_hi", 0.5, dsmtin(highest = TRUE))
make("pitfree_050", 0.5, pitfree(th, edge, highest = FALSE))
make("pitfree_050_hi", 0.5, pitfree(th, edge, highest = TRUE))
# spike-free on first returns, as lidR's documentation recommends
make("spikefree_050", 0.5, spikefree(freeze_distance = freeze), first)
make("lspikefree_050", 0.5, lspikefree(), first)

info <- list(engine = "lidr", version = as.character(packageVersion("lidR")), freeze_distance = freeze,
             points = npoints(las), first_returns = npoints(first), timings_s = timings)
jsonlite::write_json(info, file.path(out, "lidr.json"), auto_unbox = TRUE, pretty = TRUE, digits = NA)
