# Canopy height models with lasR (GPL-3, by lidR's author), run on the Colab VM by engines_job.py.
# The same methods as chm_lidr.R, as one lasR pipeline read once from the file:
#   ground TIN of class 2 -> heights above it -> p2r 1 m and 0.5 m, TIN of first returns, pit-free.
# lasR has no subcircle or p95 product here; it is compared on what both packages make.
#
#   Rscript engine_lasr.R <laz> <out dir>
suppressPackageStartupMessages(library(lasR))
args <- commandArgs(trailingOnly = TRUE)
laz <- args[[1]]
out <- args[[2]]
dir.create(out, showWarnings = FALSE, recursive = TRUE)
work <- file.path(out, "lasr_work")
dir.create(work, showWarnings = FALSE)

# lasR 0.22 filters are conditions, all of which must hold; LAStools-style flags such as "-keep_first"
# are accepted silently and keep every point (see canopy_lasr.R)
keep <- drop_z_above(80)
read <- reader(filter = c(drop_class(c(7, 18)), "Withheld == 0"))
ground <- triangulate(filter = keep_ground())
norm <- transform_with(ground)
p1 <- rasterize(1, "max", filter = keep, ofile = file.path(work, "p2r_1m.tif"))
p05 <- rasterize(0.5, "max", filter = keep, ofile = file.path(work, "p2r_050.tif"))
first <- triangulate(filter = c(keep_first(), keep))
tin <- rasterize(0.5, first, ofile = file.path(work, "tin_050.tif"))
pipeline <- read + ground + norm + p1 + p05 + first + tin
for (th in c(0, 2, 5, 10, 15, 20, 25, 30)) {
  layer <- triangulate(max_edge = if (th == 0) 0 else 1.5, filter = if (th == 0) c(keep_first(), keep) else c(keep_first(), keep, keep_z_above(th)))
  pipeline <- pipeline + layer + rasterize(0.5, layer, ofile = file.path(work, sprintf("pf_%02d.tif", th)))
}
took <- system.time(exec(pipeline, on = laz, ncores = 2, progress = FALSE))[["elapsed"]]
info <- list(engine = "lasr", version = as.character(packageVersion("lasR")), timings_s = list(total = round(took, 2)))
jsonlite::write_json(info, file.path(out, "lasr.json"), auto_unbox = TRUE, pretty = TRUE)
cat(jsonlite::toJSON(info, auto_unbox = TRUE), "\n")
