# BC Timber Sales

Open **Forestry → BC Timber Sales** at `/dev/forestry/timber-sales`. Filter by business area or fiscal quarter, or search by licence, block, field team or location. A block search keeps the whole licence in the results so its totals still include all scheduled blocks.

At province scale, a dot marks the centre of each licence's bounding box. Zoom in to see individual scheduled block polygons. Select a block to inspect its volume, merchantable area, species composition, silviculture and yarding system. **Show authority boundary** adds a separate rose outline where the province publishes a matching harvesting authority.

The URL records the licence and optional block. For example, `/dev/forestry/timber-sales?licence=TA2004&block=AM5BC` opens the current record. A shared link always queries the current sources. Blocks can leave the schedule. Enter a full six-character licence number to look up an older sale.

## What each source provides

| Source                                                                                                                              | Coverage and interpretation                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [BCTS Sales Schedule](https://catalogue.data.gov.bc.ca/dataset/bcts-sales-schedule-public-access)                                   | Four rolling fiscal quarters refreshed by B.C. in April, July, October and January. The map uses the polygon rings from `BCTS_SALES_SCHEDULE_SV`. Each `LICENCE_ID` groups distinct `BLOCK_ID` values. Missing block measurements make the corresponding total unreported. Schedule codes alone cannot establish an auction outcome. |
| [Forest Tenure Harvesting Authority Polygons](https://catalogue.data.gov.bc.ca/dataset/forest-tenure-harvesting-authority-polygons) | Selecting a licence queries `FTEN_HARVEST_AUTH_POLY_SVW` for its exact `FOREST_FILE_ID`. Timber sale authorities can supply the recorded client, district, office, timber mark, issue date and calculated expiry. An absent authority leaves the auction outcome unknown.                                                            |
| [Timber Sale Status](https://www.for.gov.bc.ca/mof/wapr/bcts02/)                                                                    | **View auction result** opens the province's report for that licence inside PGMaps. The service covers auctions after April 1, 2003. Auction volume and rates belong to that auction and may differ from the schedule. The dialog includes a direct link if the browser cannot display the report.                                   |

## Data handling

The schedule is marked Access Only. The browser requests both spatial layers directly from DataBC. PGMaps does not redistribute snapshots. Incomplete responses, duplicate blocks and conflicting auction records cause a retry prompt so partial totals stay off the map. The two requests can be retried independently.

The auction service provides a single-licence web page. Browser origin restrictions prevent PGMaps from automatically reading its contents. To compare a report with the schedule, copy the report including the heading, expand **Pin a copy to this licence**, paste the text and choose **Pin auction summary**. Only a single report with a matching licence and a single status is supported. A different auction date triggers a warning. Winner and bonus bid require an approved award. The summary stays in this tab until removal, reload or leaving the tool. Shared links exclude it.

## Verification

The unit and browser tests use synthetic records. Run them with the development prerequisites installed.

```sh
npx vitest run src/pages/timber-sales
npx playwright test tests/e2e/timber-sales.spec.ts tests/e2e/forestry-tools.spec.ts
```
