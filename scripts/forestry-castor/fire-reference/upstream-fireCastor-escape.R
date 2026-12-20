# Copyright 2023 Province of British Columbia
# 
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
# 
# http://www.apache.org/licenses/LICENSE-2.0
# 
# Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and limitations under the License.
#
# Excerpt: lines 573-697 of fireCastor.R (calcProbEscapeSpread, vegetation classes and escape model)
# from bcgov/fireCastor at 010df7eebdfa612f1d9d5d51f4391d84257abbf1, unchanged. Apache-2.0.

calcProbEscapeSpread<-function(sim){
  
  if(!is.null(sim$fire.size)) {
    vri<- data.table(dbGetQuery(sim$castordb, "SELECT pixelid, frt, height, age,dist_infra, slope, aspect_cardinal, zone, basalarea, (1-dec_pcnt)*100 AS conifer_pct_cover_total, 
  case when height >=4 and basalarea >= 8 and 1-dec_pcnt >= 0.75 then 1 
  when height >=4 and basalarea >= 8 and 1-dec_pcnt >= 0.25 then 2 
  when height >=4 and basalarea >= 8 and dec_pcnt >= 0.75 then 3 
  when (height < 4 or basalarea < 8 or basalarea is null or height is null) and 1-dec_pcnt >=0 and bclcs_level_1 = 'V' then 4 
  when bclcs_level_1 = 'V' then 5
  when bclcs_level_1 <> 'V' then 6
end as veg_cat FROM pixels"))
    
    # write the vegetation raster to check its updating over time. Veg should change.
    vri<-vri[order(pixelid)]
    #vegRas<-sim$ras
    #vegRas[]<-vri$veg_cat
    #terra::writeRaster(vegRas, file = paste0 ("veg_", time(sim)*sim$updateInterval, ".tif"),  overwrite=TRUE)
    
    dat<-merge(vri, sim$climate_data, by.x="pixelid", by.y="pixelid", all.x=TRUE)
    dat<-merge(dat, sim$road_distance, by.x="pixelid", by.y="pixelid", all.x=TRUE)
    
    
    ####elevation data####
    # check if there is elevation data in the pixels table, if not extract.
    if(dbGetQuery(sim$castordb, "SELECT MAX(elv) FROM pixels;")[1,1]>0) {
      elv<-dbGetQuery(sim$castordb, "SELECT pixelid, elv FROM pixels")
    } else {
      elv <- data.table(elv = RASTER_CLIP2(tmpRast = paste0('temp_', sample(1:10000, 1)), 
                                           srcRaster = P(sim, "nameElevationRaster", "fireCastor"), 
                                           clipper = sim$boundaryInfo[[1]],  # by the area of analysis (e.g., supply block/TSA)
                                           geom = sim$boundaryInfo[[4]], 
                                           where_clause =  paste0 (sim$boundaryInfo[[2]], " in (''", paste(sim$boundaryInfo[[3]], sep = "' '", collapse= "'', ''") ,"'')"),
                                           conn=sim$dbCreds)[])
      elv[,pixelid:=seq_len(.N)]#make a unique id to ensure it merges correctly
      #add to the castordb
      dbBegin(sim$castordb)
      rs<-dbSendQuery(sim$castordb, "Update pixels set elv = :elv where pixelid = :pixelid", elv)
      dbClearResult(rs)
      dbCommit(sim$castordb)
    }
    
    dat<-merge(dat, elv, by.x="pixelid", by.y="pixelid", all.x=TRUE)
    
    #dat[cmi_04_05 ==(-9999), cmi_04_05:=NA]
    
    #thisline of code below does not seem to want towork properly
    #dat<-cbind(dat, model.matrix( ~ 0 + frt, data=dat))
    # so i do it manually
    
    # GOT TO add fire Cause and Also put in the mean and sd values for the training set.
    # standardize the inputs but use the training data mean and std deviations
    mean_log_road      <- 5.097055
    sd_log_road        <- 2.597461
    
    mean_proj_age_1    <- 120.166
    sd_proj_age_1      <- 85.30555
    
    mean_cmi_min_diff  <- -3.781409
    sd_cmi_min_diff    <- 2.057488
    
    mean_cmi04_05_diff <- -1.543075
    sd_cmi04_05_diff   <- 4.799872
    
    mean_ppt_06_diff   <- 3.266183
    sd_ppt_06_diff     <- 31.41604
    
    
    dat[, `:=`(
      log_road_scale      = (log(rds_dist+1) - mean_log_road)/ sd_log_road,
      proj_age_1_scale    = (age - mean_proj_age_1)/ sd_proj_age_1,
      cmi_min_diff_scale  = (cmi_min  - mean_cmi_min_diff)  / sd_cmi_min_diff,
      cmi04_05_diff_scale = (cmi_04_05_diff - mean_cmi04_05_diff) / sd_cmi04_05_diff,
      ppt_06_diff_scale   = (ppt_06_diff   - mean_ppt_06_diff)   / sd_ppt_06_diff
    )]
    
    dat[,veg_cat2:=0][veg_cat==2, veg_cat2:=1]
    dat[,veg_cat3:=0][veg_cat==3, veg_cat3:=1]
    dat[,veg_cat4:=0][veg_cat==4, veg_cat4:=1]
    dat[,veg_cat5:=0][veg_cat==5, veg_cat5:=1]
    
    dat$frt<-as.factor(dat$frt)
    dat[, frt5:=0][frt==5, frt5:=1]
    dat[, frt7:=0][frt==7, frt7:=1]
    dat[, frt9:=0][frt==9, frt9:=1]
    dat[, frt10:=0][frt==10, frt10:=1]
    dat[, frt11:=0][frt==11, frt11:=1]
    dat[, frt12:=0][frt==12, frt12:=1]
    dat[, frt13:=0][frt==13, frt13:=1]
    dat[, frt14:=0][frt==14, frt14:=1]
    dat[, frt15:=0][frt==15, frt15:=1]
    
    
    ####escape model for all frt's together ####
    dat[, logit_P_escape :=
          -0.68527 +
          #0.66213 * FIRE_CAUSEPerson +
          0.53639 * log_road_scale +
          (-0.36274) * veg_cat2 +
          (-0.03281) * veg_cat3 +
          ( 0.25007) * veg_cat4 +
          ( 0.43167) * veg_cat5 +
          ( 0.03254) * proj_age_1_scale +
          (-0.04028) * cmi_min_diff_scale +
          (-0.04596) * cmi04_05_diff_scale +
          (-0.07107) * ppt_06_diff_scale +
          (-0.26646) * frt7  +
          ( 0.37979) * frt9  +
          (-0.90951) * frt10 +
          (-0.11104) * frt11 +
          (-0.85132) * frt12 +
          (-1.12419) * frt13 +
          (-1.08702) * frt14 +
          (-1.88731) * frt15 +
          ## Interactions
          #(-0.28968) * (FIRE_CAUSEPerson * log_road_scale) +
          ( 0.42769) * (veg_cat2 * proj_age_1_scale) +
          ( 0.05108) * (veg_cat3 * proj_age_1_scale) +
          (-0.03732) * (veg_cat4 * proj_age_1_scale) +
          ( 0.03412) * (veg_cat5 * proj_age_1_scale) +
          ( 0.06054) * (cmi_min_diff_scale * cmi04_05_diff_scale)
    ]
    
    
    dat[,prob_ignition_escape := exp(logit_P_escape)/(1+exp(logit_P_escape))]
    dat[veg_cat==6, prob_ignition_escape:=0]
