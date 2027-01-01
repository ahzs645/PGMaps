# R validation harness for the pinned upstream sources. See README.
library(data.table)
setDTthreads(1)
args=commandArgs(TRUE)
if (requireNamespace("fpCompare",quietly=TRUE)) library(fpCompare) else {
 source(Sys.getenv("FPCOMPARE_SRC"))
 options(fpCompare.tolerance=sqrt(.Machine$double.eps))
}
# Equivalent scalar operations for these literal case_when and split expressions.
str_split=function(x,sep) strsplit(x,sep,fixed=TRUE)
case_when=function(...) {
 for(f in list(...)) if(isTRUE(eval(f[[2]],environment(f))))return(eval(f[[3]],environment(f)))
 NA_real_
}
for(n in c("DIB_ICalculator","heightEstimateForBTOP","treeVolCalculator","treeProfile","convertSI2SI","biomassCalculator","standardizeSpeciesName"))source(file.path(args[1],"R",paste0(n,".R")))
bio=fread("src/biomass.csv",header=FALSE)
bio[,value:=biomassCalculator(V1,27.6,nchar(V2)==1,21.3,if(substr(V2,1,1)=="L")"Lambert2005"else"Ung2008"),by=V2]
fwrite(bio[,.(V1,V2,value)],"reference/mass.csv")
species=fread("src/species.csv",header=FALSE,strip.white=FALSE)
setnames(species,c("source","Genus","Species","name"))
for(s in unique(species$source)){
 t=species[source==s]
 v=standardizeSpeciesName(t,s)
 stopifnot(all(v$name==v$newSpeciesName))
}
print(nrow(species))
sps=c("sw","sx","se","bl","pl","fd","hw","ss","cw","at","lw","sb","ba","bg","pw","lt","hm","pa","dr","py")
si=expand.grid(to=sps,from=sps,zone=c("SBS","CWH"),stringsAsFactors=FALSE)
si$val=mapply(function(t,f,z)convertSI2SI(t,z,"ds",paste0(f,"=24.5")),si$to,si$from,si$zone)
fwrite(si,"reference/sites.csv")
x=data.table(dbh=c(24,34,17,31),h=c(9,15,5.4,7.3),dib=c(12,22,5.8,12),sp=c("PL","S","B","S"))
for(sas in c(FALSE,TRUE)){
 x[,(if(sas)"legacy"else"estimate"):=heightEstimateForBTOP_D(h,dib,dbh,"KBEC","SBS",sp,1,sas)]
}
fwrite(x,"reference/breaks.csv")
v=treeVolCalculator("SBS",c("S","PL","B"),c(21,20,22),c(30,31,25),BTOPEstimateType=1:3,BTOPHeight=c(14,12,11.3),BTOPDIB=c(15,12,14),logLengthMatrix=as.data.table(matrix(rep(c(.3,4.9,4.9,4.9,4.9,4.9),each=3),nrow=3)))
fwrite(v,"reference/logs.csv")
print(treeProfile("KBEC","SBS","S",21,30,BTOPHeight=14)$volume_summary)
# Priority collisions, different BEC subzones and a mix of eligible and ineligible donors.
multi=expand.grid(to=sps,source=c('sw=23;pl=28;fd=29','hw=20;cw=30;ss=17','sx=18;se=22;sw=31','at=19;bl=22;sb=14;pw=29','fd=28;hw=20;ba=24;bg=21'),zone=c("CWH","SBS"),sub=c("ds","vm"),stringsAsFactors=FALSE)
multi$value=mapply(function(t,f,z,u) convertSI2SI(t,z,u,gsub(";",",",f)),multi$to,multi$source,multi$zone,multi$sub)
fwrite(multi,"reference/multi.csv")
