suppressMessages({library(data.table); library(methods)})
tol <- .Machine$double.eps^0.5  # fpCompare's default
`%>>%` <- function(x, y) (x - y) > tol
`%<<%` <- function(x, y) (y - x) > tol
`%>=%` <- function(x, y) (x + tol) > y
`%<=%` <- function(x, y) x < (y + tol)
`%==%` <- function(x, y) abs(x - y) < tol
source("DIB_ICalculator.R"); source("treeVolCalculator.R")
set.seed(4)
grid <- CJ(BEC = c("SBS", "IDF", "ESSF", "CWH", "SBPS", "ICH", "BWBS", "MS"), SP0 = c("PL", "S", "F", "AT", "B", "H", "C", "E"))
trees <- grid[rep(1:.N, each = 3)]
trees[, DBH := round(runif(.N, 8, 70), 1)]
trees[, HT := round(pmax(4, 1.3 + 38 * (1 - exp(-0.035 * DBH)) + rnorm(.N, 0, 2)), 1)]
trees[1:10, HT := HT + 0.03]  # a few heights off the 10 cm grid
out <- treeVolCalculator(FIZorBEC = trees$BEC, species = trees$SP0, height = trees$HT, DBH = trees$DBH)
res <- cbind(trees, out[, .(VOL_WSV, VOL_BELOW_UTOP, VOL_ABOVE_UTOP, VOL_STUMP, HT_UTOP, DIB_STUMP, DIB_BH)])
dib <- DIB_ICalculator("KBEC", FIZorBEC = trees$BEC, species = trees$SP0, height_I = rep(5, nrow(trees)), heightTotal = trees$HT, DBH = trees$DBH, volMultiplier = 1)
res[, DIB_5M := dib]
fwrite(res, "faibbase-reference.csv")
cat(nrow(res), "trees;", sum(is.na(res$VOL_WSV)), "NA volumes\n")
print(head(res, 4))
