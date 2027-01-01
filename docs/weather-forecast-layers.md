# Weather forecast layers

Forecast maps and a point's weather chart, on the web weather page (`/dev/weather`, the **Forecast** group and **Weather at a point**) and in PGMaps Field (the Layers sheet's **Weather forecast** section, and the chart under **Local weather**). Both read one catalogue; nothing is cached for offline use or served by PGMaps. Field keeps the reader's choice of field, model and opacity (not the hour) in its app state document (`forecast`), restored on the next start.

| Piece | File | What it is |
| --- | --- | --- |
| The catalogue | `src/lib/weather/forecastLayers.ts` | Fields, models, the GeoMet layer and style for each pair, unit, default opacity, legend URL, valid times from capabilities, the nearest valid time, the run's label. Pure (core type check). |
| Units and feels-like | `src/lib/weather/forecastUnits.ts` | Conversions, formatters, wind chill, humidex, `apparentTemperature`, and the `'air' \| 'feels-like'` setting. Pure. |
| Point forecast | `src/lib/weather/pointForecast.ts` | The Open-Meteo request for a point and model, and its reading into hours. Pure. |
| Web | `src/pages/dev-weather/useForecastGroup.ts`, `ForecastSection.tsx`, `PointForecastChart.tsx`, `ForecastPointPicker.tsx`, `forecastData.ts`, `WeatherMapLayers.tsx` (`ForecastRaster`) | The group's state, its controls, the chart (the toolkit's `LineBandChart`), the map click, the reads, the raster. |
| Field | `apps/mobile/src/weather/` (`ForecastLayer.tsx`, `ForecastControls.tsx`, `PointForecastChart.tsx`, `forecastChoice.ts`, `useForecast.ts`, `mapRendered.ts`, `temperatureDisplay.ts`), `apps/mobile/src/maps/labelAnchor.ts`, `apps/mobile/src/widgets/WeatherChartDOM.tsx`, `apps/mobile/src/features/settings/WeatherSection.tsx` | The native raster, the `@expo/ui` controls, the chart (a DOM component drawing `src/components/map/WeatherChart.tsx`), the setting. |

## Forecast rasters: MSC GeoMet

ECCC's MSC GeoMet WMS (`https://geo.weather.gc.ca/geomet`), drawn as 512 px GetMap tiles with `{bbox-epsg-3857}`, the same template the radar uses. Credit: "Environment and Climate Change Canada (MSC GeoMet), Open Government Licence – Canada" ([licence](https://open.canada.ca/en/open-government-licence-canada)), shown with the legend and in the map's attribution. Only ECCC's own models are drawn: GeoMet has no GFS, HRRR, ICON or ECMWF rasters, and nothing here draws another provider's model as a map.

Every layer name, style and time dimension below was read from GeoMet's full GetCapabilities on 19 December 2026 (7,755 layers). `forecastLayers.test.ts` repeats them with the time dimension each listed then; change the two together, after checking GeoMet again. A GetMap of `HRDPS.CONTINENTAL_TT` with `TIME` returned an image, and every legend (GetLegendGraphic with the style) was read.

Every forecast tile names its run as well as its hour (`DIM_REFERENCE_TIME`, the `reference_time` the times were read with; `forecastTileUrl`). Checked with curl on 19 December 2026 against `HRDPS.CONTINENTAL_TT`: at `TIME=2026-12-20T00:00:00Z`, `DIM_REFERENCE_TIME=2026-12-19T18:00:00Z` (the latest run) returned the same 512 px PNG as no run, and the 12Z run a different one; `TIME=2026-12-19T13:00:00Z`, which the latest run no longer has, returned a `NoMatch` exception without a run and an image with the 12Z run. Without it, once GeoMet published a run the label named the last run while the tiles came from the new one, cached tiles from two runs shared a URL, and the first hours of the old list drew nothing until the times were read again. The radar's tiles name no run (`tileTemplate` leaves it out when none is given).

| Field | HRDPS (2.5 km, 48 h) | RDPS (10 km, 84 h) | GDPS (15 km, 10 days) | Style | Opacity |
| --- | --- | --- | --- | --- | --- |
| Temperature (2 m, °C) | `HRDPS.CONTINENTAL_TT` | `RDPS_10km_AirTemp_2m` | `GDPS_15km_AirTemp_2m` | `TEMPERATURE-LINEAR` | 100% |
| Wind speed (10 m, km/h) | `HRDPS.CONTINENTAL_WSPD` | `RDPS_10km_WindSpeed_10m` | `GDPS_15km_WindSpeed_10m` | `WINDSPEEDKMH-LINEAR` | 100% |
| Wind direction (arrows) | `HRDPS.CONTINENTAL_UU` | `RDPS_10km_Winds_10m` | `GDPS_15km_Winds_10m` | `WINDARROWKMH` | 100% |
| Wind gusts (km/h) | `HRDPS.CONTINENTAL_WGE` | `RDPS_10km_WindGust_10m` | `GDPS_15km_WindGust_10m` | `GUST_MS2KMH-LINEAR` | 100% |
| Snow level (m) | `HRDPS-WEonG_2.5km_SnowLevelHeight` | `RDPS-WEonG_10km_SnowLevelHeight` (experimental) | `GDPS-WEonG_15km_SnowLevelHeight` (experimental) | `SnowHeight_Dis` | 80% |
| Cloud cover (%) | `HRDPS.CONTINENTAL_NT` | `RDPS_10km_TotalCloudCover` | `GDPS_15km_TotalCloudCover` | `CLOUD` | 100% |
| Precipitation, 24 h (mm) | `HRDPS.CONTINENTAL.DIAG_PR_PT24H` | `RDPS_10km_Precip-Accum24h` | `GDPS_15km_Precip-Accum24h` | `PRECIPMM-LINEAR` | 100% |
| Precipitation since the run began (mm) | `HRDPS.CONTINENTAL_PR` | `RDPS_10km_Precip-Accum` | `GDPS_15km_Precip-Accum` | `PRECIPMM-LINEAR` | 100% |
| Snowfall, 24 h | `HRDPS.CONTINENTAL.DIAG_SN_PT24H` | `RDPS_10km_Snow-Accum24h` | `GDPS_15km_Snow-Accum24h` | `Snow-Accum_0to100cm_BlueRed` | 80% |
| Snow depth | `HRDPS.CONTINENTAL_SD` | `RDPS_10km_SnowDepth` | `GDPS_15km_SnowDepth` | `SNOWDEPTH-LINEAR` | 80% |

| Field | Models and layers | Style | Opacity |
| --- | --- | --- | --- |
| Smoke and PM2.5 (µg/m³) | RAQDPS `RAQDPS.SFC_PM2.5` | `PM2.5_0to100ugm3_Dis` | 80% |
| Wave height (m) | RDWPS `RDWPS_2.5km_SignificantWaveHeight`, GDWPS `GDWPS_25km_HTSGW_PT1H` | `MODELWAVEHEIGHT_OCEAN-LINEAR` | 100% |
| Sea surface temperature (°C) | CIOPS-West `CIOPS-West_2km_SeaWaterPotentialTemp_0.5m` (BC coast), GIOPS `OCEAN.GIOPS.2D_TM2` | `SeaWaterPotentialTemp_Dis` | 100% |

Notes on the choices:

- **Snowfall** is the 24 h liquid equivalent in mm; the style's legend reads it as cm of snow at 10:1. **Snow depth** is in metres in the layer; its legend reads cm.
- **Sea temperature** uses `SeaWaterPotentialTemp_Dis`, which reads °C; the layers' default style reads Kelvin from 200 to 400 and shows one flat colour.
- **The RDPS and GDPS snow levels are marked experimental by ECCC**; the pickers say so. The HRDPS one is not.
- **Times.** Each layer's valid times come from its own one-layer GetCapabilities (`capabilitiesUrl`), read again every 20 min on the web and 30 min in Field. HRDPS and RDPS list a range at `PT1H`; the GDPS lists hourly then 3-hourly as a comma list. The run is the `reference_time` default (the latest run), and the label reads "HRDPS 18Z run, +5 h". The tiles are pinned to that run until the times are read again. The time follows the present hour until one is picked.

## Not available, and why

- **No freezing-level raster.** GeoMet has no freezing-level layer for any model. The WEonG snow level (the height where precipitation turns from rain to snow) is offered instead, labelled _Snow level_ with a note, never as the freezing level. The point chart's freezing level comes from Open-Meteo, for the models that have one.
- **No 48 h precipitation.** GeoMet has 24 h windows (HRDPS `DIAG_PR_PT24H`, RDPS and GDPS `Precip-Accum24h`) and the total since the run began; there is no 48 h layer. The total since the run began stands in for a longer window, labelled as what it is.
- **No GFS, HRRR, ICON or ECMWF maps.** GeoMet draws only ECCC's models, and no other keyless WMS for them was found; the chart offers those models for a point.
- **Wind particles are deferred.** A WMS gives pictures, not the wind's components, so moving particles would need the U and V grids (GRIB2 from Datamart, or a server), which is out of scope. The wind direction layer draws GeoMet's arrows.
- **No offline forecast.** Nothing is kept in Cache Storage for offline use; GeoMet tiles go through the browser's ordinary cache only.

## Point chart: Open-Meteo

The chart reads `https://api.open-meteo.com/v1/forecast` (keyless) for the point rounded to 0.01°, five days hourly: `temperature_2m`, `apparent_temperature`, `relative_humidity_2m`, `precipitation`, `snowfall`, `wind_speed_10m`, `wind_gusts_10m`, `freezing_level_height`, with `wind_speed_unit=kmh&timezone=auto&timeformat=unixtime&current=temperature_2m`.

Hours are read as instants (`timeformat=unixtime`). Open-Meteo writes every hour of an answer with one offset, the one in force when it answers: checked with curl on 19 December 2026, New York from 30 October to 1 November came back at GMT-5 throughout (midnight of the 31st as 05:00Z, no repeated 01:00 on the 1st), and the forecast API with `past_days` the same. Each hour is labelled with that offset, moved by any change this device's time zone data puts between the answer (`current.time`) and the hour (`readPointForecast`), so the hours after a March or November change read in their own offset. Open-Meteo's offset leads because its time zone data can be newer than the device's: it put Prince George at GMT-7 in December 2026, where Node's 2026a data says GMT-8. A device whose data is out of date about a coming change would move the hours after it wrongly; a device with no such zone keeps Open-Meteo's offset throughout. Credit: "Weather data by Open-Meteo", linked, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free API is for non-commercial use; the owner accepted that for PGMaps.

`models=` values checked with curl on 19 December 2026 for Prince George, each answering full hourly series. The chart opens on best match, on the web and in Field, because it has a freezing level:

| Value | Label | Freezing level |
| --- | --- | --- |
| `best_match` (default) | Best match | yes |
| `gem_seamless` | GEM (ECCC) | no (null) |
| `gem_hrdps_continental` | HRDPS (ECCC) | no |
| `gem_regional` | RDPS (ECCC) | no |
| `gem_global` | GDPS (ECCC) | no |
| `gfs_seamless` | GFS (NOAA) | yes |
| `ecmwf_ifs025` | ECMWF IFS | no |
| `icon_seamless` | ICON (DWD) | yes |

The chart shows temperature and feels-like (the one chosen leads), precipitation per hour, snowfall per hour when any falls, wind and gusts, and the freezing level only when the model has one (otherwise it says which models do). Open-Meteo's `apparent_temperature` is Steadman's; where it is missing, `apparentTemperature` fills it.

## Feels-like

`temperatureDisplay` (`'air' | 'feels-like'`, default air) is a map option (`docs/map-options.md`), shown in the options panel's _Weather_ group, and a Field setting (Settings, _Weather_). It decides which temperature leads the local weather card and the chart; the other is shown beside it. `apparentTemperature` follows ECCC: wind chill (the 2001 JAG/TI index, Osczevski and Bluestein 2005) at or below 10 °C with wind of at least 4.8 km/h, humidex (Masterton and Richardson 1979, vapour pressure by Bolton 1980) at or above 20 °C, else the air temperature.

## The hand-off

- **Web.** `ForecastRaster` is a `MapRasterHandoff` keyed by field, model, hour and run (`forecastRequestKey`; a new run hands over like a new hour), placed under the radar and its coverage and over the satellite. While the next field's or model's hours are read, the last hour stays on show. The next hour's tiles are warmed with `useTilePrefetch` once the map is still. Measured in `docs/map-layer-loading.md` (**Weather forecast rasters**).
- **Field.** `ForecastLayer` keeps both hand-off slots mounted (`RasterSource` keyed by the request, the same `forecastRequestKey` with its run) and changes `raster-opacity` and `visibility` in place; turning the group off hides it without a new request. The incoming slot loads at opacity 0.01, not 0, and is promoted on the map's next full render after 250 ms, or after 4 s.
- **Field's stacking and opacity.** As on the web, Field draws both slots under the basemap's first label layer, at the catalogue's opacities (owner decision, 19 December 2026; the earlier 75% cap is gone). `useLabelAnchor` (`apps/mobile/src/maps/labelAnchor.ts`) names that layer: the first `symbol` layer of an object style (an offline area's local style), Esri's `reference` layer on the hybrid basemap, and for a style given by URL (the OpenFreeMap basemaps) the first `symbol` layer of the style JSON, fetched once and cached (10 s limit). Until it is known, or when it cannot be read, the slots go under `above.shapes`, the band below Field's own layers. A new basemap moves the slots under its own labels without remounting them. Checked on the simulator: the temperature field at 100% with Prince George and Quesnel readable on the streets basemap (anchor `waterway_line_label`), street names readable over it in an offline area (`area-transportation_name`), and on the hybrid basemap (`reference`).

## Not verified

- **A raster layer at opacity 0 may load no tiles in MapLibre Native**, which is why the incoming slot is at 0.01. Whether 0 would load has not been tried.
- **On a phone.** Everything below was checked on the iOS simulator only; a phone's GPU and network may pace the hand-off differently.

Checked on the iOS simulator (iPhone 17, 19 December 2026): `{bbox-epsg-3857}` works in MapLibre Native (the HRDPS temperature drew over BC); stepping the hour ten times in a burst of screenshots showed no blank or flashing frame, and no tint from the 0.01 slot; field, model, opacity, the legend, its info button and the credit; the chart opening on best match with its freezing level; the feels-like setting leading the local weather card; and the choice coming back after a reload.
