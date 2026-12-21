# From the crate root supply the FAIBBase checkout path, then an optional field input.
library(data.table)
setDTthreads(1)
args <- commandArgs(trailingOnly=TRUE)
if (requireNamespace("fpCompare", quietly=TRUE)) {
  library(fpCompare)
} else {
  source(Sys.getenv("FPCOMPARE_SRC"))
  options(fpCompare.tolerance = sqrt(.Machine$double.eps))
}
for (n in c("DIB_ICalculator.R","treeVolCalculator.R")) source(file.path(args[1],"R",n))
models <- list()
oracle <- list()
for (model in c("KBEC","KBEC_OLD","KBECQCI","KBECQCI_OLD","KFIZ3")) {
  # Legacy QCI generator uses KBEV in the upstream branch, but the evaluator uses KBEC.
  x <- taperCoeffsGenerator(if (model=="KBECQCI_OLD") "KBEVQCI_OLD" else model)
  print(list(model,nrow(x),names(x)))
  key <- if (model=="KFIZ3") "FIZ" else "BEC"
  fields <- if (model=="KFIZ3") c("P",paste0("A",0:7)) else c(paste0("B",1:if(grepl("OLD",model))10 else 9),"ERR")
  cf <- x[,..fields]
  ix <- match(do.call(paste,cf),unique(do.call(paste,cf)))
  models[[model]] <- list(model=model,zone=x[[key]],sp=x$SP0,idx=ix,coeff=cf[!duplicated(ix)])
  z <- rbindlist(lapply(c(.3,1.3,8.7,18.1),function(at) {
    a <- rep(at,nrow(x))
    d <- taperImplementor(model,copy(x),as.character(x[[key]]),as.character(x$SP0),a,rep(23.8,nrow(x)),rep(29.3,nrow(x)),rep(.99,nrow(x)))
    data.table(model,zone=x[[key]],species=x$SP0,at,d)
  }))
  oracle[[model]] <- z
}
fwrite(rbindlist(oracle),"reference/oracle.csv")
fwrite(rbindlist(lapply(models,function(m)data.table(model=m$model,zone=m$zone,sp=m$sp,id=m$idx))),"src/keys.csv")
fwrite(rbindlist(lapply(models,function(m) cbind(data.table(model=m$model),m$coeff)),fill=TRUE,use.names=FALSE),"src/coeff.csv",col.names=FALSE)
if (length(args)>1) {
 t <- fread(args[2])
 runtime <- system.time(ans <- treeVolCalculator(t$zone,t$code,t$height,t$dbh))
 print(runtime)
 fwrite(cbind(t,ans), file.path(dirname(args[2]),"r-outputs.csv"))
}
