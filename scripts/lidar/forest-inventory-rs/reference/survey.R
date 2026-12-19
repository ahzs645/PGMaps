library(data.table)
setDTthreads(1)
args=commandArgs(TRUE)
if (requireNamespace("fpCompare",quietly=TRUE)) library(fpCompare) else {
 source(Sys.getenv("FPCOMPARE_SRC"))
 options(fpCompare.tolerance=sqrt(.Machine$double.eps))
}
for(n in c("boundaryTreeFlag","DBHClassifier","annualGrowthRateCalculator","PHFCalculator"))source(file.path(args[1],"R",paste0(n,".R")))
v=CJ(b=c(15,90,172,245,345),d=c(1,4,10,12,19))
w=rbindlist(Map(function(b,d)walkThroughPins(b,d),v$b,v$d))
v=cbind(v,w)
v[,dbh:=seq(.5,120,length.out=.N)]
v[,type:=rep_len(c("V","F"),.N)]
v[,class:=DBHClassifier(dbh,5,67)]
v[,growth:=annualGrowthRateCalculator(dbh,rep(1,.N),rep(4,.N),rep(.2,.N))]
v[,phf:=PHFCalculator(type,rep(12,.N),rep(2,.N),rep(1,.N),pi*dbh^2/40000)]
fwrite(v,"reference/survey.csv")
