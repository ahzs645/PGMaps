# Weather Studio

Open **Weather Studio** at `/dev/weather-studio` or from the dev library.
This experimental PGMaps page uses public data and its own map and 3D
renderers. It can run independently of MeteoPaint. Start with the bundled
El Reno radar replay at `/dev/weather-studio?scene=storm`.
Use official bulletins for safety decisions. A blank map can mean missing
coverage, a failed request or a time outside the source range.

[Scenes](#try-the-studio) · [Atlas](#using-the-local-atlas) ·
[Forecasts](#forecasts-and-the-point-inspector) · [Forecast range](#forecast-range-and-model-coverage) ·
[Live 3D humidity](#load-gfs-humidity-in-3d) · [Radar with GOES](#pair-a-station-scan-with-goes) ·
[3D storms](#reading-the-3d-storm) · [Flight](#reading-wind-in-flight) ·
[3D city](#3d-city-scenarios) · [Layers](#overlay-sources) ·
[Dust and aerosols](#dust-and-aerosol-forecasts) · [Smoke archives](#smoke-and-pm25-archives) ·
[Earthquakes](#reading-the-earthquake-view) ·
[Recording](#present-and-record) · [Replay export](#export-replay-frames) ·
[Setup and credits](#deployment-and-reuse) ·
[Replay builds](#rebuild-the-bundled-cases) · [Comparison](#comparison-with-meteopaint)

## Try the studio

Append the scene parameter to the route, e.g. `/dev/weather-studio?scene=storm`.

Nine weather presets use bundled archives, which the data site serves and
the browser keeps after the first load. **Cyclone** and **jet** share the
same GFS run. **Smoke**, **satellite**, **ocean** and **quakes** request
provider data when opened. **City** has two local sites and its own simulation clock.
Even in a replay, enabling an online overlay or point forecast can
bring in data from a different date.

| Scene parameter | What to try |
| --- | --- |
| `?scene=cyclone` (default) | Play the November 2024 Pacific cyclone. Compare sea-level pressure with the ERA5 reference or choose **Vapour transport** to find atmospheric river candidates. |
| `?scene=jet` | Follow the 250 hPa jet. Compare its direction with the wind at 500 hPa and 10 m above ground. |
| `?scene=storm` | Play the 31 May 2013 El Reno radar scans. Rotate the storm, raise **Minimum echo** to isolate the core, then move a **W–E** cut through it. |
| `?scene=fraser` | Inspect six Fraser Valley radar mosaics during the November 2021 floods. In a vertical section, compare echoes at different heights above sea level. Blank cells can mean blocked beams. |
| `?scene=interior` | Explore the December 2026 Prince George humidity forecast. Lower **Minimum humidity** to reveal drier layers. Choose **Weather map** to compare 700 and 500 hPa. |
| `?scene=milton-radar` | Toggle **GOES tops** above Tampa Bay radar echoes on 9 October 2024. Compare the radar and satellite acquisition intervals. |
| `?scene=clouds` | Fly over GOES cloud tops from the November 2024 Pacific cyclone. Climb to compare GFS winds at different heights. Check the separate forecast and scan times. |
| `?scene=city` | Try wind, rainfall and building sway in a 1 km square in Vancouver or Prince George. |
| `?scene=hurricane` | Compare Hurricane Milton’s October 2024 forecast with **GEFS tracks**. In **Hazards**, choose **Fit tropics** to see **ITCZ & tropical waves** across both basins. |
| `?scene=smoke` | Compare 10 m forecast wind and CAMS surface PM2.5 near Prince George with stations reporting both. Switch to **Dust** or **AOD** in **Air**. |
| `?scene=smoke-replay` | Play the 72-hour BC archive from December 2026 with synchronized GEM wind and CAMS PM2.5. |
| `?scene=satellite` | Play GOES West infrared frames. Add precipitation and check each layer’s time. |
| `?scene=ocean` | Compare daily Pacific sea temperature anomalies with a monthly Niño index. |
| `?scene=quakes` | Filter USGS events to **24 hours** and select one. Inspect **Fault sections** on the map or open **3D earthquake view** to compare nearby depths and play wave fronts. |

The bars, panels and dialogs follow the site’s colour scheme and Appearance
settings. The sun, moon or screen button beside **Sources and help** switches
between light, dark and the system’s setting. Maps, 3D views and exports follow
it too. Night in the 3D city is always dark.

On the weather map and in 3D storm, **Space** plays or pauses.
`[` and `]` step one frame. Playback loops at
0.25× to 4×. **Local** uses the viewer’s time zone. With the map focused,
press **Enter** to inspect its centre. Live GFS humidity in 3D uses manual
steps. Additional GFS profiles and satellite matches require a click per time.

**Scenes → My scenes → Save view** keeps up to 12 weather setups in this
browser. It saves the camera, layers, replay time, CAMS field, earthquake
filters and Milton settings including follow, GEFS, wave motion and
convergence. Live map forecasts reopen at the default range.
For radar, save one of the built-in
replays. A saved scene does not include downloaded GFS profiles, station
scans, their optional GOES matches or local files.
Download one saved scene as JSON. **Import scene** adds one uniquely named
view from a file up to 64 KiB. It preserves existing views. Select the
imported scene to open it and request fresh data from its live sources.
Opening a preset or saved scene stops recording and touring. It clears
drawings and the headline. Camera bookmarks remain available.

**Timeline source** sets the steps. Forecast grids use the nearest frame
within half a step. Forecast imagery uses published valid hours. Observation
tiles use the last published frame at or before the requested time. Daily
images show the product date. Acquisition times vary by pixel. While
replacement tiles load, each layer reports the time still
visible on the map. **Latest available** can mix times. Open **Sources
and help** to check the dates before interpreting or exporting a scene.
Stations and climate indices keep their own dates. Active hazard feeds
have limited history.

### Using the local Atlas

On **Weather map**, select **Map → Atlas** and zoom into the Fraser Valley
or Tampa Bay. **Lakes and rivers**, **Place names**, **Borders and coastlines**
and the **10° reference grid** are independent. The first view uses a
generalized world map. At regional zoom PGMaps loads finer coastlines
and waterways from a second local file. Smaller rivers and lakes appear as
you zoom in. The overview remains usable if the detail file fails.

The [Atlas](../src/pages/dev-weather-studio/basemap.ts) uses Natural Earth’s
1:50 million overview and 1:10 million detail. The detailed file preserves
more shoreline vertices around western Canada, the northeast Pacific,
Alaska, Hawaii, Florida and Oklahoma. Local streams and smaller lakes can
still be absent. These static features cannot show current flood extent,
water depth or surveyed property boundaries.

**3D storm** uses the same [regional geography](../src/pages/dev-weather-studio/storm/atlasGround.ts)
for scenes up to 2,000 km across in both directions. It draws the first
frame before loading the finer coastlines, lakes, rivers and borders.
For larger scenes or a failed load, expect the overview or elevation
shading. **Imagery** replaces the ground colours with Esri imagery where
available. These choices leave elevation, wind and weather times unchanged.
If a coastline matters to the presentation, wait for it to appear before
starting an export. Capture can begin while the detail is still loading.

## Forecasts and the point inspector

Map one field at a time — temperature, feels like, relative humidity,
pressure, cloud cover, wind, gusts, precipitation, rain, snow or convective
available potential energy (CAPE). The Pacific replay also has pressure
anomaly and vapour transport. Add wind and isobars independently.
Use **Accumulation** for a trailing 1, 3, 6, 12, 24, 48 or 72 hours where
the period spans whole model steps. A missing step leaves a gap. The same
grid drives animation and inspection. Provider-rendered tiles are separate
overlays.

| Source | Coverage and interpretation |
| --- | --- |
| [NOAA/NCEP GFS replay](https://registry.opendata.aws/noaa-gfs-bdp-pds/) | 19 November 2024, 00 UTC run, +3 through +72 h. The 121 × 69 grid spans 160–100°W and 34–68°N at 0.5°. Rain and snow estimates use end-of-step frozen fraction and a 10-to-1 snow ratio. Missing frozen fractions use a linear split from snow at 0 °C to rain at 2 °C. |
| **BC replay** | ECCC GEM seamless and CAMS PM2.5 via Open-Meteo on the same 9 × 7 sample covering 140–109°W and 45–61°N. The 72 hourly times start at 19 UTC on 28 December 2026. The initial time is 19 UTC the next day. Live station readings keep their own timestamps. |
| **Prince George HRDPS** | Local ECCC archive, 29 December 2026, 00 UTC run. Compare wind and relative humidity at 03, 06 and 09 UTC. Temperature stays at 2 m. See [the Prince George replay](#prince-george-hrdps-replay). |
| **HRDPS 2.5 km** | Online [ECCC continental GRIB2](https://eccc-msc.github.io/open-data/en/msc-data/nwp_hrdps/readme_hrdps-datamart/) via Dynamical. Three valid times over six hours for 10 m wind and mean sea-level pressure. See [loading the Canadian grid](#loading-the-canadian-grid). |
| **GFS 0.5°** | Direct NOAA GFS wind for the selected level and mean sea-level pressure. Temperature, relative humidity and [one-time 3D profiles](#load-gfs-humidity-in-3d) load on demand. Ten three-hour frames span one step before the nearest valid time through the next 24 hours. The newest eligible six-hourly run must be at least five hours old. Wind and pressure transfers are typically 9–11 MB per level, limited to 14 MiB and 40 requests. |
| [Open-Meteo map](https://open-meteo.com/en/docs) | A 9 × 7 sample across a requested area on one side of the dateline. Starts with 24 previous hours and up to 48 hours including the current hour. Choose a longer [forecast range](#forecast-range-and-model-coverage) where available. Pan and reload to change area. Zooming in adds no samples. |
| **Map grid** | Pick a point or search by coordinates or name. The inspector and map share bilinear sampling. Drag the chart to move the timeline. Incomplete accumulations, missing samples and pressure levels below ground stay blank. |
| **Inspect → Forecast** | Sends coordinates rounded to 0.01° to Open-Meteo. Compare two models over up to five days by default, extendable by model. CSVs retain model, UTC time, sampling method, interval and metric units. |
| **Inspect → ECCC nearby → Load nearby** | For points at 48–70°N and 141–110°W, request the nearest reporting station and City Page forecast within 100 km. These reports keep their own times during map playback. |

[ECCC station reports](https://eccc-msc.github.io/open-data/en/msc-data/obs_station/readme_obs_insitu/)
combine records from the same UTC hour. The query
uses the previous hour until 20 minutes past the hour. Reports expire
after two hours. The experimental
[City Page](https://eccc-msc.github.io/open-data/en/msc-data/citypage-weather/readme_citypageweather/)
service can fall back to the
[Esri Canada relay](https://www.arcgis.com/home/item.html?id=d4ed1027104447548e13d8767af2ca1e).
Check the update time. City reports carry a warning after 12 hours and
expire after 24. A city forecast cannot replace a missing observation.

Expand **Monthly climate** in the point inspector to request
[NASA POWER](https://power.larc.nasa.gov/docs/services/api/temporal/climatology/)
MERRA-2 monthly means for 1991–2020 at coordinates rounded to 0.01°.
The chart shows mean 2 m temperature and monthly extremes. The table adds
2 m humidity and 10 m wind. The selected forecast instant appears alongside
the means only for a matching UTC month and height. These gridded means
give seasonal context. They cannot establish a local station normal or
anomaly for a specific hour.

**Forecast → Pressure anomaly** on the Pacific cyclone replay subtracts
[WeatherBench 2’s](https://weatherbench2.readthedocs.io/en/latest/data-guide.html#era5-climatology)
smoothed 1990–2019 ERA5 reference for the same UTC day of year and hour.
The reference is interpolated between six-hour steps and from 1.5° to
the 0.5° GFS grid. At 46.5°N, 132°W on 20 November 2024 at 00 UTC the
forecast was 943.8 hPa, 69.5 hPa below the reference. Isobars still show
absolute pressure. The inspector chart shows the zero line. Its CSV includes
the baseline, credit and source. If the ERA5 reference or vapour transport
file fails to load, the other replay fields remain usable. Choose
**Forecast → Retry replay fields** to try the missing files again.

In **GFS 0.5°**, select **Temperature** or **Humidity** to load that
field at 2 m or at the chosen pressure level. Each extra field uses up to
10 requests and 4 MiB. The Prince George replay also offers upper-level
humidity. Other grids use 2 m for temperature and humidity where supplied.
Pressure levels below terrain remain blank. The optional GFS fields
matched an independent ecCodes decode at 2 m, 925 hPa and 250 hPa over
ten forecast steps on the Pacific test grid.

Depending on the model, wind follows 10 m or 925, 850, 700, 500, 300, 250
or 200 hPa. GFS surface gusts are a separate model field and can be lower
than the 10 m wind speed. PGMaps [interpolates east and north components](../src/pages/dev-weather-studio/forecast/sample.ts)
before calculating speed, so opposing winds can cancel between grid points.
Open-Meteo grids derive those components from speed and direction.
Arrows point downwind. Barbs point upwind, rounded to 5 knots. Zoom and
speed change trail length, which cannot predict smoke transport. Isobars
use marching squares on mean sea-level
pressure. H/L labels mark grid extrema with a surrounding 2 hPa change.
**Extremes** marks the highest visible sample and, for temperatures,
pressure, pressure anomaly and humidity, the lowest. Uniform views have no labels.

### Forecast range and model coverage

**On the map**, choose one of the nine Open-Meteo models under **Forecast**.
Where offered, select **7 days** or **Max** in **Forecast range**, check
the estimated usage and press **Load forecast range**. This keeps the
same area and selects the forecast timeline. **Grid ends** shows the last
usable UTC hour. A model change, **Reload for current map area** or opening
a saved scene resets the range to 48 hours. **Retry** repeats a failed
extended request. Direct GRIB downloads, archives, air forecasts and
provider tiles keep their own time ranges.

**At a point**, choose **Inspect → Forecast**. A duration change requests
that location immediately. Drag the chart independently of the map.
The longer of two models sets the maximum duration. Each series stops at
its own coverage limit and the CSV leaves missing values empty. Changing
location or model, or closing the inspector, resets the duration.

These [request limits](../src/pages/dev-weather-studio/forecast/horizons.ts)
include the current hour. The last column gives usable hourly slots at
Prince George (53.91°N, 122.75°W) at 03 UTC on 30 December 2026.
Actual coverage varies with the run and field. Open-Meteo interpolates
some coarser model steps to hourly values.

| Open-Meteo model | Longest request | Hours received in this check |
| --- | --- | --- |
| Best match and GFS | 16 days | 376 of 384 |
| ECMWF IFS 0.25° | 15 days | 346 of 360 |
| ECMWF AIFS | 15 days | 352 of 360 |
| ICON | 7.5 days | 166 of 180 |
| GDPS and GEM seamless | 10 days | 226 of 240 |
| RDPS | 3.5 days | 76 of 84 |
| HRDPS | 2 days | 40 of 48 |

The point inspector also offers GFS and ICON seamless. They matched
their global counterparts’ durations in that check. AIFS lacked gusts
and CAPE. GEM seamless CAPE ended after 40 hours. PGMaps removes empty
trailing hours and leaves gaps within each series.

Live Open-Meteo weather grids include 47 prior hours. The timeline shows
24 for comparison with delayed observations. The earlier 23 support
trailing totals. The [cache](../src/pages/dev-weather-studio/forecast/load.ts)
expires after ten minutes or at the next UTC hour. Each location counts
against provider quotas. Allow up to 60 seconds for the default grid or
90 seconds for longer requests.
Open-Meteo forecast and air grids reject a current-hour timestamp more
than two hours from the device clock. Check the device time before retrying.
Open-Meteo’s rain field covers large-scale systems. Total precipitation
also includes showers and snowfall.

A separate Open-Meteo GFS request over 134–113°W and 46–59°N returned 376
hours through 14 January 2027 at 18 UTC for all 63 points and 30 raw
variables. Across the 400 displayed hours including history, the studio
masked 13,837 wind samples at 925 hPa and 5,632 at 850 hPa where the
pressure surface was below ground. The provider reported 189
[API call units](https://open-meteo.com/en/pricing). The studio estimated
243, counting the full requested length. Separate browser checks used
repeated single-site responses with an intentional gap to test masking,
recovery, rate limiting and range resets.

### Load GFS humidity in 3D

1. On **Weather map**, frame a region and select **Forecast → GFS 0.5°**.
   Wait for the map grid. The [3D download](../src/pages/dev-weather-studio/forecast/gfsAtmosphere.ts)
   supports up to 40,000 grid points between 85°S and 85°N. For a larger
   area, zoom in and press **Reload for current map area**.
2. Choose a forecast time and press **Load 3D humidity**. This adds about
   12 MiB for that time, limited to 14 MiB, 23 requests and 90 seconds.
   On failure, use **Retry 3D humidity**. Inspect the layers with
   **Minimum humidity**, a vertical cut and **Wind**. A high relative
   humidity value cannot confirm cloud or rain.
3. Step manually to a different time and request its profile if needed.
   The [viewer](../src/pages/dev-weather-studio/useFrameDownload.ts)
   keeps one download in memory for the matching model run, grid and
   valid time. It hides mismatches immediately. Playback on the 2D map
   never requests a new profile.
4. Return to **Weather map** at the same time and pick a point. **Inspect →
   Map grid → Air profile** shows the surface and nine pressure levels.
   The rows are read-only. An arrow marks the map level when included.
   Charts, the climate comparison and CSV still use the multi-hour map
   fields. **Explore humidity in 3D** reopens the loaded profile.

The [NOAA/NCEP GFS snapshot](../src/pages/dev-weather-studio/forecast/gfsProfileFetch.ts)
uses humidity, wind and geopotential height at 975, 925, 850, 700, 600,
500, 400, 300 and 250 hPa. As in the Prince George replay, the viewer
interpolates between adjacent valid heights every 200 m. Here the display
ceiling is 12 km above sea level. The grid starts at sea level, or 600 m
below it if model terrain dips below −100 m. It leaves gaps below the
lowest valid pressure surface even where 2 m humidity is available.

The map excludes levels with pressure greater than surface pressure.
The profile also excludes equal pressures and any level at or below
model terrain. Near the ground, a valid map value can therefore have no
profile reading. Independent ecCodes and PyProj checks used the 19 November
2024 00 UTC run, valid at 09 UTC, over BC. All 124,740 displayed humidity
samples matched the reference computation, including gaps.

### Loading the Canadian grid

Zoom to a region in southern Canada. In **Forecast → Forecast model**, choose
**HRDPS 2.5 km** and press **Load HRDPS for this area**. After moving
the map, use **Reload for current map area**. The
[regional grid](../src/pages/dev-weather-studio/forecast/hrdps.ts)
is capped at 400 × 300 samples, so wide views lose detail. The attribution
shows sample spacing at the centre. The separate
**HRDPS** choice uses Open-Meteo’s 9 × 7 sample.
Choose it for 2 m humidity or upper-level winds.

The first time is the current UTC hour rounded down to a multiple of
three. The next two follow at three-hour intervals. The initial selection
is the closest of those times. The
[Dynamical mirror on Source Cooperative](https://source.coop/dynamical/eccc-hrdps-grib)
can lag by about ten hours. PGMaps [checks up to four six-hourly cycles](../src/pages/dev-weather-studio/forecast/hrdpsFetch.ts)
to find all nine files from one run, keeping the same valid times. Check
the run date. Each load requests the full GRIB2 fields before cropping,
typically 13–14 MB, capped at 18 MiB.

The [worker](../src/pages/dev-weather-studio/forecast/hrdps.worker.ts)
reads 10 m UGRD and VGRD on ECCC’s rotated 2,540 × 1,290 grid. PGMaps
[rotates](../src/pages/dev-weather-studio/forecast/hrdpsProjection.ts)
each contributing vector to true east and north before bilinear sampling.
Use **Wind overlay → Barbs**, **Arrows** or **Particles** to see the wind.
Mean sea-level pressure (PRMSL) converts from Pa to hPa. Missing wind and
pressure samples leave independent gaps. This path supplies no humidity,
gusts or upper-air fields.

For the 29 December 2026 12 UTC run, a separate ecCodes and PyProj check
compared the rotation with ECCC’s wind speed (WIND) and direction (WDIR)
valid at 22 UTC. Across 11,550 nodes at 2 m/s or faster, the median
direction difference was 0.08° after rotation and 24° before. A second
check used nine downloaded files at three valid times for 24 locations.
The browser test replayed those files, including the Prince George point
readout and CSV. These checks measure numerical agreement. Network
availability and forecast accuracy require separate checks.

### Prince George HRDPS replay

Choose **Prince George HRDPS** for a fixed [regional forecast](../src/pages/dev-weather-studio/forecast/interior.json).
The 121 × 97 samples span about 300 × 240 km around Prince George with
2.5 km spacing at the centre. At **Surface**, wind is at 10 m and relative
humidity at 2 m. On the map, choose 850, 700, 500 or 300 hPa to change
both wind and humidity. Try 700 hPa first. Pressure always refers to mean
sea level.

Pick a point on **Weather map** and open **Inspect → Map grid → Air profile**.
The table gives all 14 pressure surfaces plus near-surface values, model
terrain and surface pressure. Underlined levels set the map. Heights are
geopotential metres (gpm). Dashes indicate missing samples. The CSV
contains the selected level’s time series. At the grid centre (53.9114°N,
122.749°W), humidity rises from 61.5% to 76.8% at 2 m while falling from
75.6% to 45.3% at 500 hPa.

PGMaps rotates winds to east and north and resamples ECCC’s grid. The
archive includes wind, relative humidity and geopotential height on 14
pressure surfaces from 925 to 300 hPa. Every contributing source level
must lie above model terrain. Most of the 925 hPa surface lies underground,
so it contributes to vertical profiles and 3D, with no 925 hPa map.

In **Forecast**, choose **Explore humidity in 3D**. **Minimum humidity**
starts at 85%. Switch between **RH colours** and **White volume**.
The [3D volume](../src/pages/dev-weather-studio/storm/humidity.ts) interpolates
relative humidity by height between adjacent valid surfaces. It samples every
200 m from 0.1 to 10.9 km above sea level, rounded to half a percentage
point. Gaps remain open down to the ground, even with valid 2 m humidity.
The fraction at or above the threshold counts only cells with valid data. High
humidity alone cannot establish cloud cover, rain or radar reflectivity.

### Vapour transport and atmospheric rivers

Open **Forecast → Vapour transport** in the Pacific cyclone or jet replay.
Integrated water vapour transport (IVT) measures horizontal moisture flow
through a column of air. Its unit stays kg/(m·s) in both unit systems.
Changing the wind level or accumulation window leaves IVT unchanged.
At 00 UTC on 20 November 2024, the forecast maximum was 1,054 at 39°N,
128.5°W, south of the pressure minimum. Inspect the map grid for a time
series or CSV. Use **Rain** to see forecast rainfall.

**Atmospheric river candidates** is on by default for this field. Open
**IVT and candidate criteria** to review the rules. Each frame is assessed
separately. PGMaps groups adjacent grid samples sharing an edge at or above
250 kg/(m·s). The farthest two must be over 2,000 km apart, with lengthwise
spread more than twice the crosswise spread. Dashed outlines touch a gap
or grid edge. All 18 qualifying frames in this replay touch an edge.
The [experimental method](../src/pages/dev-weather-studio/fields/rivers.ts)
draws on [Rutz et al.](https://doi.org/10.1175/MWR-D-13-00168.1) and
[Guan and Waliser](https://doi.org/10.1002/2015JD024257). It omits wind
alignment and duration tests. A candidate carries no official classification.

PGMaps [integrates](../scripts/weather-studio/pacific-ivt.py) specific
humidity times horizontal wind over 17 NOAA/NCEP GFS pressure levels
from 300 hPa down to 1,000 hPa or the ground, whichever comes first.
It divides the vector integral by gravity and reports its magnitude.
The last partial layer uses the lowest above-ground flux. Missing required
samples leave gaps. The 24 steps use the replay’s 0.5° grid.

## Reading the 3D storm

[Radar with GOES](#pair-a-station-scan-with-goes) ·
[Camera and sections](#camera-and-sections) · [Radar and terrain](#radar-heights-and-terrain) ·
[Radar map](#radar-on-the-map) · [Humidity](#prince-george-hrdps-replay) ·
[Estimated clouds](#forecast-cloud-estimates) · [Satellite](#goes-cloud-tops) ·
[Wind](#wind-in-the-3d-replays)

**Radar** supports [NOAA NEXRAD Level II via Unidata](https://registry.opendata.aws/noaa-nexrad/)
and a bundled [NOAA Multi-Radar Multi-Sensor (MRMS)](https://registry.opendata.aws/noaa-mrms-pds/)
mosaic. Each NEXRAD volume takes several minutes to scan. Its timestamp
is the first reflectivity radial. The Doppler sweep has its own interval.
MRMS uses the mosaic valid time.
Use **Radar → Replay → Radar replay** to change cases.

| Radar case | Source and vertical reference |
| --- | --- |
| [El Reno, Oklahoma](https://www.weather.gov/oun/events-20130531#elreno) | Nine KTLX scans on 31 May 2013 starting between 23:14 and 23:51 UTC. Heights above the antenna. A separate terrain strip shows ground elevations. |
| [Fraser Valley, BC](../src/pages/dev-weather-studio/radar-volume/fraser.json) | Six MRMS reflectivity mosaics on 15 November 2021 from 15:00:49 to 16:38:36 UTC. Heights above sea level. Mountain blockage and low-level gaps limit coverage. No Doppler velocity, rain totals or flood depths. |
| [Hurricane Milton, Florida](../scripts/weather-studio/milton-radar.ts) | Three KTBW scans of Tampa Bay and the Gulf on 9 October 2024, starting at 19:15:36, 19:22:56 and 19:37:32 UTC. Each lasts about seven minutes. Heights above the antenna (36 m above sea level). |

- **Station** requests up to 1, 3 or 6 V03–V06 scans in the three hours
  before a UTC time, typically 2–25 MB each. Choose one of
  [157 US and territory sites](https://www.ncei.noaa.gov/access/homr/file/nexrad-stations.txt)
  or enter a four-character ID. On the map, **Nearest** uses distance to
  the map centre. Check scan coverage and date availability. Under
  **Archive time**, pick Joplin (2011) or Milton (2024) and press **Load archive**.
  The scan panel links to the original Level II file when available.
- **Files** reads up to nine raw or gzipped WSR-88D AR2V volumes
  (V03–V06) from one radar, up to 96 MiB per file. V08 airport radar
  uses different beams and is unsupported. Decoding runs in the browser.

### Pair a station scan with GOES

1. Under **Radar → Station**, choose **Load latest** or set an archive
   time and press **Load archive**. Try KATX for the Pacific Northwest.
   If you started on the map, press **Open 3D storm**.
2. Pause on a scan. In **Volume**, press **Load GOES tops**. This requests
   one NOAA file listing and an ABI cloud-top file, typically about 2 MB
   in total. The file limit is 12 MB and the request times out after
   60 seconds. Toggle **GOES tops** to compare. Each new radar scan
   requires its own request.
3. Check both acquisition intervals. The first radar reflectivity
   measurement must fall inside the actual satellite acquisition. The radar
   may finish later. Gaps between satellite scans are possible. If NOAA
   publication lags, use **Retry GOES tops** or try an earlier radar scan.
   The radar remains available if matching fails.

[Eligible scans](../src/pages/dev-weather-studio/radar-volume/liveTops.ts)
must come from the public Level II station service. PGMaps verifies the
station, source URL, grid and antenna height. Local imports and Guam are
excluded. At and east of 106°W it uses GOES-16 from 2 April 2019,
then GOES-19 from 7 April 2025 at 15 UTC. Farther west it uses GOES-18
from 4 January 2023 at 18 UTC. Availability varies within these dates.

The [pairing](../src/pages/dev-weather-studio/radar-volume/pair.ts) takes
the nearest GOES sample at each radar column centre and leaves a gap
unless its quality flag is zero. Satellite spacing is about 10 km at
nadir and coarser toward the edges. There is no parallax correction or
estimate of cloud thickness.
PGMaps adds the site and feedhorn heights from the
[NEXRAD RVOL record](https://www.roc.noaa.gov/public-documents/icds/2620002U.pdf#page=105)
to locate the radar antenna above sea level. Radar heights remain relative
to that antenna. At least one valid top must be in the radar height range.
Others outside that range can still appear in column readings. A station
download does not include the bundled Milton case’s GFS winds.

### Camera and sections

- Focus the 3D scene. Drag or use arrows to orbit. Zoom with the wheel,
  pinch or **+/−**. Shift-drag or use **WASD** to pan. Click to inspect
  the strongest qualifying echo or nearest visible GOES top along the
  sightline. **Enter** samples the centre. **Escape** clears the reading.
- **Flight view** or **F** moves the camera into the scene. Drag or use
  arrows to look around, **WASD** to move, **E** to climb and **Q** to
  descend. Hold **Shift** to move faster. Shift-drag or use two fingers to
  move sideways and change height. **F** returns to orbit. **Home** resets
  the camera. A north-up inset appears when space permits.
- In flight, **R** requests a screen reader report at the camera, including
  position, altitude, sample, source and time. Press it again for an update.
  The [camera sample](../src/pages/dev-weather-studio/storm/flightOverlay.ts)
  ignores display cuts and opacity. **Radar here** gives dBZ at the camera’s
  height above the antenna or, in MRMS, sea level. **Cloud top** gives
  the GOES retrieval above sea level at the camera’s horizontal location.
  [Wind in flight](#reading-wind-in-flight)
  depends on the selected source.
- **Reflectivity** colours the volume by dBZ. **Clouds** illustrates its
  shape. Vertical scale and density only change the rendering. In
  **Volume → Cross-section**, **W–E** and **S–N** cuts hide the near
  side. **Level** hides higher layers.
- Select a column in the section plot, or focus the plot and press **Enter**
  or **Space** for its centre. Step across with **←/→**. In a **Level**
  cut or a vertical humidity or MRMS section, **↑/↓** also move between
  rows. Green in a humidity section marks model terrain. **Escape** or
  **Clear** dismisses the reading. The full column includes levels hidden
  by a cut. Radar reports
  peak reflectivity and the highest grid level meeting **Minimum echo**.
  Check for a grid-limit flag. The whole-volume echo top still uses 18 dBZ.
  GOES reports retrieved height only. In a forecast **Clouds** section,
  grey shows cloud cover at illustrative heights. Colours show estimated
  echoes. **Minimum echo** filters only the echoes. Select a column for
  the model’s low, middle and high cloud fractions or available total.
- El Reno, Fraser Valley, Tampa Bay radar, Prince George and online GFS
  humidity use [elevation grids](../src/pages/dev-weather-studio/storm/terrainSurface.ts).
  Hills can hide parts of the weather volume. **Places**, surface wind,
  core trails, selected columns and sections use the local ground height.
  If labels overlap, try a different camera angle. **Imagery** requests
  Esri tiles. Other cases and missing elevation grids use a flat reference.
  The [local Atlas](#using-the-local-atlas) adds geographic context to
  regional scenes, including those with a flat ground plane.
- The flight camera keeps at least 120 m above the displayed terrain.
  AGL means height above that local ground estimate. Elevation resolution
  and vertical references vary. Never use this clearance for navigation.

### Radar heights and terrain

**El Reno terrain.** [USGS 3DEP](../src/pages/dev-weather-studio/storm/ground.ts)
supplies the 480 × 384 elevation grid. Choose **Cross-section → W–E** or **S–N** to see
the [terrain profile](../src/pages/dev-weather-studio/storm/profile.ts)
as an SVG strip below the radar plot. Select a column for ground elevation
in metres above sea level and the strongest echo’s approximate height above
ground. The radar axis stays in kilometres above the KTLX antenna. Its reported site
elevation of 369 m plus 19 m antenna height gives about 388 m above sea level.
The terrain and radar elevation sources may use different vertical datums.

**NEXRAD.** The worker grids message 31 reflectivity using the nearest beam and range
gate, a 4/3 effective Earth radius and vertical interpolation in dBZ between
valid adjacent tilts at most 4 km apart. El Reno uses 112 × 112 × 45 cells
and Milton uses 144 × 136 × 45.
Station and file grids cover about 220 × 220 km at 176 × 176 × 48. Heights
run from 0 to 18 km above the radar antenna. The 18 dBZ echo top can be
limited by beam gaps or the grid ceiling. Clutter and melting precipitation
can also produce strong returns.

Separate MetPy and PyProj checks agreed within 0.25 dBZ at 6,331 interior
cells in the 23:32:59 KTLX scan and all 1,254,625 valid cells in the three
KTBW scans. All 58,752 KTBW Doppler cells matched, including missing and
flagged gates. These checks test gridding and rounding. They cannot measure
the radar’s physical accuracy.

**Coastal terrain.** The [Fraser Valley](../src/pages/dev-weather-studio/radar-volume/fraser-dem.json)
and [Tampa Bay](../src/pages/dev-weather-studio/radar-volume/milton-dem.json)
replays use NOAA ETOPO 2022 terrain at 0.005° spacing, roughly 500 m.
PGMaps bilinearly samples elevations relative to the EGM2008 geoid and
rounds to whole metres. The [viewer](../src/pages/dev-weather-studio/radar-volume/relief.ts)
shows cells at or below 0 m as water at sea level. This approximation
can include coastal lowlands. Use the shoreline for orientation only.
It cannot show tides, storm surge or flood extent. Radar playback can
continue without either terrain file.
A comparison across both grids found that WebGL and the CPU renderer
agreed on whether each of 49,152 viewing rays hit the terrain. This checks
the rendering calculation, independent of the accuracy of the ground model.

**Fraser Valley.** Each mosaic contains 26 constant-altitude
[MergedReflectivityQC](https://www.nssl.noaa.gov/projects/mrms/operational/tables.php)
grids at 0.01° spacing, cropped to 256 × 153 cells. From 0.5 to 3 km the
levels are 250 m apart, then 500 m through 9 km and 1 km through 12 km.
The [renderer](../src/pages/dev-weather-studio/radar-volume/fraser.ts)
repeats the nearest plane on a uniform grid, choosing the lower plane on
ties. Readouts retain source heights. Reflectivity rounds to 0.5 dBZ.
Missing data and areas without coverage stay transparent. In vertical
sections, a gold line traces the 512 × 306 terrain grid within the radar
height range. Select a cell to read ground elevation even below that range.

**Milton.** In **W–E** or **S–N**, a separate strip shows the 570 × 468
terrain grid on a fixed 0–120 m scale above sea level. The dashed line
marks the KTBW antenna at 36 m above sea level. The radar axis uses
kilometres above that antenna. Enable **GOES tops** for white cloud-top
marks on the section. PGMaps accounts for the antenna height when aligning
the two sources. Satellite parallax is uncorrected.
The first KTBW radial of each scan falls within the respective
GOES-16 acquisition starting near 19:10, 19:20 or 19:30 UTC. The radar
continues scanning after that satellite acquisition ends. Compare the
acquisition intervals before interpreting offsets between features. Try
the rainband near 27.02°N, 83.50°W. None of these scans meets the core
size and intensity criteria below.

### Radar on the map

**Show on map** in **Volume** or **Show scan on map** in **Radar** takes
the strongest echo in each column.
[Core trails](../src/pages/dev-weather-studio/radar-volume/cores.ts) link
edge-connected groups of at least 25 km² at or above 55 dBZ. The nearest
centres match across scans up to 12 minutes apart, up to 120 km/h. Splits
and mergers can shift trails. Tracks end at the last scan. **Cores** adds
these markers and trails in 3D.

On the 2D map, use **Radar → Column max → Open .pal file** for a local
GRLevelX reflectivity table. Under **WxTools palettes**, choose one of
six tables and press **Load palette** to request the file directly from
[WxTools](https://www.wxtools.org/). Retain the source and author credits.
The project stores links only. Check redistribution rights before sharing
a downloaded table. Both options accept dBZ tables up to 64 KiB. They affect the 2D map and
legend only. **Reset palette** restores the default colours. Custom tables
stay in this tab and are excluded from saved scenes.

**Velocity** shows NEXRAD Doppler radial speed from the lowest measured tilt in 2D.
Negative blue-green values indicate motion towards the radar and positive
orange values indicate motion away, in m/s. Each sample uses the nearest
ray and gate. Violet marks range-folded gates. Blanks lack measurements.
Speeds can wrap at the displayed Nyquist limit. There is no correction for
aliasing. Cross-beam motion cannot be measured from this single station.

**Station → Compare Level III products → Load Level III** requests the
latest NOAA product in the preceding three hours, or before an archive
time. Choose base reflectivity, radial or storm-relative velocity,
correlation coefficient, differential reflectivity, specific differential
phase or hydrometeor classification. **Split** compares another product
from the same volume when the tilts differ by less than 0.2°. Set a 60, 120 or 230 km
radius and point or use the arrows for readings. Storm-relative speeds
are knot classes. This sidebar snapshot stays independent of the Level II
map and replay. Try **Milton · 2024** with correlation coefficient and
base reflectivity. Level III archives vary by product and site. The El
Reno and Joplin cases predate this service’s coverage.

### Forecast cloud estimates

On the map, choose **Use forecast timeline** if another layer sets the
clock. Select a time and open **View forecast clouds in 3D**. Both views
use the same model times, including any extended Open-Meteo range. The
viewer estimates reflectivity from mean precipitation
rate `R` in mm/h using Marshall–Palmer `Z = 200 R^1.6`. It uses one forecast
step ending at the selected time, independent of the 2D accumulation window.
That is three hours for the Pacific replay and one hour for Open-Meteo.
Direct **GFS 0.5°** offers a separate [3D humidity view](#load-gfs-humidity-in-3d).
Neither direct GFS nor online **HRDPS 2.5 km** supplies the precipitation
fields for this cloud estimate.
Heights, vertical taper and cloud bands are illustrative. Rain and lightning
effects are simulated. The Canadian lightning layer maps observed density.
**Wind** uses the selected forecast level. Pressure-level heights assume a
standard atmosphere.

### GOES cloud tops

**GOES cloud tops in 3D** uses the last map area or a Pacific Northwest or
Gulf Coast preset. The map’s infrared timeline selects a matching ten-minute
[NOAA GOES-R](https://registry.opendata.aws/noaa-goes/) ABI-L2-ACHAF scan.
A browser worker reads HDF5 with h5wasm, projects sample coordinates onto
the satellite grid and keeps only good-quality cloud-top heights. Sampling
is about 10 km, capped at 256 × 256 cells. The surface spans 0–20 km above
sea level. Choose **Height** or **White clouds**, raise **Minimum top** or
click to sample the nearest cloud top. Missing retrievals stay open. Cloud
bases, thickness and radar reflectivity cannot be inferred from this product.
If the infrared timeline is unavailable, the viewer can check the last
three hours of NOAA files. Local cases cover six GOES-18 Pacific cyclone
scans from 00:00 to 00:50 UTC on 20 November 2024 and three GOES-16 Milton
scans from 19:10 to 19:30 UTC on 9 October 2024. These are nominal start
times. Each full-disk scan took about 9 minutes 31 seconds. The panel shows
the actual acquisition interval. A separate h5py and PyProj check of all
445,095 grid cells in these archives agreed on heights and missing values.

**Cloud-top change** compares two scans ten minutes apart over the same
area. In live mode, load them in order. Click the north-up inset or use
arrow keys to read both heights and their difference. Stripes show missing
pairs. Colours stop at ±3 km. The readout retains larger changes. The change
at a fixed location can reflect horizontal motion, different cloud layers
or retrieval error. It cannot measure vertical speed.

From the second scan onward, choose **Cloud-top change → Pattern motion**.
Select an arrow or use **Prev** and **Next**. Arrows show direction.
**Play** or **Position** moves the matched points across one ten-minute
interval. With reduced motion, use the slider. The height image holds
the earlier scan until the end, then switches to the later scan.

The [matcher](../src/pages/dev-weather-studio/satellite/motion.ts) compares
15 × 15 samples at whole-cell offsets on regional grids with 5–18 km
spacing. It requires 80% paired coverage, height variation, a distinct
correlation peak of at least 0.85, a reverse match and nearby agreement.
Only 9–18 patches per pair passed in the seven archive comparisons.
Changing clouds and parallax can shift a match by more than one grid cell.
These sparse estimates cannot establish wind, storm tracks or future motion.

### Wind in the 3D replays

In **3D storm → Volume**, enable **Wind** when available. The radar and
satellite cases below draw 10 m winds from independent sources.
Check **Valid**, the offset from the scan, and **Issued** when available.
Arrows show speed or speed / gust in km/h. Streaks move at an accelerated
rate. Reduced motion keeps the arrows.

| Replay | Wind source and timing |
| --- | --- |
| El Reno · KTLX | [NOAA/NCEP Real-Time Mesoscale Analysis](https://registry.opendata.aws/noaa-rtma/) (RTMA). The first four scans use 23 UTC on 31 May 2013. The final five use 00 UTC on 1 June, about 9–27 minutes after the first radial. No gusts. |
| Pacific cyclone · GOES-18 | NOAA/NCEP GFS 0.5°, 19 November 2024 00 UTC run, valid 20 November at 00 UTC. All six scans use that forecast, up to 50 minutes earlier than the nominal scan time. |
| Hurricane Milton · GOES-16 | NOAA/NCEP GFS 0.25°, 9 October 2024 12 UTC run, valid at 19 UTC that day. The same forecast precedes the three nominal scans by 10–30 minutes. |
| Hurricane Milton · KTBW | The same GFS forecast as GOES-16, valid about 16–38 minutes before the first radar radial. |
| Prince George · HRDPS | ECCC 10 m wind follows the model terrain at each forecast time. |

El Reno uses the nearest analysis within 30 minutes of the first radial.
PGMaps rotates the 2.54 km grid’s wind components to east and north, then
uses bilinear interpolation on 37 × 37 geographic nodes. These data cannot
resolve tornado-scale winds. GOES replays use a fixed forecast per case. Surface
gusts are a separate model field and can be below the 10 m speed. No wind
is inferred from the scans or interpolated in time. If a wind file is
unavailable, the underlying scan remains usable.

### Reading wind in flight

The camera readout gives speed in km/h and, where space permits, the
direction wind blows **from**. Arrows point downwind. The camera can
report wind at a different height from the arrows.

- **Bundled GOES Pacific, GOES Milton and KTBW radar** use a separate [GFS profile](../src/pages/dev-weather-studio/radar-volume/upperWind.ts)
  from the same forecast grid, run and valid time as that case’s 10 m
  wind. The readout works with arrows off. It gives the pressure levels
  bracketing camera height. The profile stays fixed while the scans
  advance. At KTBW the viewer adds the radar’s 36 m elevation to the
  antenna-relative camera height. Use **Retry GFS wind profile**
  in the satellite panel, or reopen the case if the file fails.
- **Prince George** uses HRDPS wind on the same 14 pressure surfaces as
  humidity. This profile changes with the forecast.
- **Online GFS 0.5° humidity** uses the nine levels of the loaded snapshot.
  Arrows follow the model surface at 10 m. Flight samples wind aloft from
  the same run and time.
- **Forecast clouds** use the nearest available model pressure level at
  the camera’s grid cell. International Standard Atmosphere (ISA) heights
  can differ from actual heights by hundreds of metres. The arrows stay
  at the level you selected.
- **Other radar and live GOES** have no wind profile. El Reno offers only
  the separate RTMA surface analysis. A missing profile or sample leaves a
  gap. Climbing beyond the available levels gives no wind estimate.

The bundled GFS profiles use 975, 925, 850, 700, 500, 300, 250, 200, 150, 100,
70 and 50 hPa. For GFS and HRDPS profiles, PGMaps masks levels below model
ground and bilinearly samples wind components and geopotential heights at the camera
location. Geopotential metres approximate altitude above sea level. PGMaps
interpolates the two wind components by height between adjacent valid
surfaces only. It never fills gaps or mixes in the 10 m wind.

## 3D city scenarios

Select **3D city** or open `/dev/weather-studio?scene=city`. Vancouver
opens with an example wind from 240° at 40 km/h. The buildings and ground
come from maps. Wind and rain can use an [hourly forecast](#use-a-city-forecast).
**Street flow, ponding and shaking are simulations.** These scenarios cannot
establish flood risk, structural safety or actual street conditions.

1. Open **Location** for Vancouver or Prince George. Only these exact
   centres use bundled data. Elsewhere, choose **Use map pin** if you
   inspected a point, enter decimal latitude and longitude, or search by
   name through Open-Meteo. The selected square requests OpenFreeMap and
   Mapzen tiles online. Coverage varies within the 85°S–85°N range.
   Dense areas can exceed the [vector limits](../src/pages/dev-weather-studio/city/vector.ts).
2. Focus the scene. Drag or use arrows to orbit. Right-drag or press
   **Shift + arrows** to pan. Scroll, pinch or use **+/−** to zoom.
   Press **Home** to reset. Select the compass
   (**Face north**) to align the view or **View city from above** for
   an overhead camera. If WebGL 2 fails, the north-up 2D plan opens.
   Zoom in first, then pan with arrows or **Shift + arrows** for finer steps.
3. Select a street for wind or depth, or a building part for its height
   and simulated sway in **Quake**. Ground elevation and height above
   ground are separate readings. Choose **Inspect centre** or press
   **Enter**. The visible reading updates during playback. A screen reader
   reports one snapshot with simulation time and offsets from the scene
   centre per selection. Press **Enter** again to update it. **Escape**
   clears the reading, or exits presentation if active.
4. **Day** and **Night** change lighting. Drag **Simulation time** to
   pause and inspect a moment. Play at 0.25× to 4×. Reduced motion starts
   paused. Toggle **Wind speed colours**, **Surface water depth** or
   **S-wave arrival** to reveal the map below.

| Mode | Try this | What the display means |
| --- | --- | --- |
| [Wind](../src/pages/dev-weather-studio/city/wind.ts) | Set **Wind from** to 0° for wind blowing south. Change **Background wind** and inspect an open street. | Steady horizontal flow bends around solid footprints. Enclosed courtyards stay still. The model caps speed at three times the background wind and omits hills, vertical motion, drag and turbulence. |
| [Rain](../src/pages/dev-weather-studio/city/rain.ts) | Vary **Rain rate** and **Surface loss** in mm/h. At 1×, one second plays one minute of the hour. Read ground depth in mm. | Rainfall, drained water and losses are cumulative volumes in m³. Stored water is the current volume. Roofs shed to their edges. Mapped water and square edges drain outward only. Coarse terrain and blocked courtyards can trap unrealistic pools. Sewers, kerbs and river inflows are absent. |
| [Quake](../src/pages/dev-weather-studio/city/quake.ts) | Set **S wave toward** and **Excitation**. Select a roof and step by 0.1 seconds around the 2-second mark. | A synthetic wave travels at 500 m/s and reaches the centre at 2 seconds. Each part has a height-dependent period and 5% damping. Roof sway is enlarged 50×, limited to 8 m or 10% of height, whichever is less. The 24-second loop is independent of USGS events. |

### Use a city forecast

In **Wind** or **Rain**, select **Use forecast**. This optional request
sends the centre coordinates rounded to four decimal places to
[Open-Meteo Best match](https://open-meteo.com/en/docs). Choose one of
up to 24 hourly values from the nearest model cell and press **Apply**.

- **Wind at 10 m (UTC)** starts at the current hour. It sets background
  speed in km/h and the direction the wind comes from, in degrees
  clockwise from north.
- **Rain hour ending (UTC)** starts with the next hour end. It adds rain
  and showers in the preceding hour, excludes snow and applies that amount
  as a uniform rate in mm/h. **Surface loss** stays at your chosen value.

**Retrieved** shows when the forecast was downloaded. The scene caption
and export show the applied forecast’s valid date and time in UTC. The
simulation holds one regional input across the square. Playing the clock
does not fetch or advance the forecast. Missing values, winds above
150 km/h and rain rates above 250 mm/h cannot be applied. Use **Refresh**
before applying data loaded an hour or more ago. Editing an applied
value clears its source label. Changing locations resets forecast inputs
to the example defaults.

### City data and capture

PGMaps captured both 1 km squares on 29 December 2026. **Methods & controls**
links to the [data notes and licences](../public/weather-studio/cities/README.txt).

- **Prince George** uses [municipal outlines](https://www.arcgis.com/home/item.html?id=2f515830cc0843cc857ae2dea9ad5e5b)
  with city-reported heights of 2.1–40.5 m above ground. Clipping 461
  outlines produced 462 parts. OpenStreetMap supplies streets, parks and
  water separately.
- **Vancouver** has 803 OpenStreetMap building parts. Of these, 516 likely
  use storey estimates or a 5 m default. Other heights are unverified.
  [OpenMapTiles](https://openmaptiles.org/schema/#building) also supplies
  buildings for online locations. Road widths are illustrative.
- **Both sites** use Mapzen terrain tiles last modified in 2017. Pixel
  spacing is about 25 m in Vancouver and 22.5 m in Prince George. The
  129 × 129 elevation grid adds no survey detail. Wind and rain use
  128 × 128 cells about 7.8 m wide. A narrow street can close or a roof
  edge can fall in an open cell.

Choose **Present** to hide controls and **Escape** to return. Under
**Export → Capture**, choose **Save PNG** or play the scenario, press
**Record**, then **Stop & save**. Keep the tab visible. Video is silent,
up to 24 fps in WebM or MP4 depending on the browser. Captures include
the scenario, elapsed time and credits. **Save PNG** includes the
OpenStreetMap copyright URL, the municipal licence statement for Prince
George and the source time for any applied forecast. A browser screenshot
may omit some notices. Check the [publication credits](#deployment-and-reuse)
before sharing either.

## Overlay sources

The [imagery catalogue](../src/pages/dev-weather-studio/imagery/catalogue.ts)
contains 69 products, their styles, units, legends and timing tolerances.
The [hazard catalogue](../src/pages/dev-weather-studio/hazards/catalog.ts)
links to issuing agencies. Canadian forecast layers, radar sites, station
reports and city forecasts come from `src/lib/weather`, which the
`/dev/weather` page reads too. The page queries these services directly. A
catalogue entry can remain configured through a provider outage.

With a CAMS aerosol field over a forecast colour layer, expand the map legend for
both scales. Exports include both when space permits. If the second scale
is missing, try a larger view or hide CAMS to export the forecast alone.

| Layer | Product, timing and limits |
| --- | --- |
| Canadian forecasts and radar | [ECCC MSC GeoMet](https://eccc-msc.github.io/open-data/en/msc-geomet/wms/) WMS. The 35 forecast choices cover 13 fields including smoke, waves and sea temperature. Layer capabilities supply times and the model run when available. Rain and snow rates, radar blind spots and lightning density have separate histories. |
| Imagery → Canadian radar sites | Choose among 32 sites for [ECCC Datamart](https://eccc-msc.github.io/open-data/en/msc-data/obs_radar/readme_radarimage-datamart/) rain or snow rates (DPQPE) or CAPPI scans at 1.5 or 1.0 km. **Recent scan** allows six minutes for publication. **Use map time** rounds down to the six-minute scan within about 30 days of the present. The image stays fixed in the sidebar during playback and is excluded from exports. |
| US radar | NOAA NWS base reflectivity mosaics for the contiguous US and Alaska. Reflectivity in dBZ differs from a surface rain rate. |
| NOAA imagery and lightning | [nowCOAST](https://nowcoast.noaa.gov/) supplies hourly global water vapour and daylight mosaics, five-minute regional GOES water vapour over the US and adjacent oceans, and 15-minute strike density across the Americas on an 8 km grid. Density cannot locate individual strikes. |
| Satellite and ocean | [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) imagery includes GOES East/West and Himawari infrared, GOES West GeoColor and visible, VIIRS colour, MODIS temperatures and aerosol optical depth, AIRS dust score and GHRSST MUR sea surface temperature and anomaly. Daily passes may be incomplete. IMERG is a half-hourly satellite precipitation estimate that can arrive hours after radar. |
| Aerosol type | Daily NOAA-21 VIIRS Deep Blue identifies dust, smoke, high-altitude smoke and fire-generated thunderstorms. Night or cloud cover can prevent a retrieval. The classes give no precise height or surface concentration. |
| Land observations | [NASA HLS](https://hls.gsfc.nasa.gov/) displays 30 m USGS Landsat 8/9 (L30) and Sentinel-2 (S30) true colour through GIBS tile level 12. Select up to 240 published UTC dates per sensor. Clouds remain visible and unobserved areas stay transparent. Publication can lag by a week. Retain the modified Copernicus Sentinel data credit and acquisition year for S30. |
| Meteosat | [EUMETView](https://view.eumetsat.int/) WMS serves a three-hourly infrared mosaic excluding the poles, 15-minute infrared images over Europe, Africa and the Atlantic and Indian oceans, cloud heights and daytime convection colour. Five-minute optical lightning covers Europe and Africa. |
| Storm cells | Select a 15-minute Meteosat detection over Europe, Africa or the Atlantic to inspect its growth stage, minimum and mean infrared brightness temperatures and cloud-top pressure. EUMETSAT’s NWC SAF product supplies these via WFS. Cold cells can be decaying. |
| El Niño and La Niña | **Show on map** outlines a [NOAA Niño region](https://www.ncei.noaa.gov/access/monitoring/enso/indicators/sst). Inspect two, five or ten years of monthly sea temperatures or departures from 1991–2020. ONI and relative ONI cover overlapping three-month periods for Niño 3.4. **Full CSV** saves the entire series with each period’s centre month. PGMaps parses data embedded in NCEI charts without running provider code. |
| Marine forecast | In **Ocean**, choose **Sample centre** for 48 hourly [Open-Meteo Marine](https://open-meteo.com/en/docs/marine-weather-api) estimates. The selected sea cell can differ from the map centre. Wave, swell and wind sea directions indicate where waves come from. Current direction indicates where water moves. **Match map hour** selects a time within 30 minutes. Pan and resample to change locations. Coastal accuracy is limited. Do not use for navigation. |
| Dust and particles | [CAMS global via Open-Meteo](https://open-meteo.com/en/docs/air-quality-api) supplies [hourly PM2.5, mineral dust and aerosol optical depth](#dust-and-aerosol-forecasts). The separate ECCC FireWork PM2.5 layer uses GeoMet. |
| Air and smoke | [BC stations](https://catalogue.data.gov.bc.ca/dataset/01867404-ba2a-470e-94b7-0604607cfa30) load through the provincial CSV parser on selection or manual refresh. Hour-ending PST is fixed at UTC−8. Amber rings flag archive fallbacks, missing or future times and readings over three hours old. Select a live station for a 24-hour PM2.5 trace. With CAMS loaded, the chart compares station values with the model at matching UTC hours and leaves gaps where data are missing. NOAA HMS plumes use observation end times. Elevated smoke may never reach the ground. |
| BC AQHI | **Area AQHI and forecasts** reads BC’s published index, risk band and forecast periods on request. Use **Refresh AQHI** to update them. Choose an area or use the suggested point nearest to a station. Distance gives geographic context only. The province reports AQHI separately from each station’s PM2.5 concentration. |
| AQMap station archive | In **Air**, choose a network from the PGMaps snapshot generated 18 October 2025 at 01:44 UTC. Of 3,031 PurpleAir, FEM and Air Quality Egg stations, 2,813 have a PM2.5 reading. Station times lack a zone and stay separate from playback. EPA, ASCENT and SPARTAN supply locations only. BC stations have a separate feed. |
| Smoke and PM2.5 archives | Pick one [AQMap snapshot](#smoke-and-pm25-archives) in **Air**. It keeps its own date during playback. |
| Fires | NRCan reports and estimated seasonal burn areas use AQMap’s sources. The fallback covers BC Wildfire Service incidents and perimeters only. NOAA HMS heat detections can include prescribed or agricultural burns. |
| Fire danger snapshot | [Esri Canada’s CWFIS relay](https://www.arcgis.com/home/item.html?id=3d07bbe91b59419783f0582ad95c5aa1) supplies generalized polygons in five possible classes. Provincial interpretations vary. Refresh manually. The relay reported 363 polygons dated 8 December 2026 and a maintenance pause until January 2027. The displayed date is the relay update. The CWFIS issue time is unknown. The layer stays fixed during playback. |
| Warnings and fronts | ECCC alert areas can fall back to the [Esri Canada relay](https://www.arcgis.com/home/item.html?id=e09a885562784684b7d0098caf2962df). US NWS watches and warnings include a tornado filter. The NWS fallback covers polygon alerts only. NOAA WPC fronts follow daily forecast charts by UTC day. Line orientation does not indicate motion. |
| Norway alerts | [MET Norway](https://api.met.no/weatherapi/metalerts/2.0/documentation) land and marine alerts include active and upcoming events. Sync to the map time to filter by validity interval. **View Norway alerts** fits the reported areas. Refresh manually. |
| Tropical systems | NOAA NHC development areas, tracks and cones cover the Atlantic and eastern and central Pacific. Hazards can extend beyond the centre-track cone. Coastal watches and warnings and available 34, 50 and 64 knot wind radii show for one six-hour advisory cycle. Milton uses the [NHC archive](https://ftp.nhc.noaa.gov/atcf/archive/2024/) for retrospective best track through 8 October 2024 at 12 UTC, then the advisory forecast and 34, 50 and 64 knot wind radii where reported. |
| Tropical axes | **ITCZ & tropical waves** traces approximate lines from published NHC coordinates. [Tropical analyses and charts](#tropical-analyses-and-charts) explains feed gaps and how to compare the analyses with forecasts. |
| Earthquakes | Filter the [USGS weekly feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) by magnitude and origin time. [Compare depths in 3D](#reading-the-earthquake-view) or request ShakeMap intensity contours where available. |

### Dust and aerosol forecasts

Choose **Air → CAMS air forecast** on the map. One [CAMS global
request](../src/pages/dev-weather-studio/air/cams.ts) covers 63 locations
on a 9 × 7 grid in the selected forecast area. Native model spacing is
about 45 km. Bilinear interpolation smooths the display. Field and time
changes reuse the same response.

| Field | How to read the map |
| --- | --- |
| **PM2.5** | Modelled fine particles near the surface in µg/m³. Smoke is one possible source. |
| **Dust** | Modelled near-surface mineral dust in µg/m³. Some dust particles are larger than PM2.5. |
| **AOD** | Unitless aerosol optical depth measures how much particles scatter and absorb light through the entire atmospheric column. A high value can come from particles far above the surface. |

The CAMS timeline covers 24 past hours and 48 hours including the
current hour. On another timeline the nearest CAMS frame must be within
30 minutes. Extending a weather forecast leaves this window unchanged.
Unavailable dust or AOD products are disabled and missing samples stay
transparent. The BC replay and BC station comparisons use PM2.5 only.
The station comparison requires an exact UTC hour match, even with Dust
or AOD on the map.

For a satellite comparison, use daily MODIS aerosol optical depth, AIRS
dust score or VIIRS aerosol type under **Imagery**. Satellite passes and
model hours can differ. An elevated aerosol layer can coexist with low
surface concentrations. Wind trails alone cannot attribute a plume to a fire.

A live check across 27°W–12°E and 8–34°N returned all 13,608 requested
values (63 locations × 72 hours × 3 fields). At 03 UTC on 30 December
2026 the model samples ranged from 0 to 1,710 µg/m³ for dust, 1.1 to
132.2 µg/m³ for PM2.5 and 0.02 to 0.54 for AOD.

### Smoke and PM2.5 archives

Enable **Air → Smoke and PM2.5 archives**, choose one of the [stored
products](../src/pages/dev-weather-studio/air/smokeArchives.ts) and
press **Fit smoke** or **Fit PM2.5**. **Snapshot** opens the underlying
file. Moving the timeline does not change or refresh the archive. For a
time series, use CAMS or the separate GeoMet FireWork overlay.

| Option | Source and valid time in UTC |
| --- | --- |
| **Visible smoke** | [NOAA HMS](https://www.ospo.noaa.gov/Products/land/hms.html#maps) on 17 June 2026. The four windows are GOES West 12:00–15:00 and GOES East 15:00–17:00, 17:00–20:00 and 20:00–23:30. The 126 polygons describe visible plume density. Smoke may be aloft. |
| **ECCC · Smoke contours** | [ECCC smoke](https://eer.cmc.ec.gc.ca/mandats/AutoSim/Fire/) from the 18 June 2026 12 UTC run, valid at 14 UTC. Ten thresholds show smoke PM2.5 at 1 m above ground. |
| **RAQDPS · Native PM2.5** | [ECCC RAQDPS](https://weather.gc.ca/firework/index_e.html) from the 23 June 2026 12 UTC run, valid at 17 UTC. These polygons classify total surface PM2.5 from all sources on the native 10 km grid. Colours mark 11 lower limits. Values below 1 µg/m³ are hidden. |

PGMaps stores the two smoke files in `public/data/smoke`. The RAQDPS
polygons come from the pinned `vendor/bcdatamapper` submodule. For a local
build missing `public/data/aqmap/modelled-pm25-native-vector.geojson.gz`,
check the submodule checkout, run `npm run data:sync-from-bcdatamapper`
and press **Retry**. Studio uses the native polygons from AQMap’s
snapshot pair. Its GeoMet overlay follows the provider’s published
timeline separately.

### Reading the earthquake view

In **Hazards → Earthquakes**, choose **1 hour**, **24 hours** or **7 days**
(default). Set **Minimum magnitude** from M2.5 to M7.0 in steps of 0.5.
The map, event list, depth profile and 3D view share the [same filters](../src/pages/dev-weather-studio/hazards/selection.ts).
Changing them reuses the weekly feed. The threshold applies before
rounding. Larger circles indicate higher magnitudes. Colour groups
depths under 70 km, 70–300 km and over 300 km. Grey means depth unknown.

**Latest available** ends the window at the USGS feed timestamp. A linked
timeline ends it at the selected map time. Events count when their origin
is after the start and at or before the end. **Partial** marks a window
cut short by the start of the feed. A time outside the week hides events.
**Older report** flags a feed more than 30 minutes old. Refresh for newer
reports. USGS revisions can postdate the selected map time.

For example, USGS generated a snapshot at 03:20:51 UTC on 30 December
2026 with 365 entries. Six magnitudes were 2.45–2.48. Applying M2.5+
left 359 earthquakes over seven days, 34 in 24 hours and none in one hour.
A browser check at 03:28 UTC confirmed those counts. Raising the 24-hour
threshold to M5.0 left four events. At M5.5 the map cleared the events
and the selection.

Select an event or use **Choose an earthquake**. The [USGS report](../src/pages/dev-weather-studio/hazards/earthquakes.ts)
includes magnitude type, depth, felt reports, community intensity (CDI),
ShakeMap peak intensity (MMI), PAGER impact, review status and update
time where available. Estimated energy uses `10^(1.5 M + 4.8)` joules
and is approximate across magnitude scales. A tsunami product flag calls
for checking the current official bulletin. **ShakeMap contours** requests
the agency’s estimated intensity separately. The map grid maximum can
include offshore locations.

On the map, enable **Fault sections**
and choose **View fault coverage**. Click a solid lilac line for its section
ID, dip (plane angle) and rake (slip direction) where available. Dashed
amber lines belong to the separate **Plate boundaries** layer.

The [fault query](../src/pages/dev-weather-studio/hazards/faultSections.ts)
requests two USGS 2023 National Seismic Hazard Model datasets online,
[western US](https://doi.org/10.5066/P9AWINWZ) and
[Alaska](https://doi.org/10.5066/P97NRR0F), both CC0. It omits proxy
geometries. Coverage in BC is sparse. These modelled traces show neither
current activity nor observed ruptures. Distance alone cannot identify
which fault caused an event.

**Depth profile** combines all directions by distance from the epicentre.
For an event with a reported nonnegative depth, choose **3D earthquake
view**. Drag or use arrow keys to rotate. Choose a 100, 250, 500 or
1,000 km radius and switch between true and exaggerated depth. Events
with reported depths appear on a local plane centred on the epicentre.

**Wave illustration** uses constant P and S wave speeds of 6 and 3.5 km/s
in uniform rock. Play or scrub seconds since the selected event on its
own clock. These fronts cannot predict local arrival times or shaking.

### Hurricane Milton guidance

**GEFS tracks** shows the 30 perturbed tracks, control and published mean
from NOAA’s 8 October 2024, 12 UTC model cycle. The archive contains
six-hourly centres through 120 hours. At the first advisory display time
of 15 UTC, the latest available model point is 12 UTC. Dots advance to
the previous or matching sample. Track spread cannot be read as a
probability or used to construct the official NHC cone.

**Wind convergence** uses the [NOAA/NCEP GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/)
10 m marine winds from 8 October 2024 at 12 UTC. Click over water to inspect
them. The 1° grid spans 145°W–10°W and 5°S–35°N. PGMaps uses bilinear
interpolation in space only, at nine forecast times from 8 October 15 UTC
to 13 October 12 UTC. Positive values mean inflow. Storms and fronts can
cause this too. Only the NHC analyses identify the intertropical convergence
zone (ITCZ) here.

### Tropical analyses and charts

In **Hazards**, enable **ITCZ & tropical waves**. Use **Hurricane Milton**
to switch between the archived case and online sources.

- **Milton replay** pairs each forecast step with the latest eligible Atlantic
  and eastern Pacific [NHC discussions](../src/pages/dev-weather-studio/hazards/tropicalArchive.ts)
  by nominal bulletin time. Select a line for its earlier surface analysis
  time. These are retrospective updates as the storm developed. Gaps in
  reported coordinates stay open.
- **Wave motion** estimates where an Atlantic atmospheric wave’s northern
  limit would move in six hours. Orange dots indicate a single reported
  limit. Orange lines require both ends. Gold trails join consecutive
  six-hour reports for up to 24 hours. Pink dots apply the reported speed or range
  due west at fixed latitude. This starts at analysis time and can end
  before the discussion. PGMaps skips uncertain directions, speeds and
  timing. Select a wave to compare an earlier estimate with the next report.
- **Live analyses** refresh every 30 minutes. Studio reads Atlantic TWDAT
  and eastern Pacific TWDEP discussions less than eight hours old through
  [Iowa State’s AFOS text service](../src/pages/dev-weather-studio/hazards/nhcText.ts).
  It skips both during the [NWS pause](https://www.weather.gov/media/notification/pdf_2026/pns26-78_Pause_EP_and_AT_TWD.pdf)
  from 1 December 2026 until 3 May 2027.
- **Eastern Pacific fallback** applies during the pause or when TWDEP is
  unavailable. Studio requests [high seas bulletin HSFEP2](https://api.weather.gov/products/types/HSF/locations/EP2)
  from NWS, then tries Iowa State if needed. It uses only the dated
  convection analysis from a bulletin less than six hours old. No Atlantic
  fallback is available.
- **NHC marine charts** opens original NOAA/NWS Tropical Analysis and
  Forecast Branch surface forecasts for the [eastern Pacific](https://www.weather.gov/marine/hawaii)
  or [Atlantic](https://www.weather.gov/marine/gulf) outside the Milton
  replay. Choose +24, +48 or +72 hours and the 00 or 12 UTC valid hour.
  Read each chart’s printed **ISSUED** and **VALID** dates. These online
  images update independently and stay outside the map clock and exports.

## Present and record

These controls apply to the weather map and 3D storm. [3D city](#3d-city-scenarios)
has separate capture controls.

Set a headline and optional current clock, separate from the data’s time.
**Save view** twice to create a camera tour. **Tour caption** replaces the
headline during the selected view. Map annotations follow geographic
locations. Storm annotations stay on screen. Reverse a hand-drawn front to
change the symbol side.

**Export → Camera tour → Save tour JSON** saves positions, captions, timing
and scene type. Data and drawings stay out of the file. Use **Load tour**
in the matching mode with a file up to 1 MiB. **Append tour** keeps the
current tour’s timing.

**Present** hides editing controls. PNG and video include the scene,
annotations and captions, excluding HTML controls and popups. **Record**
captures playback in real time using canvas capture and MediaRecorder.
Keep the tab visible. The browser chooses WebM or MP4. Choose a 24, 30
or 60 fps target. Actual speed depends on the browser and device.
Landscape, portrait and 4K presets resample the current view. Live GFS
humidity requires a loaded profile matching the current time for capture.
Try a smaller size or disable external imagery if capture fails.
If a raster layer has no complete frame or its replacement fails, refresh
or hide that layer before starting a new capture. During a live presentation,
**Held** identifies a previous image still on screen and gives its date or time.

Live recording defaults to **Silent**. For narration, select **Microphone** and press
**Record with mic**. This requires a secure origin, browser support and
permission to use the microphone. Audio goes into the local recording.

**Export → Capture → Open clean output** mirrors the scene, annotations,
time and credits in a silent local window. Allow pop-ups for PGMaps and
keep both windows visible. Move the output to another display or select
**PGMaps · Clean weather output** in OBS Window Capture. Output reaches
15 fps at up to 1920 × 1080 or 1080 × 1920. The 4K preset scales down.
The window holds the last live frame during replay export. Close it to stop
the feed.

### Export replay frames

Open **Export → Replay frames** in `cyclone`, `jet`, `smoke-replay`,
`hurricane`, `storm`, `clouds`, `interior`, `fraser` or `milton-radar`.
Finish drawing and stop any camera tour
or recording. On maps use Atlas without terrain, live layers or added
station and smoke archives. In 3D turn off auto-rotation, rain, lightning
and online ground imagery.

Choose **All frames** or every second, third or sixth step as available.
Selection always starts at the first step. If its rain or snow total is
incomplete, shorten the accumulation period or switch fields.

- **PNG ZIP** is the default. **Save ZIP** includes a PNG per selected
  step and `manifest.json` with UTC source times, credits, dimensions,
  title and camera. [The manifest](../src/pages/dev-weather-studio/presentation/replayZip.ts)
  counts timeline steps in `intervalSteps`. Under `sourcesUTC`, `scanStart`
  and `scanEnd` give the acquisition interval when available.
  Radar captions show UTC seconds. The manifest keeps milliseconds.
  `velocity` and `velocityEnd` date the Doppler sweep when shown.
  `goesScanStart` and `goesScanEnd` date the optional Milton cloud tops.
  MRMS has a single `radar` time. `forecast` and `forecastRun` separate
  forecast validity and issue. For Prince George, the frame’s `forecast`
  object lists the 3D pressure surfaces or the selected 2D levels.
  `wind10m` dates surface arrows and
  `upperWind` dates the flight profile. See `windRun` and `upperWindRun`
  for available forecast runs. `windSources` links to wind data. Milton
  advisory entries include active basin analysis times and wave estimates.
- **WebM video** creates a silent time-lapse. Choose 1, 2 (default) or
  4 fps and press **Save WebM**. Each selected step, including the last,
  gets equal screen time even when the source times are irregular. At
  2 fps the nine El Reno scans take 4.5 seconds. WebM needs HTTPS or
  localhost, WebCodecs and a VP8 or VP9 encoder that supports the frame
  size. Choose **PNG ZIP** if encoding is unavailable.

Both formats label frames in UTC and omit the wall clock and audio.
The [limits](../src/pages/dev-weather-studio/presentation/replayPlan.ts)
are 72 frames and 64 MiB. The long edge is capped at 1,280 px, or 960 px
above 24 frames. Keep the tab visible and the window size fixed. Completion
or **Cancel export** returns the replay to its previous step and play state.

## Deployment and reuse

For a fresh web checkout use Node 22.12+ in the 22.x line and follow
the [PGMaps setup](../README.md) from the repository root.

```sh
git submodule update --init --recursive
npm run worldgen:checkout --if-present
npm ci
npm run dev
```

Open `/dev/weather-studio` at the address printed by Vite in a modern
browser with WebGL 2, workers and gzip decompression. The Worldgen step
applies to newer checkouts such as `125fe8ab9`. Initial setup builds
the shared toolkit, prepares local data and can require network access.
The studio needs no MeteoPaint download, activation or client credentials.
Rules for changing it are in [weather-studio.md](agent-rules/weather-studio.md).

The Atlas map, weather replays and two city presets
ship with PGMaps. Serve the built app and its assets locally to run them
without Internet. Live data, worldwide place search, custom city locations,
online basemaps, map terrain and optional Esri storm imagery request
external services. The studio uses public endpoints without API keys.
Provider usage limits and reuse terms still apply.

Replay WebM export loads Mediabunny 1.66.8 on demand. Keep the
[source link and Mozilla Public License 2.0](../public/weather-studio/mediabunny-notices.txt)
available at `/weather-studio/mediabunny-notices.txt` when distributing the app.

On-screen and export credits may be abbreviated. Include full source
acknowledgements when publishing. Give EUMETSAT product names and image
years where used ([CC BY 4.0](https://www.eumetsat.int/legal-framework/data-policy)).
[Open-Meteo](https://open-meteo.com/en/terms)
data are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and its
free API is for non-commercial use. Commercial use of the API needs a
separate agreement. Retain the [provider link](https://open-meteo.com/en/licence)
and describe any changes. Search also credits GeoNames. See the
[Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada)
and [Open Government Licence – BC](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc)
where indicated. Credit NOAA and USGS for adapted public data. Follow
[NOAA’s reuse guidance](https://www.weather.gov/disclaimer) and preserve
third-party credits. Label derived wave estimates as PGMaps experiments and
credit NOAA/NWS National Hurricane Center for the underlying analyses.
We acknowledge the use of imagery provided by services
from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science
Data and Information System (ESDIS).

The monthly reference uses NASA Langley Research Center’s Prediction Of
Worldwide Energy Resources (POWER) project, funded through the NASA Earth
Science Division. The test request on 29 December 2026 used the POWER
Climatology API v2.10.2. Follow [NASA’s citation guidance](https://power.larc.nasa.gov/docs/referencing/)
for the version and date of your own requests.

The Pacific pressure reference uses [ERA5](https://doi.org/10.24381/cds.adbb2d47)
via Google WeatherBench 2 under the [Copernicus licence](https://storage.googleapis.com/weatherbench2/datasets/era5-hourly-climatology/LICENSE).
Contains modified Copernicus Climate Change Service information 2024.
Neither the European Commission nor ECMWF is responsible for any use of
the Copernicus information or data it contains.

Contains information licenced under the Data Server End-use Licence of Environment and Climate Change Canada.
Follow [ECCC’s terms](https://eccc-msc.github.io/open-data/en/licence/)
for MSC GeoMet and other ECCC feeds, including data accessed via Esri
Canada. The page links to these terms under **Sources and help → ECCC
weather data licence**. Preserve the content and intent of official
weather alerts when reusing them.
Credit Environment and Climate Change Canada via [Dynamical](https://source.coop/dynamical/eccc-hrdps-grib)
for the resampled HRDPS grids. The online WebAssembly decoder uses
`@cornerstonejs/codec-openjpeg` 1.3.7 with OpenJPEG 2.5.4 (MIT and
BSD-2-Clause). Keep the
[decoder and runtime notices](../public/weather-studio/openjpeg-notices.txt)
available at `/weather-studio/openjpeg-notices.txt`.

For Fraser Valley, credit NOAA MRMS, accessed 30 December 2026 and
modified by PGMaps. Include the [Canadian radar acknowledgement](https://www.nco.ncep.noaa.gov/pmb/docs/restricted_data/canrad/)
with publications.

> Canadian radar data was provided courtesy of Environment Canada.

Fraser Valley and Tampa Bay terrain use the NOAA National Centers for Environmental
Information [ETOPO 2022 15 Arc-Second Global Relief Model](https://doi.org/10.25921/fd45-gt74),
accessed 30 December 2026 and resampled by PGMaps. See NOAA’s
[ETOPO user guide](https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/docs/1.2%20ETOPO%202022%20User%20Guide.pdf).

The Fraser Valley and Prince George [place labels](../src/pages/dev-weather-studio/storm/places.ts)
use the 23 December 2026 release of Natural Resources Canada’s
[Canadian Geographical Names Database](https://natural-resources.canada.ca/maps-tools-publications/maps/geographical-names-canada/download-geographical-names-data).
Credit the [US Census Bureau’s 2024 Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2024.html)
for Oklahoma and Florida place labels and Bellingham, Washington. Credit
the [US Geological Survey](https://www.usgs.gov/volcanoes/mount-baker)
for Mount Baker.

Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

Credit Natural Resources Canada for the fire danger snapshot.
Canadian Forest Service. 2022. Canadian Wildland Fire Information System
(CWFIS), Natural Resources Canada, Canadian Forest Service, Northern
Forestry Centre, Edmonton, Alberta. <https://cwfis.cfs.nrcan.gc.ca>

Norway alert polygons are adapted from MET Norway under CC BY 4.0.
Direct requests with browser caching are for low-volume use. Follow
[MET Norway’s service conditions](https://api.met.no/conditions_service.html)
and add a caching proxy before increasing traffic.

The BC replay uses data sampled and processed by PGMaps through
[Open-Meteo](https://open-meteo.com/). Cite ECCC GEM and Copernicus
Atmosphere Monitoring Service (2021), [CAMS global atmospheric composition
forecasts](https://doi.org/10.24381/04a0b097), CAMS Atmosphere Data Store,
accessed 29 December 2026. Contains modified Copernicus Atmosphere Monitoring
Service information 2026. Neither the European Commission nor ECMWF is
responsible for any use that may be made of the Copernicus information or
data it contains.

For live PM2.5, dust and AOD, expand **Copernicus CAMS · CC BY 4.0**
under **Air** for the applicable processing note, citation and year.
Use the access date and valid year of the live data when publishing.

Marine forecasts combine products from Météo-France, ECMWF, NOAA NCEP
and DWD via Open-Meteo. MFWAM waves and SMOC currents use E.U. Copernicus
Marine Service Information ([waves](https://doi.org/10.48670/moi-00017)
and [currents](https://doi.org/10.48670/moi-00016)).

Credit [PB2002](https://github.com/fraxen/tectonicplates) plate boundaries
to Peter Bird and Hugo Ahlenius / Nordpil under ODC-By 1.0.
The [local Atlas](#using-the-local-atlas) uses public-domain
[Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)
countries, subdivisions, populated places, lakes and rivers, with the
additional local labels credited above. Relief uses
[AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
Check [terrain credits by country](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
when publishing relief.

**3D city credits** depend on the site. Keep the [source files and
notices](../public/weather-studio/cities/README.txt) available with the
page. When publishing maps or video, include the applicable credits.

- [OpenFreeMap](https://openfreemap.org/) · [© OpenMapTiles](https://openmaptiles.org/) ·
  © OpenStreetMap contributors, <https://www.openstreetmap.org/copyright>.
  For public use of an adapted OpenStreetMap database or its output, offer
  the derived data or changes in machine-readable form under the
  [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- The Prince George preset keeps its [municipal building data](https://www.arcgis.com/home/item.html?id=2f515830cc0843cc857ae2dea9ad5e5b)
  separate. Include the [city licence](https://pgmapinfo.princegeorge.ca/opendata/CityofPrinceGeorge_Open_Government_License_Open_Data.pdf)
  and the following statement.

  Contains information licensed under the Open Government License – City of Prince George.

- Credit Mapzen Terrain Tiles via AWS Open Data and Natural Resources
  Canada for both local sites. Canada terrain data contains information
  licensed under the Open Government Licence – Canada. For other locations,
  follow the regional terrain credits above.

Online imagery uses [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9)
(Esri, Vantor, Earthstar Geographics and the GIS User Community).
Streets and labels use [World Dark Gray Base](https://www.arcgis.com/home/item.html?id=a284a9b99b3446a3910d4144a50990f6)
and [Reference](https://www.arcgis.com/home/item.html?id=233a6a2fe58e444296b30512e1bcbb42)
or, on a light page, the matching World Light Gray Base and Reference
(Esri, HERE, Garmin, © [OpenStreetMap](https://www.openstreetmap.org/copyright)
contributors and the GIS User Community). The Dark Gray services cover
the globe through tile level 10 and selected regions through 16. Their
announced retirement date is December 2029.
Check [Esri software or subscription requirements](https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf)
before enabling Esri basemaps. Keep credits on or by [permitted static maps](https://doc.esri.com/en/arcgis-online/latest/reference/static-maps.html).
Do not redistribute tiles. For video or other uses outside these terms,
obtain permission or use Atlas with online storm ground imagery disabled.

The [route](../src/pages/DevWeatherStudio.tsx) owns the camera and controls.
[Scene presets](../src/pages/dev-weather-studio/studio.ts) select layers and
a timeline. [useStudioLayers](../src/pages/dev-weather-studio/useStudioLayers.ts)
resolves that timeline against each provider, then supplies the map, inspector
and 3D viewer. Check provider times and missing values when adding a layer.

Browsers supporting WebMCP register three [replay tools](../src/pages/dev-weather-studio/assistant/index.ts)
while this page is open. Other browsers keep the manual controls.
Use `read_weather_replay` for available presets, UTC times and controls.
`open_weather_replay` loads one of the listed presets. Read it again
to confirm readiness before using `set_weather_replay` to seek or adjust
its layers. Frames start at 1. Seeking pauses playback. In `cyclone` or
`jet`, set `field` to `ivt` for vapour transport. In 3D use `section` and
`cutPercent` to position a slice. For `interior`, use `humidityThreshold`
(0–100%). For `milton-radar`, use `cloudTops` to toggle GOES tops.
Use `thresholdDbz` for radar. `surfaceWind` enables 10 m winds where
available. Read again for source and independent UTC times. Presentation,
capture and edits lock replay changes. These tools cannot start recording,
import a file or select a live provider.

### Rebuild the bundled cases

Keep downloads outside the repository. The radar and GOES generators accept
a directory of original files. The GFS generators accept an optional GRIB
cache directory. Use Python 3.12, NumPy, ecCodes and curl. The ERA5 reference
generator uses Python 3.11+, NumPy, curl and libblosc1 1.21 or later.
The radar check uses NumPy, MetPy and PyProj. El Reno wind uses NumPy,
PyProj, curl and GDAL with GRIB support. For the BC captures, pass the
original response from the bundled archive’s `data` property. The live
URLs roll forward.

The archives live in [bcdatamapper](https://github.com/ahzs645/bcdatamapper)'s
`datascrapers/weather-replays`, checked out here as `vendor/bcdatamapper`, and
its Pages site serves them at `/data/weather-replays/` ([data hosts](data-hosts.md)).
The generators write each archive there and its manifest in
`src/pages/dev-weather-studio`. Commit the archive in bcdatamapper first.
Set `VITE_DATA_HOSTS_LOCAL=1` to read the local copies while developing.
The base map, city models and El Reno terrain picture stay in this repository.

```sh
node scripts/weather-studio/basemap.mjs
python3 scripts/weather-studio/atlas.py /path/to/natural-earth-cache
node --import tsx scripts/weather-studio/cities.ts
python3 scripts/weather-studio/forecast-replay.py
python3 scripts/weather-studio/pacific-ivt.py
python3 scripts/weather-studio/forecast-normal.py
python3 scripts/weather-studio/hrdps-interior.py
npx tsx scripts/weather-studio/forecast-bc.ts /path/to/original-gem-bc.json
npx tsx scripts/weather-studio/cams-bc.ts /path/to/original-cams-bc.json
npx tsx scripts/weather-studio/cloud-replay.ts
python3 scripts/weather-studio/cloud-wind.py
python3 scripts/weather-studio/cloud-profiles.py
node scripts/weather-studio/milton-gefs.mjs
python3 scripts/weather-studio/milton-wind.py
npx tsx scripts/weather-studio/radar-replay.ts
npx tsx scripts/weather-studio/milton-radar.ts
python3 scripts/weather-studio/milton-dem.py
python3 scripts/weather-studio/fraser-radar.py
python3 scripts/weather-studio/fraser-dem.py
python3 scripts/weather-studio/el-reno-wind.py
python3 scripts/weather-studio/radar-check.py
npm test -- src/pages/dev-weather-studio
```

The [overview generator](../scripts/weather-studio/basemap.mjs) builds
`context.json.gz`. The [detail generator](../scripts/weather-studio/atlas.py)
builds `atlas-detail.json.gz` beside it in `src/pages/dev-weather-studio`.
Only rebuild these files to verify or update the geography. The tested
detail environment used Python 3.12, curl, NumPy 2.3.5, pyshp 2.3.1 and
Shapely 2.1.2 with GEOS 3.13.1. The optional cache stores five ZIPs
from [Natural Earth](https://www.naturalearthdata.com/downloads/10m-physical-vectors/).
The script checks their SHA-256 digests. It combines 1:10 million
countries (5.1.1) with global and North American waters (5.0.0).
It simplifies shared country edges together and encodes coordinates at
0.0001° increments. Source accuracy remains limited by map scale.
Append `--check` to compare the regenerated bytes with the bundled asset.
The 1.73 MB file contains 4,274 land polygons, 2,505 lake polygons and
5,878 river paths.

Pass the same cache directory to `forecast-replay.py` and `pacific-ivt.py`
to reuse Pacific indexes, winds and surface pressure. IVT alone downloads
about 335 MiB from NOAA on an empty cache. The output is
`vendor/bcdatamapper/datascrapers/weather-replays/output/ivt-pacific-20241119.bin.gz`.

The [Prince George generator](../scripts/weather-studio/hrdps-interior.py)
uses ecCodes with JPEG 2000 support, NumPy and curl. It accepts an optional
cache directory and downloads 189 GRIB2 files (about 238 MB) on first use.
`--check` compares the archive and manifest. Independent ecCodes and PROJ
checks matched all 2,218,293 packed values, including masks.

The [Milton radar generator](../scripts/weather-studio/milton-radar.ts)
accepts the original Level II files or downloads about 77 MB. For
[Fraser Valley](../scripts/weather-studio/fraser-radar.py), use Python 3.11+,
NumPy and GDAL with PNG support. Pass a cache directory to retain the
156 compressed source files (about 91 MB). Each time needs all 26 native
levels. The final frame uses 16:38:36 UTC because 16:40:58 lacks 500 m.

The [Fraser](../scripts/weather-studio/fraser-dem.py) and
[Milton](../scripts/weather-studio/milton-dem.py) terrain commands call
[etopo.py](../scripts/weather-studio/etopo.py), a shared module using GDAL
and NumPy. Each command accepts an optional cache directory. The module
uses the corresponding radar manifest for exact bounds. It checks three
byte ranges of NOAA’s N60W135 GeoTIFF for Fraser (1.61 MB) and four of
N30W090 for Milton (1.58 MB). The output files retain signed elevations.

[El Reno wind](../scripts/weather-studio/el-reno-wind.py) accepts a GRIB
directory and checks wind rotation against independent speed and direction
fields. Run [cloud-wind.py](../scripts/weather-studio/cloud-wind.py) with
`--check` to compare the two GFS outputs byte for byte without rewriting
them. The three wind JSON files live in `src/pages/dev-weather-studio/storm/`.
Then run [cloud-profiles.py](../scripts/weather-studio/cloud-profiles.py)
to rebuild the two `vendor/bcdatamapper/datascrapers/weather-replays/output/*-wind-profile.json.gz` files.
It fetches about 39 MB of NOAA data with an empty cache. Its `--check`
option compares the decompressed JSON. Profile precision is 0.1 m/s for
each wind component and one geopotential metre for height. An independent
GDAL check covered all 100,152 cells across 12 levels, including masked
values. The largest differences from the original GRIB fields were below
0.05 m/s per component and half a geopotential metre.

The [city generator](../scripts/weather-studio/cities.ts) rebuilds the
29 December 2026 capture. It verifies all eight original files before
writing five gzip-compressed JSON files in `public/weather-studio/cities/`.
If a provider updates or removes a source, append the original directory
to the command. It must contain five decompressed `z_x_y.pbf` tiles, two
`z_x_y.png` terrain tiles and `pg-buildings.geojson`. Keep the separate
municipal, OpenStreetMap and terrain files with their README. Follow
[OpenFreeMap’s offline terms](https://openfreemap.org/tos/) for any new
areas. The generator identifies PGMaps and requests at most four tiles
at once.

See [Milton’s source rows and forecast cycle](../src/pages/dev-weather-studio/hazards/milton.ts).
The marine grid stores wind components to 0.01 m/s. PGMaps calculates
convergence as the negative horizontal divergence using [centred spherical
differences](https://www.ncl.ucar.edu/Document/Functions/Built-in/uv2dv_cfd.shtml)
in units of 10⁻⁵ s⁻¹. Missing ocean winds at the centre or any of its four
cardinal neighbours leave a gap. Independent checks against the NOAA GRIB
files covered 40,860 wind pairs and 38,430 convergence values. The archive
rebuild reproduced the same bytes.

The BC station fallback uses the existing submodule data sync.

### Comparison with MeteoPaint

Only 20 of the 92 inventory rows describe [advertised MeteoPaint
layers](https://meteopaint.site/en/#platform-layers). Several rows share a
control. The totals count source and layer entries, including regional
feeds and archived cases. Recording, flight and 3D city are separate
comparisons.

| Inventory rows | Feature present | Alternative source or method |
| --- | --- | --- |
| PGMaps forecast, observation and point products (1–50) | 47 | 3 |
| Other PGMaps sources (51–69) | 15 | 4 |
| Advertised MeteoPaint layers (70–89) | 19 | 1 |
| Candidate sources (90–92) | 3 | 0 |
| **All rows** | **84** | **8** |

Columns beginning with **Inventory** retain the supplied provider, layer
ID, style, units, timing and references. **Studio data access** distinguishes online requests,
bundled cases, PGMaps snapshots and local files. An online entry may
return a dated archive. Check **Evidence type** for the difference
between a code comparison and a successful retrieval.

**Feature present** means a control and data path exist within the row’s
stated limits. For example, tropical wave motion is a six-hour estimate
in the Milton advisory archive. The online HRDPS GRIB2 download supplies
10 m wind and sea-level pressure only. **Alternative** means Studio substitutes a source or method
for the listed one. ITCZ and monsoon trough positions use successive
analyses and separate charts. The counts cannot establish live availability,
global coverage or equivalence to the desktop product.

**PGMaps baseline.** The `73ba41288` checkout predates `/dev/weather`.
The newer `125fe8ab9` checkout retains that page beside
`/dev/weather-studio`. Both keep `/dev/aqmap` and `/airquality` separate.
The following differences matter when moving between pages.

- The 35 forecast and four Canadian radar and lightning layer IDs and
  styles match PGMaps Weather at `21f6a410` and `125fe8ab9` in code, as
  do the eight Open-Meteo point choices. GeoMet was intermittently
  unavailable during checks on 29 December 2026. NASA GIBS supplies
  Studio’s three GOES West products in place of the GeoMet versions.
- Station and City Page lookups fetch nearby results in western Canada
  on request. Direct ECCC station, City Page and site radar requests
  returned HTTP 503 during review. The City Page relay worked.
- Studio includes Weather’s 11 US station choices and five Level III
  products. The six WxTools tables apply to Studio’s 2D column maximum
  from NEXRAD or MRMS. Weather also supports custom colours on ECCC radar.
- Studio derives particles and barbs from the selected forecast. AQMap
  uses a fixed sample for particles and GeoMet WCS for barbs.
  Studio exposes AQMap’s visible and modelled smoke snapshots and native
  RAQDPS polygons. The separate PM2.5 WMS layer follows provider times.
  AQMap’s matching archived PNG tiles remain outside Studio. The fire
  danger map uses a dated Esri Canada relay.

The [Linux download](https://meteopaint.site/descargar/linux) pointed to
1.4.72 at review time. The comparison uses the publisher’s
[feature list](https://meteopaint.site/en/#platform-features) and
[gallery](https://meteopaint.site/en/#galeria), which cover multiple
versions. An activated desktop session was unavailable. PGMaps implements
the views independently using public providers. [MeteoPaint’s terms](https://meteopaint.site/terminos)
reserve its processed layers and APIs for its clients.

| Area | Remaining differences |
| --- | --- |
| Forecasts | Open-Meteo map and point requests reach up to 16 days by model. The map samples 9 × 7 points. Online HRDPS GRIB2 covers six hours of surface wind and sea-level pressure. The Prince George archive adds 14 upper levels of wind and humidity for three times. Live GFS offers nine-level profiles one time at a time, plus separate temperature and humidity maps. IVT and pressure anomalies are confined to the Pacific replay. Hurricane ensembles are limited to the Milton archive. |
| Satellite and storms | [MeteoPaint](https://meteopaint.site/#clima) advertises calculated motion between satellite frames. PGMaps interpolates selected GOES marker positions in a regional inset. It leaves the scans intact. Meteosat cell detection is regional. |
| Dust and aerosols | PGMaps animates modelled CAMS dust, PM2.5 and whole-column optical depth. Satellite products have separate observation dates. These fields cannot identify individual particle trajectories or locate a plume in 3D. |
| Tropical analyses | MeteoPaint advertises experimental evolution up to 72 hours. PGMaps estimates six-hour Atlantic wave displacement in the Milton replay. ITCZ and trough changes follow successive analyses. Longer outlooks stay on independent NOAA charts. |
| Earthquakes | Select **24 hours** for the window in the desktop gallery. PGMaps also supports one hour or a week. USGS fault sections cover parts of the western US and Alaska. The studio compares depths and nearby events without inferring alignments or causative faults. Seismic waves use uniform illustrative speeds. |
| 3D weather | Tampa Bay includes three radar and GOES pairs. Public station scans can request a matching top surface individually. Model humidity and estimated clouds use separate views. El Reno has surface wind only. Four local weather cases and online GFS profiles include terrain. Flight has no aircraft physics. |
| [3D city](https://meteopaint.site/#ciudad3d) | A single forecast hour can drive area-wide wind or rainfall. Local wind, ponding and exaggerated roof sway remain illustrative. PGMaps provides no calibrated flood risk map or damage estimates. |
| Recording | [Desktop recording](https://meteopaint.site/#grabar) advertises frame-by-frame export. PGMaps exports nine weather presets as PNG sequences or silent WebM time-lapses. Real-time map and storm recordings support narration. City videos are silent. The clean window supports external broadcasting software. The [broadcasting tools](https://meteopaint.site/en/#feature-streaming) for direct RTMP/RTMPS streaming, a virtual camera and AI direction are outside the page. |
