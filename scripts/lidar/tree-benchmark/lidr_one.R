# One CHM- or point-based method from lidR or ForestTools on one plot.
#   Rscript lidr_one.R METHOD PLOT.laz OUTDIR
# Writes OUTDIR/labels.bin (int32, one per return in the file's own order, 0 = no tree),
# OUTDIR/tops.csv (tree id, x, y, height above the plot's own TIN ground; where the method finds
# tops) and OUTDIR/inner.json (the method's own seconds, without R's start-up and file reading).
#
# Methods: faib_lmf (FAIB's treetops as reproduced: 1 m p2r CHM, 3 x 3 mean, 3 x 3 maximum, 5 m),
# dalponte2016, silva2016, li2012, ft_small / ft_ref / ft_large (ForestTools vwf + mcws, the
# inventory page's three window functions).
suppressPackageStartupMessages({
  library(lidR); library(terra); library(jsonlite)
})
args <- commandArgs(trailingOnly = TRUE)
method <- args[1]; plot <- args[2]; out <- args[3]
dir.create(out, showWarnings = FALSE, recursive = TRUE)
set_lidr_threads(1L)

las <- readLAS(plot)
n <- npoints(las)
t0 <- Sys.time()
nlas <- normalize_height(las, tin())
chm_raw <- rasterize_canopy(nlas, res = 1, algorithm = p2r())
chm_raw[is.na(chm_raw)] <- 0
chm_mean <- focal(chm_raw, w = matrix(1, 3, 3), fun = mean, na.rm = TRUE)
t_prep <- as.numeric(difftime(Sys.time(), t0, units = "secs"))

labels <- integer(n)
tops <- NULL
by_crowns <- function(crowns) {  # each return >= 2 m takes the crown of its 1 m cell
  ids <- terra::extract(crowns, cbind(nlas$X, nlas$Y))[, 1]
  ids[is.na(ids) | nlas$Z < 2] <- 0L
  as.integer(ids)
}
t1 <- Sys.time()
if (method == "faib_lmf") {
  tt <- locate_trees(chm_mean, lmf(ws = 3, hmin = 5, shape = "square"))
  # FAIB's treetops carry the raw CHM height at the top, not the smoothed one
  xy0 <- sf::st_coordinates(tt)
  tt$Z <- terra::extract(chm_raw, xy0[, 1:2])[, 1]
  tops <- tt
} else if (method %in% c("dalponte2016", "silva2016")) {
  tt <- locate_trees(chm_mean, lmf(ws = 3, hmin = 5))
  alg <- if (method == "dalponte2016") {
    dalponte2016(chm_mean, tt, th_tree = 2, th_seed = 0.45, th_cr = 0.55, max_cr = 10)
  } else {
    silva2016(chm_mean, tt, max_cr_factor = 0.6, exclusion = 0.3)
  }
  nlas <- segment_trees(nlas, alg, attribute = "treeID")
  labels <- as.integer(ifelse(is.na(nlas$treeID) | nlas$Z < 2, 0L, nlas$treeID))
  tops <- tt
} else if (method == "li2012") {
  nlas <- segment_trees(nlas, li2012(dt1 = 1.5, dt2 = 2, R = 2, Zu = 15, hmin = 2, speed_up = 10), attribute = "treeID")
  labels <- as.integer(ifelse(is.na(nlas$treeID), 0L, nlas$treeID))
} else if (method %in% c("ft_small", "ft_ref", "ft_large")) {
  suppressPackageStartupMessages(library(ForestTools))
  slope <- c(ft_small = 0.04, ft_ref = 0.06, ft_large = 0.10)[[method]]
  win <- function(x) x * slope + 0.5
  tt <- vwf(chm_raw, winFun = win, minHeight = 5)
  crowns <- mcws(treetops = tt, CHM = chm_raw, minHeight = 2, format = "raster")
  labels <- by_crowns(crowns)
  tops <- tt
} else {
  stop(paste("unknown method", method))
}
t_method <- as.numeric(difftime(Sys.time(), t1, units = "secs"))

if (method != "faib_lmf") {  # tops only: scored by its tops
  con <- file(file.path(out, "labels.bin"), "wb"); writeBin(labels, con, size = 4); close(con)
}
if (!is.null(tops)) {
  xy <- sf::st_coordinates(tops)
  hcol <- intersect(c("Z", "height"), names(tops))[1]
  h <- if (!is.na(hcol)) sf::st_drop_geometry(tops)[[hcol]] else xy[, 3]
  write.csv(data.frame(id = seq_len(nrow(xy)), x = xy[, 1], y = xy[, 2], h = h),
            file.path(out, "tops.csv"), row.names = FALSE)
}
write_json(list(method = method, returns = n, prep_s = t_prep, method_s = t_method,
                lidR = as.character(packageVersion("lidR")),
                ForestTools = tryCatch(as.character(packageVersion("ForestTools")), error = function(e) NA)),
           file.path(out, "inner.json"), auto_unbox = TRUE, pretty = TRUE)
