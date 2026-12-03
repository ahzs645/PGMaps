# Canopy step only, with lasR, on round 2's shared normalised points (see canopy_lidr.R).
#
#   Rscript canopy_lasr.R <normalised las> <out dir> <freeze distance m>
#
# lasR chooses its own grid origin; finish_canopy() in canopy_job.py puts the rasters on the shared
# grid and records the origin lasR chose. Each product is its own pipeline so it is timed alone.
suppressPackageStartupMessages(library(lasR))
a <- commandArgs(trailingOnly = TRUE)
f <- a[[1]]; out <- a[[2]]; freeze <- as.numeric(a[[3]])
work <- file.path(out, "lasr_work")
dir.create(work, showWarnings = FALSE, recursive = TRUE)
ncores <- as.integer(Sys.getenv("CHM_THREADS", "2"))
drop <- "-drop_class 7 18 -drop_withheld -drop_z_above 80"
first <- paste(drop, "-keep_first")
timings <- list()

run <- function(name, pipeline) {
  t <- system.time(exec(reader(filter = drop) + pipeline, on = f, ncores = ncores, progress = FALSE))
  timings[[name]] <<- t[["elapsed"]]
}
p <- function(name) file.path(work, paste0(name, ".tif"))

run("p2r_1m", rasterize(1, "max", ofile = p("p2r_1m")))
run("p2r_050", rasterize(0.5, "max", ofile = p("p2r_050")))
tin <- triangulate(filter = first)
run("tin_050", tin + rasterize(0.5, tin, ofile = p("tin_050")))
layers <- NULL
for (th in c(0, 2, 5, 10, 15, 20, 25, 30)) {
  tri <- triangulate(max_edge = if (th == 0) 0 else 1.5,
                     filter = paste(first, if (th == 0) "" else sprintf("-keep_z_above %s", th)))
  stage <- tri + rasterize(0.5, tri, ofile = p(sprintf("pf_%02d", th)))
  layers <- if (is.null(layers)) stage else layers + stage
}
run("pitfree_050_layers", layers)
run("spikefree_050", spikefree(0.5, freeze_distance = freeze, filter = first, ofile = p("spikefree_050")))
# freeze_distance = 0 is lasR's locally adaptive spike-free (Fischer et al. 2024)
run("lspikefree_050", spikefree(0.5, freeze_distance = 0, filter = first, ofile = p("lspikefree_050")))

info <- list(engine = "lasr", version = as.character(packageVersion("lasR")), freeze_distance = freeze,
             timings_s = timings)
jsonlite::write_json(info, file.path(out, "lasr.json"), auto_unbox = TRUE, pretty = TRUE, digits = NA)
