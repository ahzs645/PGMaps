# Dating forest change in B.C.

**Keep separate dates for fire, harvesting and the first visible change.** A fire
can cross a previously logged block, and later crews may remove damaged trees.
The page subtracts the event year from the current UTC year. This counts
calendar years, without estimating the exact time elapsed or the stand age.
A missing match leaves the history unresolved. B.C. usually adds the previous
season to its [historical fire layer][historical] on April 1.

## What happened near Prince George?

### Offline national check of the three example points

We sampled Natural Resources Canada’s 30 m Landsat products separately from
Sentinel-2 and re-ran the checks on the cached raster tiles. The annual CanLaD
columns report the containing cell. A dash means the classifier detected no
disturbance that year (code 0). It cannot rule out a real event. The last column
uses the centred 5 × 5 window, including the point itself, to show local variation.

| Example (WGS84 longitude, latitude)       | 2021 | 2022 | 2023 | 2024 | 2025 | National Burned Area Composite (NBAC) at point | 2023 CanLaD window |
| ----------------------------------------- | ---- | ---- | ---- | ---- | ---- | ---------------------------------------------- | ------------------ |
| Fire perimeter (−122.298854, 53.640170)   | —    | —    | Fire | —    | —    | 2023                                           | 21 of 25 fire      |
| Harvest (−122.255867, 53.573010)          | —    | —    | —    | —    | —    | No year reported                               | 6 of 25 harvest    |
| Harvest and fire (−122.305596, 53.642905) | —    | —    | —    | —    | —    | 2023                                           | 9 of 25 fire       |

Both fire samples lie inside [fire G12186][fire], dated 17 July 2023, and the
broader [RESULTS opening 1757934][both]. An opening is a management boundary.
It can contain areas left uncut. Of the two fire samples, only **Harvest
and fire** also matches a [consolidated cutblock][blocks]. The point examples use the calendar year
of the harvest midpoint when available and fall back to the start year.
**Area** uses the end year first for elapsed time and the start year to choose a pre-harvest baseline.
The provincial catalogue lists cutblocks as Access Only. The map outlines
show open-licensed fire perimeters and managed openings.

**Why does the page show 2022 for a harvest completed in 2023?** Cutblock
538632 spans September 2021 to April 2023, with a midpoint in 2022. Both
listed logging completion dates in opening 1757934 are 1 April 2023, before
the July fire. The opening reports three denudation records but lists only
two completion dates. CanLaBS flags possible salvage logging at the overlap
point and at 22 of its 25 window cells. The two other sample points have no
positive flag. The model flag cannot establish a later harvest.
NRCan designed the salvage mask to help exclude potentially biased severity
measurements, and cautions against interpreting CanLaBS at single-fire scale.

### Sensitivity to location

- About 140 m from the harvest point, inside the same [opening 1777992][cut],
  CanLaD maps harvesting in 2023 at −122.256976, 53.571954 and in 20 of 25
  cells including it. The opening records activity from November 2022 to March 2023.
- At −122.301908, 53.638295, inside G12186 and outside the two sample
  openings, both CanLaD and NBAC map fire in 2023.

The 2023 CanLaD map identified harvest in **739 of 1,941** cell centres inside
opening 1777992. An opening can include retention areas and multiple activities.
Inside G12186, **1,237 of 1,319** centres had an NBAC fire year
of 2023, **266** had a 2023 CanLaD wildfire classification and **412** had a
CanLaBS salvage flag. Counts can overlap. A perimeter records an extent, while
a spectral classifier looks for change in each pixel. Neither count measures
trees killed. These selected cases cannot establish map accuracy. CanLaD uses
NBAC during processing, so their agreement is partly by design.

## Repeating the check

- Download the linked provincial GeoJSON polygons. Use [CanLaD v1.1][annual] annual
  rasters for 2021–25, dated 20260508. Code 0 means no disturbance
  detected that year, 1 means fire and 2 includes harvesting and other human
  clearing. The [latest-event layers][latest] can hide older events. Their
  missing codes are 255 for type and −32768 for year. See the [release notes][readme].
- From [CanLaBS v2][burns], use `NBAC_MRB_1972to2024_reproj.tif` for fire year
  and `CanLaBS_salvageMask_1985_2024_v20260121.tif` for flag 1. Treat −32768
  and 255 respectively as missing.
- Transform points and outlines into the rasters’ NAD83 Canada Lambert CRS
  with standard parallels 49° and 77°, central meridian −95°, origin latitude
  0° and zero false offsets. The upper-left grid corner is (−2341500, 9436500)
  metres. Use the containing cell and its centred 5 × 5 window. For each
  polygon count native cell centres strictly inside, retaining holes and
  avoiding interpolation of dates or classes.
- HTTPS byte-range requests to `ftp.maps.canada.ca` returned HTTP 206 for these
  GeoTIFFs. The tested responses lacked cross-origin permission for the browser.
  Batch adjacent areas and cache derived summaries if adding national coverage.

## How to interpret the imagery

Compare cloud-, shadow- and snow-free observations from the same season. Track
[normalized burn ratio][nbr], (near infrared − shortwave infrared 2) divided by
their sum, using reflectance on a common grid. Sentinel-2’s [B12][bands] limits
this comparison to 20 m detail. A persistent drop brackets a candidate disturbance
between clear observations. Drought, defoliation, harvest and fire can all
produce a drop. A second observation helps rule out a single bad scene.

- [Pelletier et al. (2024)](https://doi.org/10.1016/j.srs.2024.100145) combined
  Sentinel-2 and Landsat over Canada’s 2023 fires. They found over 1.13 million
  hectares of water inside the Fire M3 perimeter estimates, illustrating why
  local severity needs separate evidence.
- [Perbet et al. (2025)](https://www.nature.com/articles/s41597-025-06269-x)
  describe [CanLaD][lad]. Its July–August composites may show change one or
  two years late. Its 1.08 ha minimum can omit small clearings. Partial harvest
  can fall under “other”. The [NTEMS][ntems] 1985–2022 fire and harvest maps
  identify the **greatest** disturbance of each kind, which can predate the latest.
- [White et al. (2017)](https://doi.org/10.1016/j.rse.2017.03.035) measured
  years until NBR returned to 80% of its pre-event value. That measures spectral
  recovery. Shrubs can green up long before the canopy regains its former height.

Derived summaries credit the Province of British Columbia, Perbet et al.
([CanLaD][lad], [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and
Guindon, Correia and Perbet ([CanLaBS v2][labs]). Contains information licensed
under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada)
and the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc).

[historical]: https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical
[blocks]: https://catalogue.data.gov.bc.ca/dataset/harvested-areas-of-bc-consolidated-cutblocks-
[fire]: https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=pub%3AWHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP&outputFormat=application%2Fjson&srsName=EPSG%3A4326&count=1&CQL_FILTER=FIRE_LABEL%3D%272023-G12186%27
[cut]: https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=pub%3AWHSE_FOREST_VEGETATION.RSLT_OPENING_SVW&outputFormat=application%2Fjson&srsName=EPSG%3A4326&count=1&CQL_FILTER=OPENING_ID%3D1777992
[both]: https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=pub%3AWHSE_FOREST_VEGETATION.RSLT_OPENING_SVW&outputFormat=application%2Fjson&srsName=EPSG%3A4326&count=1&CQL_FILTER=OPENING_ID%3D1757934
[annual]: https://ftp.maps.canada.ca/pub/nrcan_rncan/Forests_Foret/canlad_including_insect_defoliation/v1.1/TS_FinalFilter_20260508/
[latest]: https://ftp.maps.canada.ca/pub/nrcan_rncan/Forests_Foret/canlad_including_insect_defoliation/v1.1/Latest_filtered_CAN_20260508/
[readme]: https://ftp.maps.canada.ca/pub/nrcan_rncan/Forests_Foret/canlad_including_insect_defoliation/v1.1/_readme.txt
[burns]: https://ftp.maps.canada.ca/pub/nrcan_rncan/Forest-fires_Incendie-de-foret/CanLaBS_v2-Burned_Severity-Severite_des_feux/
[nbr]: https://www.usgs.gov/landsat-missions/landsat-normalized-burn-ratio
[bands]: https://sentiwiki.copernicus.eu/web/s2-mission
[lad]: https://open.canada.ca/data/en/dataset/902801fd-4d9d-4df4-9e95-319e429545cc
[labs]: https://open.canada.ca/data/en/dataset/2af751e7-79f9-4da8-9b45-14688818dca3
[ntems]: https://opendata.nfis.org/mapserver/nfis-change_eng.html
