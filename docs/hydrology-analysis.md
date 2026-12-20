# Watershed analysis

Open the [Stream explorer](https://pgmaps.ahmadjalil.com/dev/cambio/) and choose **Watershed analysis** on the Layers tab. Older links containing `?analysis=1` now open the map with the dialog closed. The example is a fictional valley. No observation from the background map supplies its flows or elevations.

**Screening only.** These calculations can help prioritize surveys and compare assumptions. They cannot establish safe access, size a structure, authorize development, issue a flood warning or produce a regulatory flood boundary.

## Try a complete run

1. In **Drainage**, select **Accumulation**. Choose an outlet on a blue channel. The selection snaps to the nearest network cell within four cells, favouring larger contributing area on a tie. The arrow keys move the outlet by one cell. The green boundary encloses all cells draining there. Increase the initiation area to remove small branches.
2. In **Peak flows**, select a return period for Willow Valley. The 10-year example gives about 78.58 m³/s. The chart compares ranked observations with the fitted curve. The separate Fraser at Hope example and uploaded CSVs are for frequency analysis alone. Save those results with **Save estimates**.
3. In **Assets**, look at West road, then Pump house. One crosses the extracted channel. The other can have water at its location even without a channel intersection.
4. In **Depth**, compare the 2-year and 50-year scenarios. With the original downstream elevation of 102.45 m and roughness 0.038, the computed wet area including the channel changes from about 5.41 to 6.79 ha. Vary tailwater separately. Reusing one boundary level for every flow is a sensitivity exercise. A real boundary must be justified for each flow.
5. **Save study** exports the project, full arrays, profile and assumptions as JSON. **Open study** recomputes results from its inputs. Save before switching datasets or closing the dialog.

The outlet controls the watershed mask. It does not move the gauge, estimate a discharge from area or change the reach. The reach model uses the site's annual peak record. The infrastructure screen combines the extracted network and, when available, the model depth grid.

## Apply it to a location

Move the map centre to a crossing, open the analysis and select **Use map terrain**. This reads a single 224 × 224 pixel window from [Terrarium terrain tiles on AWS](https://registry.opendata.aws/terrain-tiles/) at zoom 12. It is a fixed sample, independent of subsequent camera moves. At latitude 52.5° the nominal spacing is about 23 m. Spacing uses the Web Mercator ground scale at the centre. The underlying elevation source can be coarser. A missing tile stops the read.

Choose **Assets → Open asset GeoJSON**. Supply a WGS84 FeatureCollection with Points and LineStrings in longitude, latitude order. Use a unique properties.id, feature ID or name per feature. Split multipart routes before import. Paths are converted to the same local metric frame as the grid. Check coverage before interpreting contacts. Compare **Save stream GeoJSON** with the original [Freshwater Atlas layers](cambio.md) by opening it in the explorer. Derived line elevation comes from the original DEM. The contributing area uses the last cell before the segment joins the next reach.

The stream file includes `inGridKm2` for the area inside the sample. Where upstream cells touch a boundary or void, `edgeAffected` is true and `upstreamKm2` is left empty. A small window along the Fraser cannot capture its full basin.

Raw online terrain only supports drainage and intersections. It lacks measured submerged channel geometry and reliable structure controls. For finer analysis, obtain a bare-earth [NRCan HRDEM](https://open.canada.ca/data/en/dataset/957782bf-847c-4644-a757-e383c0057995) where available. Check dates, vertical datum, bridges, ditch lines and actual culvert paths. Compare outlet area and channel position with mapped hydrography. Extend the grid and repeat when a catchment touches an edge. DEM-derived drainage can cross road embankments at the wrong place.

## Supply a study

Use **Save study** on the teaching example as a template. Import a JSON object up to 16 MiB. Replace all site inputs together. The reader ignores prior calculated outputs. There is no automatic conversion from geographic degrees to local metres for these project arrays.

| Field | Meaning |
| --- | --- |
| `name` | Site and source label. Keep a separate record of projection, datum, survey date, quality review and authority. |
| `grid` | `width`, `height` (3 to 320 each), square `cellM` in metres and a flat `elevationM` array with width × height entries in row-major order. Use null for a void in a drainage study. |
| `thresholdM2`, `outlet` | Positive stream initiation area and optional zero-based outlet index `row * width + column`. The display uses one-based row and column labels. |
| `assets` | Optional array of objects with a unique string `id` and `path` of [x,y] pairs in metres from the upper left corner, x right and y down. Use one pair for a point. Up to 500 assets and 10,000 vertices. |
| `peaks` | Optional array of 10–500 records, each containing an integer `year` and numeric `dischargeM3s`. Use one independent, quality-reviewed instantaneous maximum per complete year at the study reach. |
| `reach` | Optional hydraulic input. Supply `channel` as the zero-based low-point column or one column per row, `roughness` as a positive Manning n and `tailwaterM` as the downstream water elevation. Requires site peaks and complete sections. |
| `periodYears` | 2, 5, 10, 25, 50, 100 or 200. The default is 10. |
| `origin` | Reserved for the online tile window. Omit for a local project. |

For hydraulics, prepare a straight or nearly straight reach. Rotate and resample a surveyed surface so rows are transverse sections **from upstream to downstream** at one cell spacing. Transform assets into that frame. Include bed soundings and enough high ground to contain the flow on both sides. A north-up DEM of an arbitrary channel is generally unsuitable. Study JSON and CSV are processed in the browser. Online terrain uses the map location to request tiles.

## Methods and checks

The [shared GeoToolkit API](https://github.com/ahzs645/geo-toolkit/blob/main/API.md#hydrology-analysis) exposes each step independently. These implementations are based on the published methods. They do not run HEC-RAS, HEC-SSP or BGC software.

### 4. Drainage

[Priority-Flood](https://arxiv.org/abs/1511.04463) raises pits to their spill elevations on a copy. [D8](https://hydrology.usu.edu/taudem/taudem5/help53/D8FlowDirections.html) routes to the steepest lower neighbour by drop divided by horizontal distance. Flats follow the earlier flood parent. Each cell contributes its area once to its downstream neighbour. [Contributing area](https://hydrology.usu.edu/taudem/taudem5/help53/D8ContributingArea.html) includes the cell. An upstream edge or void marks possible truncation. The selected threshold creates a stream mask. Links split at confluences and receive Strahler orders. Check whether filling erased a real pond or closed basin. Single-direction routing is a simplification on fans and flats.

### 5. Peak flows

The CSV format is `year,dischargeM3s`. Do not substitute daily averages, current readings, stages, multiple peaks per year or zero placeholders. A return period T corresponds to annual exceedance probability 1/T under stationary conditions. The screen uses [NIST Gumbel maximum moments](https://www.itl.nist.gov/div898/handbook/eda/section3/eda366g.htm). With sample mean m and sample standard deviation s, scale b = s√6/π, location a = m − 0.577215665b, and Q(T) = a − b ln(−ln(1 − 1/T)). Ranked peaks use Weibull positions. A fixed-seed 500-resample percentile band describes sampling variability under this approach. It does not cover model selection, nonstationarity or gauge error.

The ten-year minimum and short-record flag below thirty observations are application screening choices. Inspect gaps, outliers, regulation, snowmelt, rainfall and trends. Compare alternative models, regional evidence and climate allowances under the governing local criteria. [HEC-SSP Bulletin 17 analysis](https://www.hec.usace.army.mil/confluence/sspdocs/sspum/latest/bulletin-17-analysis) is a useful comparison for U.S. practice. No regional transfer or design standard is assumed.

**Reproduce the Canadian example.** The [historical hydrometric data](https://open.canada.ca/data/en/dataset/1ee9e14d-0814-5201-a3be-705809d8ee0e) are from Water Survey of Canada under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). The [frozen example database](https://github.com/ropensci/tidyhydat/blob/54a89f391276d8ac0ec7b227dc70d27d054e4c7b/inst/test_db/tinyhydat.sqlite3) is a [small HYDAT test subset](https://docs.ropensci.org/tidyhydat/reference/hy_test_db.html) dated July 2022. Extract the discharge maxima with

```sql
SELECT YEAR AS year, PEAK AS dischargeM3s
FROM ANNUAL_INSTANT_PEAKS
WHERE STATION_NUMBER = '08MF005' AND DATA_TYPE = 'Q' AND PEAK_CODE = 'H'
ORDER BY YEAR
```

It contains 68 annual instantaneous maxima between 1950 and 2020. The subset omits 1992, 2016 and 2017. The 10-year fit is approximately 11,092 m³/s. Check the current full HYDAT record and quality symbols for any site work. This historical example is independent of the Marguerite station in the stream explorer.

### 6. Infrastructure

Test the asset path against D8 channel segments. [Intersections](https://postgis.net/docs/ST_Intersects.html) include touches. Coincident lines are flagged. A shared vertex is counted once. Split the line at grid boundaries to measure length over wet cells. Check coverage, horizontal alignment, deck and invert elevations and freeboard. Water beneath a bridge does not demonstrate overtopping. A road outside the grid remains unassessed.

### 7. Hydraulic profile and extent

For a single connected channel with steady discharge, integrate the wetted area A and perimeter P across each piecewise linear row. In SI units, K = A(A/P)^(2/3)/n. Starting from downstream tailwater, solve the [standard-step energy equation](https://www.hec.usace.army.mil/confluence/rasdocs/ras1dtechref/latest/theoretical-basis-for-one-dimensional-and-two-dimensional-hydrodynamic-calculations/1d-steady-flow-water-surface-profiles/equations-for-basic-profile-calculations) upstream with unit velocity correction and [average conveyance friction slope](https://www.hec.usace.army.mil/confluence/rasdocs/ras1dtechref/latest/theoretical-basis-for-one-dimensional-and-two-dimensional-hydrodynamic-calculations/1d-steady-flow-water-surface-profiles/friction-loss-evaluation). Only connected, contained, subcritical solutions with energy residual at most 0.00001 m are retained. The map counts cells with wet centres and includes the river itself. Model checks include recovery of analytical normal depth in a triangular channel.

This scope excludes flow splits, hydraulic jumps, structures, losses at contractions, time-varying storage, ice, blockage, erosion and two-dimensional floodplain paths. For a site decision, follow [NRCan's federal guidelines](https://natural-resources.canada.ca/science-data/science-research/natural-hazards/federal-flood-mapping-guidelines) and the [hydrologic and hydraulic procedures](https://doi.org/10.4095/332156), plus applicable provincial and local requirements. Validate flows and water levels against independent observations. Test sensitivity to section spacing, terrain, roughness, boundary stages, structures and climate scenarios. Escalate to a calibrated one- or two-dimensional study with qualified professional review where consequences warrant it.
