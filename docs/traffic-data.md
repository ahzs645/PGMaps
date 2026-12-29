# Traffic data in Prince George and B.C.

Open **Dev Library → Traffic explorer** at `/dev/traffic`. The default view shows Highway 16 and 97 segments around Prince George. Pick **Summer** for the July–August average, or select a single year to compare like periods. **Latest per road** mixes years. A missing year means the table has no figure for that year.

## Using the six views

The page reads one local SQLite snapshot. **Sources → Download SQLite** saves the same database for a desktop GIS or SQL client. Geometry is WGS84 GeoJSON inside the map_features table. Basemap tiles and linked reports still require a network connection.

| View | Controls and interpretation |
| --- | --- |
| [Volumes](/dev/traffic) | Line width and colour encode daily traffic. Choose a single year for comparable sections. The B.C. index also shows report-only roads and undated values. |
| [Rush hour](/dev/traffic?view=rush) | Select an annual profile from 2019–2025 or one of 20 measured months. Move the slider or choose a heatmap cell. The annual profiles are published Ministry averages. Monthly profiles are calculated from available road-level observations. |
| [Intersections](/dev/traffic?view=turns) | Select a survey, a 15-minute interval or four consecutive intervals. Select a table row to isolate an approach. Arrow width scales within the chosen time window. Direction means the approach on the source sheet. |
| [Walking & cycling](/dev/traffic?view=active) | Choose Prince George or all B.C., a travel mode and a survey. Compare the whole survey with one observed hour or 15 minutes. Walking counts crossings of each leg in either direction. Cycling counts movements by entry side. |
| [Vehicle mix](/dev/traffic?view=vehicles) | Switch between speed, length and surveyed vehicle classes. Speed and length can be filtered by lane or direction. The 93 local classified surveys have different observation times and categories. |
| [Road safety](/dev/traffic?view=safety) | Pick 2020–2024, a road with same-year annual traffic or all mapped local records, then toggle ICBC and WARS independently. Only one local section has a dated count in 2024. |

Rush hour and speed and length profiles use the permanent Highway 97 station P-42-1NS. Across 2025 and 2026 there are 13,296 individual road hours, covering 554 observed days. The 2026 months are January through June, August and September. July and unreported dates are absent. Directions and lanes are alternative breakdowns.

### What was imported

The importer checked all 1,785 Ministry survey archives (191.08 MB). All 98 Prince George area archives now have observations. Of these, 96 supplied turning movements and two supplied short counts. Fifteen Ministry downloads are encrypted. Readable copies provided separately supplied 120 hours of counts, 174,121 vehicle movements and 976 pedestrian crossings. The original links remain in the database. See `import_notes` for the two missing north-leg subtotals and two blank pedestrian sheets.

Across B.C., `survey_imports` records how each archive was handled. All 41 encrypted workbooks now supply counts. Only archive 1218 (metadata) and workbook 636 (empty sheets) had no observations to import.

The second pass covered **204 irregular archives and six scans** outside Prince George. The original downloads total 34.65 MB. The 94 archives with comparable intervals added 128 dated studies, including 943,712 vehicle movements, 7,445 pedestrian crossings and 194 bicycle movements. Those counts span different dates, places and survey lengths. For an example, open **Walking & cycling → All B.C.** and choose **Rte 3A and Ward Street, 2004-12-02** in Nelson. The 48 intervals match the 1,826 crossings in the scan.

The remaining 66 detector archives and 50 other reports supply measurements in SQLite. Use `survey_reviews` to check the evidence and limitations, `reviewed_studies` for archive-to-study links and `reviewed_counts` or `detector_readings` for individual measurements. The original `survey_extracts` and `scan_tokens` remain available for comparison. The map uses checked transcriptions from three scans. The other scans contain hourly tolls, incomplete approach coverage or separate speed and class distributions. A report can repeat totals across tables. Read one measurement series at a time. The [import notes](../vendor/bcdatamapper/datascrapers/bc/traffic/README.md) include a SQL example and the checks for each scan.

Outside Prince George, 26 recovered workbooks supply **75,272 vehicle movements** from 25 surveys and **1,605 pedestrian crossings** from 22 surveys. In **Walking & cycling → All B.C.**, select the location and date to see the original survey link and any corrections. The notes are also in `import_notes`.

- **Houston, Highway 16 at Benson Avenue, 2005-08-25** (100085). The vehicle sheets total 5,400. The summary of 4,655 skips 731 vehicles in the 14:00 hour and undercounts two movements by 14 at 15:00. The extra hour has no pedestrian observations.
- **Burns Lake, Highway 16 at Mulvaney Crescent, 2005-09-08** (100130). The pedestrian sheet totals 389. The summary of 359 assigns eight crossings to the wrong interval and leaves out 30 others. This survey has no vehicle observations.

The database includes 571 studies with vehicle classes, including 92 local turning surveys and one local short count. The importer checks the class split against the combined sheet. Survey 103 has a conflicting truck subtotal at 17:45, documented in `import_notes`. Surveys 90 and 91 have separately dated Saturday windows.

There are 537 walking survey windows and 106 cycling surveys across B.C. The local walking data covers 10,031 pedestrian crossings from 75 Ministry surveys and 2,162 from 22 City windows. Four local surveys recorded 104 bicycle movements. These are observations across different places, dates and durations. A person may be counted more than once. A missing mode does not imply zero traffic. The time selector skips hours that cross a break in counting.

The 2008 City study adds 22 dated windows at 11 intersections. Of 396 time slots, 392 are usable. PDF page 106 repeats a time twice, copies a subtotal and leaves an interval blank. Those four rows were excluded. The 2007 study's [pedestrian maps](https://www.princegeorge.ca/sites/default/files/2023-01/dtn_trans_report.pdf#page=109) supply 23 afternoon and 15 midday pairs of counts in `downtown_pedestrians`. The heavy truck table is in `downtown_trucks`. Neither has confirmed dates for each count. The 2009 forecasts, other cities' sites and live feeds remain reference links.

Safety comparisons use the nearest of the 13 highway sections within 75 metres, inside the Prince George area. A point near a parallel road or cross street can be associated with that highway. This is a proximity comparison. It cannot establish a road-specific collision rate. ICBC contributed 2,943 Prince George location-year records, including 1,659 with coordinates. WARS has 40,985 Northern Region records, 1,073 in the local area across all years. ICBC's total and WARS reports can overlap.

## What the map can show

The [Traffic Data Program](https://www.th.gov.bc.ca/trafficData/index.html) links to the [provincial map](https://twm.th.gov.bc.ca/?c=tdp&lon=-123&lat=54.5&z=5&sb=1&) and the [report manual](https://www.th.gov.bc.ca/trafficData/documents/TrafficReportsUserDocumentation_2019May16.pdf). PGMaps uses the four public provincial map layers and the City's separate inventory. These counts reflect a check on 28 December 2026. The Prince George area includes some roads outside the city. For points it spans 123.03° W to 122.47° W and 53.75° N to 54.08° N. Highway sections can extend beyond the area.

| Layer | Prince George area | B.C. | What a click gives you |
| --- | ---: | ---: | --- |
| Highway volumes | 13 | 641 | A section and its Ministry report. The 13 local sections have dated annual and summer daily averages. |
| City count locations | 169 | City only | Street pair and count ID. The [City GIS layer](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Transportation_Infrastructure/FeatureServer/35) has no dates, volumes, attachments or related tables. |
| Monitoring stations | 24 | 915 records | Station type and a summary PDF where available. The area has one permanent core and 23 short core records. Province-wide, 13 records lack a PDF ID and one site code has two report records. |
| Turning movement surveys | 98 at 57 coordinates | 1,785 | Date, survey type and a ZIP download. Pick among records at the same point. Local surveys span 1998–2007. |
| Historical counts | 60 | 3,229 | Choose a year and annual or summer average daily traffic. Keep directions and composite movements separate. |

The historical layer contains 15,649 point-year records, including 366 in the local area. The 1994–2003 PDFs provided 15,567. Another 82 points last reported in 1993, so their annual figures come directly from the map index. Combined report pages are excluded. Unreported years and missing summer figures remain blank.

### Three local checks

- [Highway 97 just north of Highway 16](https://prdoas6.pub-apps.th.gov.bc.ca/tig-public/Report.do?pdbSiteId=14131) averaged **23,390 vehicles/day** in 2025 and **23,619** in July and August. The same station reported 24,861 in 2018. The 2025 annual figure is about 5.9% lower. The report has no 2016 or 2017 value.
- [Highway 16 from Blackwater Road to Highway 97](https://prdoas6.pub-apps.th.gov.bc.ca/tig-public/Report.do?pdbSiteId=16729) reported **23,489** in 2017. Comparing that directly to the 2025 Highway 97 number would give a misleading ranking. Nine local segments report a 2017 figure. Only one reports 2025.
- [Highway 16 at Highway 97](https://prdoas6.pub-apps.th.gov.bc.ca/tsg/jsp/main/DownloadData?submitbottom=Download&tsgCheckBox.1=912) has a 2006 survey ZIP with an Excel workbook and metadata. These surveys are the best starting point for a turning diagram. Preserve the count interval, approaches and vehicle classes. A peak-hour observation cannot stand in for an annual daily average.

For municipal street volumes, the most useful additional input would be a dated count export from the City with site ID, street pair, direction, duration and units. Check the join against the coordinates and street pair. Two City records share `mot23`. The [City's traffic disruptions](https://www.princegeorge.ca/city-services/roads-transportation/traffic-disruptions) cover road work and closures.

## How much data would PGMaps load?

The single app database is **110.26 MB** uncompressed and **22.93 MB** compressed. PGMaps opens it once per visit to the traffic route and reuses it across the six views. The following measurements describe the original five input map files, totalling 6,739 records. The browser does not fetch those inputs separately. Sizes exclude basemap, application code and browser cache. File sizes use decimal units.

| Measured files | Bytes before HTTP compression | Gzip estimate |
| --- | ---: | ---: |
| Highway segments | 2,891,534 | 876,042 |
| Monitoring stations | 508,086 | 62,482 |
| Turning surveys | 1,400,718 | 103,477 |
| Historical counts | 1,790,746 | 214,255 |
| City locations | 52,521 | 11,922 |
| **Five layers** | **6,643,605** | **1,268,178** |
| Same layers reduced to 364 Prince George area records | 228,130 | 38,265 |

Gzip estimates come from compressing each file separately. The local estimate uses compact GeoJSON with full geometries for the 13 selected roads. It shows the potential savings from a local extract. All five original layers are included in the SQLite file.

The 24 local station summaries and 13 segment summaries total **3.26 MB**. The three City studies below total **29.82 MB**. All open on demand. There is no verified byte total for every B.C. report, survey workbook, historical archive and municipality. The map layer sizes cover the indexes and geometry.

## Prince George counts beyond the map

Select **Detailed counts (TRADAS)** on a local road or a monitoring station. [Highway 97, 200 m north of Highway 16](https://tradas.th.gov.bc.ca/tradas.asp?loc=P-42-1NS) has a permanent counter. Nearby [Highway 16 west of 97](https://tradas.th.gov.bc.ca/tradas.asp?loc=42-015EW) has short counts in selected years. Check the report choices for each location.

- The [2025 annual hourly summary by day of week](https://tradas.th.gov.bc.ca/reports/AllYears/2025/01/AV04/AV03P_Prince%20George%20P-42-1NS%20-%20NY2025.csv) is **3,636 bytes**. Its 168 road averages fit a seven-day by 24-hour heatmap. The weekday peak is 4–5 pm, reaching 2,170 vehicles on Friday. Both weekend days peak at 1–2 pm. The summary covers 46–51 observations for each day of the week. Use its published averages for a typical week.
- The 12 monthly hourly CSVs for 2025 total **388,050 bytes**. The road tables contain 341 observed days and 8,184 hourly counts. Each day's 24 hours reconcile to the printed total, and the day totals reconcile to all 12 month totals. Keep the 24 missing dates blank. Use either the road total, the directions or the individual lanes, since these tables cover the same vehicles. [September 2026](https://tradas.th.gov.bc.ca/reports/AllYears/2026/09/MV03/MV03P_Prince%20George%20P-42-1NS%20-%20NY9-2026.csv) also has a report, with 26 days of observations.
- [Speed](https://tradas.th.gov.bc.ca/reports/AllYears/2025/01/AS01/AS01P_Prince%20George%20P-42-1NS%20-%20NY2025.csv) and [vehicle length](https://tradas.th.gov.bc.ca/reports/AllYears/2025/01/AL01/AL01P_Prince%20George%20P-42-1NS%20-%20NY2025.csv) have annual distributions by direction and lane. Length alone cannot identify a truck.

### City studies

| Original source | What can be visualized |
| --- | --- |
| [Golf and Curling Club land traffic study, PDF pages 103–113](https://www.princegeorge.ca/sites/default/files/2023-02/Prince%20George%20Golf%20and%20Curling%20Club%20Land%20Traffic%20Study.pdf#page=103) | Eleven intersections, each with 36 quarter-hour intervals in March and April 2008. Map left, through and right turns by approach and show pedestrians separately. Includes Highway 16/97, Westwood/Ferry and Rec Place/Ferry. |
| [Downtown Transportation and Parking Study, PDF pages 46–47](https://www.princegeorge.ca/sites/default/files/2023-01/dtn_trans_report.pdf#page=46) | Peak-hour volumes adjusted to June 2006 and estimated daily road volumes. See PDF pages 109–110 for pedestrians and page 128 for heavy vehicles. Some underlying counts predate the conversion of 3rd Avenue to two-way traffic. |
| [2009 Transportation Network Planning Study, PDF page 8](https://www.princegeorge.ca/sites/default/files/2023-01/Transportation_Network_Planning_Study_Final_Report_2009-11-03.pdf#page=8) | The City calibrated its model against PM peak counts at 91 intersections. Its 2016 and 2026 scenarios are forecasts. This report documents the observations used and does not establish a downloadable 91-site dataset. |

The [2020 Pedestrian Crossing Strategy, PDF page 7](https://www.princegeorge.ca/sites/default/files/2022-05/2020%20Pedestrian%20Crossing%20Strategy.pdf#page=7) describes a four- to five-year cycle for City traffic counts at the time. The City is the best lead for a more recent street-level export.

## How other maps handle the data

- [Kamloops](https://www.arcgis.com/apps/mapviewer/index.html?webmap=3cf047db697245d7a34222ede3f12d0c) separates daily traffic and morning and evening peaks. PGMaps could offer those choices wherever the same periods are available.
- [Vancouver](https://opendata.vancouver.ca/explore/dataset/intersection-traffic-movement-counts/map/) lets people choose an intersection and follow its count link. [Toronto Intersection Counts](https://open.toronto.ca/gallery-item/toronto-intersection-counts/) shows mode shares and lets people compare locations over time.
- [Calgary](https://www.calgary.ca/planning/transportation/data/vehicle.html) publishes yearly citywide and downtown traffic flow maps alongside separate speed and truck share maps. Match the year and metric before comparing road sections.
- [Cascade Gateway](https://www.borderdatawarehouse.com/) has calendar and time-series views for waiting times and volumes at four B.C.–Washington crossings. [U.S. Bureau of Transportation Statistics](https://data.bts.gov/Research-and-Statistics/Border-Crossing-Entry-Data/keg4-3bc2) provides inbound U.S. crossing counts by port and mode.

### Related Prince George layers already in PGMaps

The [ICBC North Central dashboard](https://public.tableau.com/app/profile/icbc/viz/NorthCentralCrashes/NCDashboard) and [Wildlife Accident Reporting System](https://www2.gov.bc.ca/gov/content/transportation/transportation-infrastructure/engineering-standards-guidelines/environmental-management/wildlife-management/wildlife-accident-reporting-system) cover crashes and wildlife incidents. PGMaps has them under `/misc?tab=icbc` and `/misc?tab=wars`. To show a collision rate, first match the same road, years and distance travelled. [BC Transit](https://www.bctransit.com/open-data/) supplies schedules for `/dev/transit`. Those show scheduled bus service, which is distinct from actual ridership or total road traffic.

## Other places to explore

Switch to **All B.C. → Monitoring stations**, enter a community or station code and use **Fit results**. Examples from the provincial station index follow. A station can be outside the named community and some reports have blank years.

| Area | Stations to search |
| --- | --- |
| Cariboo | Quesnel `41-006NS`, west of Williams Lake `29-015EW` |
| Nechako and Highway 16 west | West of Vanderhoof `45-003NS`, Burns Lake `45-011NS`, Smithers `47-002EW`, Terrace `48-005EW`, east of Prince Rupert `49-004EW` |
| Robson Valley | McBride `23-005EW`, Valemount `23-010NS` |
| Hart Highway and Peace | Mackenzie Junction `42-023NS`, Chetwynd `43-012NS`, Dawson Creek `43-005NS`, west of Fort St. John `44-011NS` |
| Alaska Highway | South of the Liard River, west of Fort Nelson `P-44-7NS` |

### Separate local programs

The **Sources** dialog links to these programs. Their records are outside the local database. Other municipal studies may also exist.

| Publisher | Coverage and best use |
| --- | --- |
| [Kamloops](https://www.arcgis.com/home/item.html?id=3cf047db697245d7a34222ede3f12d0c) | Compare daily volume with AM and PM peaks. |
| [Vancouver intersections](https://opendata.vancouver.ca/explore/dataset/intersection-traffic-movement-counts/), [directional counts](https://opendata.vancouver.ca/explore/dataset/directional-traffic-count-locations/) and [permanent counters](https://www.arcgis.com/home/item.html?id=59d74101d87943648d11f808706ba1e2) | Locations and links to movement records, street counts and permanent vehicle monitoring. |
| [Abbotsford](https://opendata-abbotsford.hub.arcgis.com/datasets/af6713baa964457c89b7e0edb569fe02) | Intersection count archive covering 1989–2017. |
| [White Rock](https://maps.whiterockcity.ca/server/rest/services/opendata/Traffic_Volume_Counts/MapServer/0) | Daily totals, lanes and peak-hour fields. |
| [Maple Ridge](https://geoservices.mapleridge.ca/server/rest/services/DataCatalog/Transportation/MapServer/5) | Station numbers and locations. |
| [Victoria](https://maps.victoria.ca/server/rest/services/OpenData/OpenData_Transportation/MapServer/28) and [Esquimalt](https://www.arcgis.com/home/item.html?id=1b90c1c5a4a1466b983d854a8c9c2470) | Victoria provides 24-hour volumes with year and direction. Esquimalt maps average counts. |
| [Capital Regional District](https://www.crd.ca/government-administration/data-documents/traffic-counts) and [Saanich](https://www.saanich.ca/EN/main/community/getting-around/roads-traffic/intersection-counts.html) | Regional data, intersection counts and [pneumatic tube counts](https://www.saanich.ca/EN/main/community/getting-around/roads-traffic/pneumatic-tube-counts.html). |
| [Kelowna](https://www.kelowna.ca/roads-transportation/active-transportation/pedestrian-bicycle-counter-data) | A separate measure of walking and cycling. |

### Archives and present conditions

- The [legacy library](https://www.th.gov.bc.ca/trafficData/legacy.html) includes historical products going back to 1951, [Northern B.C. traffic statistics for 1995–2005](https://www.th.gov.bc.ca/trafficData/legacy/traffic_volumes/North_Region_1995-2005.pdf), annual statistics and older speed and length reports. [TRADAS station 42-035NS](https://tradas.th.gov.bc.ca/tradas.asp?loc=42-035NS) is an example north of Prince George.
- The B.C. Data Catalogue lists [annual volumes for 2004–2010](https://catalogue.data.gov.bc.ca/dataset/annual-traffic-volumes-2004-2010) and monthly permanent-counter files for [2004–2009](https://catalogue.data.gov.bc.ca/dataset/monthly-traffic-volumes-permanent-counters-october-january-2004-june-2009), [2009–2010](https://catalogue.data.gov.bc.ca/dataset/monthly-traffic-volumes-permanent-counters-october-2009-december-2010) and [2011](https://catalogue.data.gov.bc.ca/dataset/monthly-traffic-volumes-permanent-counters-january-2011-june-2011).
- [DriveBC](https://www.drivebc.ca/), its [camera index](https://www.drivebc.ca/api/webcams/) and [Open511 events](https://api.open511.gov.bc.ca/events) give current travel context. [ICBC](https://www.icbc.com/about-icbc/newsroom/Statistics) covers crashes. Neither provides measured real-time traffic volumes here.

## Implementation and refresh

The importer, schema, verification script and compressed snapshot are under [vendor/bcdatamapper/datascrapers/bc/traffic](../vendor/bcdatamapper/datascrapers/bc/traffic/README.md). The app reads `public/data/traffic/traffic.sqlite.gz` with sql.js. The public file is a generated copy. Use the following commands from the PGMaps checkout with the submodules initialized.

```sh
cd vendor/bcdatamapper/datascrapers/bc/traffic
python -m pip install -r requirements.txt
python sources.py
python build.py
python verify.py
cd ../../../../..
npm run data:sync-from-bcdatamapper
npm test -- src/pages/dev-traffic
```

Use Python 3.12, curl, Poppler's pdftotext and pdftoppm, and Tesseract with English language data. The download step uses a cache. Move the cache aside to refresh existing files. Confirm available monthly and annual report dates in sources.py. The city, ICBC and WARS snapshots are separate pinned inputs. Review publisher licence conditions before external distribution.

The four [Ministry WFS](https://maps.th.gov.bc.ca/geoV05/ows?service=WFS&version=2.0.0&request=GetCapabilities) layers correspond to the [provincial configuration](https://twm.th.gov.bc.ca/configuration/tdp/app-config.js). The local report selections and label positions live in the importer's `corridors.json`. To update a section, open its Ministry segment page, then the AADT/SADT and Growth Factors Report in that session. Match the segment number and supporting station. Read the aligned year columns, retain missing years as gaps and use the printed whole numbers. Segments 542, 545 and 546 only have an older last value on their summary pages. The map labels are placed along the roads for readability. Exact count sites are in the stations layer.

The province-wide WFS publishes `MAP_RENDERING_AADT` on 201 of 641 segments. It gives no count year. For [segment 544](https://prdoas6.pub-apps.th.gov.bc.ca/tig-public/UTVSIdentify.do?SEGMENT_NUMBER=544) it gives 19,706.87 while the 2025 report gives 23,390. The app keeps these views separate. Nulls are grey. Avoid using the feature edit timestamp or adding up multiple segments as unique trips.

The [program catalogue entry](https://catalogue.data.gov.bc.ca/dataset/traffic-data-program) is marked **Access Only**. The historical workbooks have their own Open Government Licence entries. Confirm reuse terms before redistributing a bulk report archive. The dev route links to the original Ministry reports for verification.
