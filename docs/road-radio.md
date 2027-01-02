# Resource road radio

Open **Forestry tools → Resource road radio** at `/dev/forestry/road-radio`.
The public index is a dated reference. Check current signs and local notices.
No sign location, active assignment, road geometry, radio propagation or right of access has been verified here.

## Using the atlas

- Search with a road name, district, RR label or MHz. The address retains `q`, `district`, `channel`, `sheet` and `review`. Try `?district=DPG` or `?q=Kluskus+500`.
- **Names** includes rows from tables and named areas. **Dots** lists printed text positions. A name can link to a single matching label. The underlying name keeps its location blank. **Maps** includes the original PDFs and district notices even for sheets without coordinates.
- **Table** exports filtered named records or label positions. **Channels** shows federal RR and LD definitions. Only RR labels can be linked to planning sheets. **Guide** contains the dated local procedures, source differences, sign forms, history, Quesnel archive and source links. The complete public JSON is available under **Sources and map credits**.
- **My notes** stores unverified observations in this browser. Use **Export notes** before clearing storage or moving devices. Importing a version 1 notebook merges identical IDs once and rejects conflicting copies as a whole. The public export excludes the notebook. A personal CSV or notebook may contain sensitive coordinates.

## Reviewing layers

Open **Layers** to switch overlays independently. **Explore** shares its sheet, channel, district and search filters with the planning features. The BC extraction audit always reports whole sheets. A missing polygon or line does not establish a missing assignment.

| Overlay | What it shows |
| --- | --- |
| Channel areas | Dated candidate boundaries from PDF linework or coloured patches. Raster edges are approximate. |
| Road segments | Road ink, including centre traces through buffered paths. Consult the printed kilometre ranges separately. Nothing projects kilometre numbers onto a line. |
| Kilometre markers | 138 recorded sign locations in the Kootenay Lake extract, including one without a number. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [quimby5](https://github.com/quimby5/KootenayLake_FSR_kms). |
| Radio signs | Located observations with a sign reference. The 18 PofBC panel records are reference material. Their dates have different meanings and do not establish the installation date. |
| Historical assignments | Compare the 18 located disagreements from the April 2015, November 2015 and 2016 documents. The timeline uses printed positions from the indexed sheets. The nineteenth named discrepancy has no mapped position. |
| Field verification | Located personal observations. **My notes** also lists records without coordinates. Each record can include local time, kilometre limits, a finding and a resized JPEG. |

For a private geometry pack, use **Open geometry pack** and select the BC DataMapper version 1 GeoJSON or gzip file. Validated geometry is kept in this browser's IndexedDB until removed. The import limit is 32 MB expanded. Keep the original file as a backup. GeoJSON exports can be reopened as a smaller pack. KML is for external GIS review. Exports from this panel include only visible planning shapes. The separate notebook export includes personal coordinates and photos.

**Check a location** accepts longitude and latitude or a one-time device location. It searches visible areas containing the point and strokes within 250 metres, a review radius chosen to inspect nearby traces on small-scale maps. It lists competing results without selecting an operating channel. No live tracking or automatic radio changes occur. Follow current posted instructions.

## Refreshing the data

1. Initialize the pinned BC DataMapper submodule. Follow [the pipeline guide](https://github.com/ahzs645/bcdatamapper/blob/b79377c75ddac9400a6d4e30bbe7cb67c0c8463e/datascrapers/bc/road-radio/README.md) to generate a local pack, validate the geometry and refresh the public audit. Source maps and generated geometry stay outside Git.
2. Run `node scripts/sync-bcdatamapper-data.mjs --road-radio` for this tool alone. The standard sync includes the same three public files. A missing supplement leaves the original catalogue and notebooks usable.
3. Set `RADIO_GEOMETRY` to an absolute path to exercise a real local pack in the browser tests. The default smoke test uses a small synthetic line. Keep the Quesnel historical table and its operator codes separate from RR assignments.

## Adding published records

The lazy page loads [catalogue.json](../src/pages/dev-road-radio/catalogue.json) through the shared DataFiles service. The [model](../src/pages/dev-road-radio/model.ts) validates and indexes the snapshot. No network service or manual list of map layers is needed for a new record.

1. Retain the edition date, source URL and any local notices. Give a new edition a stable, unused positive sheet ID. Use an existing natural resource district code or add its simplified WGS84 geometry to `districts`. List notice links in district order. Keep uncertain dates as printed strings.
2. Enter named stretches separately in `entries`. Keep the printed MHz as text in `printed` when available. Federal MHz values come from `channels`. Use `Conflict` with a note for unresolved differences, `Proposed` for proposals and `Planning only` for other map evidence. For a second published assignment keep the sheet's alternate URL and the row's alternate code. Keep the older Quesnel operator codes in `codes` and `roads`.
3. Add a `labels` record only when a PDF text position is known. Use a stable unique ID, longitude then latitude in WGS84, and page percentages from the top left. The initial positions use embedded PDF georeferences, with manual label placement on the two Mackenzie sheets. Selkirk and Haida Gwaii have no usable embedded georeference in this edition. Some labels are unnamed and some insets were omitted. Never snap them to roads or derive channel changes from proximity.
4. Link each new call or history entry to the relevant key in `sources`. Update `checked`, the inventory assertions in [model.test.ts](../src/pages/dev-road-radio/model.test.ts) and any new edge cases. Run `npx vitest run src/pages/dev-road-radio`, `npx playwright test tests/e2e/road-radio.spec.ts` and `npm run check:changed`. An incompatible format needs a new reader version. Keep notebook migrations separate.

## Provenance

The initial research snapshot was checked on 1 January 2027. It indexes the [B.C. planning sheets](https://www2.gov.bc.ca/gov/content/industry/natural-resource-use/resource-roads/radio-communications/channel-maps) and the ISED Appendix RR list. The snapshot links to the publishers for source maps, licence terms, safety guidance and individual documents. The list of roads is selective and labels can repeat.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). District outlines derive from `WHSE_ADMIN_BOUNDARIES.ADM_NR_DISTRICTS_SPG`. Provincial planning maps © Province of British Columbia.
