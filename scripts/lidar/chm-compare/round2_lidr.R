# lidR steps of round 2, called by round2_job.py. One script, a subcommand each:
#
#   crop <raw laz> <out laz> <x0> <y0> <x1> <y1>
#       the raw points inside a box (a .lax index is written beside the LAZ first)
#   normalise <raw laz> <out las> <x0> <y0> <x1> <y1>
#       the shared input: ground TIN heights (normalize_height(tin())) inside the box, noise, high
#       noise and withheld returns dropped. Every library's canopy step reads this file.
#   chunks <raw laz> <out dir> <x0> <y0> <x1> <y1>
#       the same box whole and as catalogues of 100 and 200 m chunks with 10, 20 and 40 m buffers,
#       and 200 m chunks shifted by 50 m: ground, then p2r and pit-free at 0.5 m on each.
#   density <raw laz> <out dir> <x0> <y0> <x1> <y1>
#       whole pulses kept at 100, 50, 25 and 10 % (seeded), each run from the ground up.
#   p2r <raw laz> <out tif>
#       raw LAZ to heights to p2r at 1 m, in memory: the matched product for timing.
#   faib <raw laz> <faib chm tif> <out dir> <x0> <y0> <x1> <y1> <epsg>
#       FAIB's method on FAIB's own grid: p2r at 1 m of the box's points moved to BC Albers.
suppressPackageStartupMessages({ library(lidR); library(terra) })
a <- commandArgs(trailingOnly = TRUE)
cmd <- a[[1]]
set_lidr_threads(as.integer(Sys.getenv("CHM_THREADS", "2")))
drop <- "-drop_class 7 18 -drop_withheld"
th <- c(0, 2, 5, 10, 15, 20, 25, 30)
edge <- c(0, 1.5)
w <- function(r, path) writeRaster(clamp(r, lower = 0, values = TRUE), path, overwrite = TRUE, datatype = "FLT4S",
                                   gdal = c("COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES"))
template <- function(b, res, crs) rast(ext(b[1], b[3], b[2], b[4]), resolution = res, crs = crs)
inside <- function(b) sprintf("-inside %f %f %f %f", b[1], b[2], b[3], b[4])

if (cmd == "crop") {
  # the raw points in a box, all classes kept (each library drops what it drops)
  b <- as.numeric(a[4:7])
  if (!file.exists(sub("\\.laz$", ".lax", a[[2]]))) rlas::writelax(a[[2]])
  writeLAS(readLAS(a[[2]], filter = inside(b)), a[[3]])
} else if (cmd == "normalise") {
  b <- as.numeric(a[4:7])
  las <- readLAS(a[[2]], filter = paste(drop, inside(b)))
  las <- normalize_height(las, tin())
  writeLAS(las, a[[3]])
} else if (cmd == "chunks") {
  out <- a[[3]]; b <- as.numeric(a[4:7]); dir.create(out, showWarnings = FALSE, recursive = TRUE)
  crs <- sf::st_crs(readLASheader(a[[2]]))$wkt
  canopy <- function(nlas, tag) {
    w(rasterize_canopy(nlas, template(b, 0.5, crs), p2r()), file.path(out, paste0(tag, "_p2r_050.tif")))
    w(rasterize_canopy(nlas, template(b, 0.5, crs), pitfree(th, edge, highest = FALSE)), file.path(out, paste0(tag, "_pitfree_050.tif")))
  }
  las <- readLAS(a[[2]], filter = paste(drop, inside(b)))
  canopy(normalize_height(las, tin()), "whole")
  # catalogues read the cropped box only, so the outer edge is the same as the whole run's
  crop <- file.path(out, "box.las"); writeLAS(las, crop); rm(las)
  ctg0 <- readLAScatalog(crop, progress = FALSE); opt_filter(ctg0) <- drop
  cases <- list(c(100, 10, 0), c(100, 20, 0), c(100, 40, 0), c(200, 10, 0), c(200, 20, 0), c(200, 40, 0), c(200, 20, 50))
  for (k in cases) {
    ctg <- ctg0
    opt_chunk_size(ctg) <- k[1]; opt_chunk_buffer(ctg) <- k[2]
    opt_chunk_alignment(ctg) <- c(b[1] + k[3], b[2] + k[3])
    tag <- sprintf("c%d_b%d_s%d", k[1], k[2], k[3])
    opt_output_files(ctg) <- file.path(out, paste0(tag, "_{ID}"))
    nctg <- normalize_height(ctg, tin())
    opt_output_files(nctg) <- ""; opt_chunk_size(nctg) <- k[1]; opt_chunk_buffer(nctg) <- k[2]
    opt_chunk_alignment(nctg) <- c(b[1] + k[3], b[2] + k[3]); opt_progress(nctg) <- FALSE
    for (prod in list(list("p2r_050", p2r()), list("pitfree_050", pitfree(th, edge, highest = FALSE)))) {
      r <- rasterize_canopy(nctg, 0.5, prod[[2]])
      w(resample(r, template(b, 0.5, crs), method = "near"), file.path(out, paste0(tag, "_", prod[[1]], ".tif")))
    }
    unlink(list.files(out, pattern = paste0("^", tag, "_[0-9]+\\.las$"), full.names = TRUE))
  }
  unlink(crop)
} else if (cmd == "density") {
  out <- a[[3]]; b <- as.numeric(a[4:7]); dir.create(out, showWarnings = FALSE, recursive = TRUE)
  las <- readLAS(a[[2]], filter = paste(drop, inside(b)))
  crs <- sf::st_crs(las)$wkt
  las <- retrieve_pulses(las)
  ids <- unique(las$pulseID)
  set.seed(42)
  rank <- setNames(sample.int(length(ids)), ids)  # one random rank per pulse: a pulse is kept or dropped whole
  stats <- list()
  for (p in c(100, 50, 25, 10)) {
    keep <- unname(rank[as.character(las$pulseID)] <= length(ids) * p / 100)
    sub <- filter_poi(add_attribute(las, keep, "keep_pulse"), keep_pulse)
    n <- normalize_height(sub, tin())
    first <- filter_first(n)
    area <- (b[3] - b[1]) * (b[4] - b[2])
    spacing <- sqrt(area / npoints(first))
    tag <- sprintf("d%03d", p)
    w(rasterize_canopy(n, template(b, 0.5, crs), p2r()), file.path(out, paste0(tag, "_p2r_050.tif")))
    w(rasterize_canopy(n, template(b, 0.5, crs), pitfree(th, edge, highest = FALSE)), file.path(out, paste0(tag, "_pitfree_050.tif")))
    w(rasterize_canopy(first, template(b, 0.5, crs), spikefree(3 * spacing)), file.path(out, paste0(tag, "_spikefree_050.tif")))
    w(rasterize_canopy(first, template(b, 0.5, crs), lspikefree()), file.path(out, paste0(tag, "_lspikefree_050.tif")))
    stats[[tag]] <- list(percent = p, points = npoints(sub), first_returns = npoints(first),
                         ground = sum(sub$Classification == 2), pulse_spacing_m = spacing, freeze_m = 3 * spacing)
  }
  jsonlite::write_json(stats, file.path(out, "density.json"), auto_unbox = TRUE, pretty = TRUE, digits = NA)
} else if (cmd == "p2r") {
  las <- readLAS(a[[2]], filter = drop)
  las <- normalize_height(las, tin())
  las <- filter_poi(las, Z <= 80)
  w(rasterize_canopy(las, 1, p2r()), a[[3]])
} else if (cmd == "faib") {
  out <- a[[4]]; b <- as.numeric(a[5:8]); dir.create(out, showWarnings = FALSE, recursive = TRUE)
  faib <- rast(a[[3]])[[2]]  # band 2 is the CHM (band 1 the bare earth)
  las <- readLAS(a[[2]], filter = paste(drop, inside(b)))
  las <- normalize_height(las, tin())
  las <- filter_poi(las, Z <= 80)
  albers <- sf::st_transform(las, sf::st_crs(as.integer(a[[9]])))
  e <- ext(project(rast(ext(b[1], b[3], b[2], b[4]), crs = sf::st_crs(las)$wkt), crs(faib)))
  grid <- crop(faib, e, snap = "in")
  w(rasterize_canopy(albers, grid, p2r()), file.path(out, "lidr_p2r_1m_albers.tif"))
  w(grid, file.path(out, "faib_chm_1m.tif"))
} else {
  stop("unknown command ", cmd)
}
