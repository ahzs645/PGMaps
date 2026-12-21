# Stuart–Nechako drainage screening

Open screen.geojson as a geographic vector layer (WGS84). Each original line carries three experimental review fields. Keep these separate from source and reviewed classes. No result establishes a stream class, fish absence, setback, exemption or authorization.

- rule_review uses paired banks at least 15 cm above the bed within 5 m on at least half the available sections as a proxy for a channel. This cutoff is experimental.
- shape_review uses persistent near banks and valley shape or very frequent paired banks.
- trees_review uses the regional historical comparison, withholding the source area and nearby stations. Vote is an uncalibrated model score for drainage-like terrain. A score of 0.50 or higher prompts review.
- stream_like means the terrain resembles a channel. insufficient means fewer than eight usable profiles or no two-class training fold.
- check_ncd_link_unknown means weak channel evidence with no observed fish contact on the tested route. An unknown link can still be connected.
- check_hc_or_fsz prompts a connectivity and fish access check. check_hc_ncd would additionally require a mapped obstacle encounter ahead of the fish observation. Even then a permanent barrier needs field verification. FSZ means fisheries sensitive zone.

Site and k index the original pair and zero-based segment. Sampling is around the vertex nearest mid-length. A 15 m search takes the nearest 1 ha flow path or the largest local accumulation. At most 21 profiles are spaced 5 m along the dominant path. Valid counts profiles, cells measures upstream area in square metres and edge flags incomplete contributing area. Deep and shallow are shares meeting the bank tests. Run counts consecutive shallow hits. Minus one in fish_m, obstacle_m or fwa_m means no encounter during the traced distance followed_m (up to 2 km). Fish and obstacle points have 20 m buffers. Mapped stream line contact uses only the original core reference extent. Short paths, data gaps, water flattening, road fills and missing culverts limit these indicators.

By-site.csv summarizes the lines. Measurements.csv includes supporting metrics. Historical.csv is the separate regional station comparison on single sheets. Target 1 means a historical NCD, 0 means a historical S class and blank means excluded. Visibility.csv instead uses 1 for no visible channel, paired to the nearest original segment. Distance is in metres. In both CSVs a method value of 1 means review drainage, 0 means stream-like and blank means unscored. See summary.json for counts and times in seconds. Field checks should verify flow seasonality, scour, deposits, continuous bed, destination and fish access.

Sources include LiDARBC, Freshwater Atlas, BC Fisheries Information Summary System stream inventory, obstacles and fish observations, and Provincial Stream Crossing Information System assessments. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). This independent experiment has no provincial endorsement.
