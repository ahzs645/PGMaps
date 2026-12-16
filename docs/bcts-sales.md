# BCTS provincial sales schedule

Open **Dev → Forestry → BCTS provincial sales schedule** at `/dev/forestry/bcts-sales`.
This PGMaps page implements the [BCTS dashboard](https://governmentofbc.maps.arcgis.com/apps/dashboards/dcb7f87d8f45434bb1801e00b6256e1e) with the same toolkit used by `/dev/water-temperature`. It reads the public data directly. It needs no ArcGIS login, scraper, API key or iframe.

## How the three layers relate

[BC Timber Sales](https://www2.gov.bc.ca/gov/content/industry/forestry/bc-timber-sales) is a Ministry of Forests program. The [source web map](https://governmentofbc.maps.arcgis.com/home/item.html?id=0861999715be44b6b4b723056de3a436) uses three BC Geographic Warehouse layers. The catalogue credits two different organizations.

| Layer and catalogue record | Publisher | Role on this page |
| --- | --- | --- |
| [FADM BC Timber Sales Area](https://catalogue.data.gov.bc.ca/dataset/e5dd2faf-bbfc-4ed6-877f-6be0e873941e) | Forest Tenures Branch | The administrative business area supplies the office name, division code and regional outline. |
| [BCTS Operating Areas](https://catalogue.data.gov.bc.ca/dataset/5bcd6d3d-4dae-4c82-a7e8-a9a50dc5c674) | BC Timber Sales | Each operating area references an office by `BUSINESS_AREA_DIVISION_CODE`. Names can repeat, including within one office. |
| [BCTS Sales Schedule](https://catalogue.data.gov.bc.ca/dataset/307fbe58-79ea-466e-a994-347dfd2e83aa) | BC Timber Sales | Each feature represents a scheduled block. Its `DIVI_SHORT_CODE` matches the business area code. One licence can include multiple blocks. |

The schedule covers four rolling fiscal quarters. The catalogue says BCTS updates it at the start of each fiscal quarter. The toolbar time is when PGMaps fetched the sales layer. Reload or use Refresh to query the source again. A failed refresh leaves the previous layer visible with a warning. The two reference layers load independently. The page requests generalized reference boundaries for display and retains the published block geometry for extent checks.

## Dashboard behaviour

| Interaction | Implementation |
| --- | --- |
| Business area and operating area | A business area narrows the operating area choices and sales, then frames the office. An operating area zooms and highlights the shape. The schedule has no operating area key. Following the reference's zoom action, the list and charts include blocks intersecting the resulting rectangular map extent, including neighbours. |
| Licence, category, fiscal year and quarter | Licence search includes office, field team and location. Multi-select uses OR within a field and AND across fields. Unspecified categories stay selectable. The fiscal-year field makes cross-year comparisons explicit. |
| Pan, zoom or resize | With **Map extent** enabled, the settled viewport filters the list and charts. An intersecting block contributes its full reported volume. Uncheck the box for totals across the whole filtered schedule. |
| Quarter charts | Both use the source fiscal year and quarter. **Licences** follows the reference caption and counts distinct non-empty licence IDs within each period. The ArcGIS statistic is a count on a block layer, so **Blocks** exposes the row count for comparison. Volume sums reported `BLOCK_VOLUME` values in m³. Missing values stay distinct from zero. |
| Select a bar | Both plots retain the comparison periods. The map, block list, summary and CSV narrow to the selected period. Select again or clear the period to remove the restriction. |
| Select a block | The list frames and highlights the block. **All details** includes species, auction date, source status code and harvesting attributes. **Licence and auction results** opens the matching licence and block in `/dev/forestry/timber-sales`. |
| Map tools | Layer and label visibility, quarter legend, streets, topography, imagery, geolocation, zoom, scale, fit and in-page bookmarks. The reference web map supplies no named bookmarks. |
| Layout and resources | Resizable and expandable panels, mobile stacking, reset, filtered CSV and a **Schedules & info** dialog with the 12 business-area PDFs, contacts, bid results, engagement guidance and source links. This replaces the reference's opening notice and link panel. |

## GeoToolkit options

The dashboard uses three [shared GeoToolkit controls](https://github.com/ahzs645/geo-toolkit/blob/main/API.md#linked-dashboard-controls). PGMaps owns the warehouse queries, fiscal rules, filter dependencies and map thresholds.

1. **Selectable bars**. `Charts.tsx` uses `SelectableBarChart` from `/visualizations/react`. Both charts share one selected fiscal period. Clicking a bar again clears it. The map, summary, list, table and CSV use that selection.
2. **Searchable dropdowns**. `Filters.tsx` supplies `SearchableSelectField` from `/ui` with office, operating area and licence choices. Changing offices clears the area and licence. Changing year, quarter or category clears a licence that no longer fits. Area names can repeat, so each option shows its office, field team and feature ID.
3. **Zoom ranges and polygon labels**. `SalesMap.tsx` uses inclusive `minZoom` and exclusive `maxZoom` for rendering and picking. At zoom 10, block polygons replace the overview dots and business boundaries disappear. Operating boundaries appear at zoom 7 or on office or area selection. With all layers enabled, `MapPolygonLabels` switches from office codes to area names at zoom 8 and to licence and block IDs at zoom 12. Labels use interior points and allow clicks to reach the map.

## Checks

Run `npm test -- src/pages/dev-bcts-sales src/spaRoutes.test.ts` and `npm run e2e -- bcts-sales`. The browser tests use small synthetic layers and a local map style. For a live check, reset the page, compare block counts against the [schedule service](https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_forest_tenure/MapServer/31), then choose a business area and compare its operating areas, chart totals and exported rows.
