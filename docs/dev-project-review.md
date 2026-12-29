# Which Dev pages belong in Projects?

The former Atlas entry now opens **Prince George Census Atlas**. I would move
**Floodplain Change** next, followed by **Nechako water, weather and streamflow**
and **BCER wells**.

I opened 93 local paths, including the Dev library, aliases and the published
LiDAR subpages. I checked the [route list](../src/App.tsx), [Dev cards](../src/pages/DevLibrary.tsx),
[forestry menu](../src/pages/DevForestry.tsx), [static entry pages](../scripts/write-spa-fallback.mjs)
and [project index](../public/data/projects/index.json) for related pages and overlaps.
The review covers page purpose and navigation. External feeds were blocked
during the inventory pass. It does not certify data availability or every tool workflow.
Paths in the tables are relative to `/dev/` unless they start with a slash.

## Moved in this change

| Former entry | Project | Why it fits |
| --- | --- | --- |
| `atlas` | `/projects/prince-george-census` | The existing [linked maps project](project-linked-maps.md) compares 16 of 40 local 2021 Census indicators across 135 dissemination areas. |
| `fallout` | `/projects/fallout` | One historical Canadian network with a shared search across sites and communication lines. |
| `health/msp` | `/projects/msp` | A defined set of B.C. payees and fiscal years with comparable totals. |
| `climate-vulnerability` | `/projects/climate-vulnerability` | A published index, inputs and comparisons by postal area. It belongs in B.C. Climate & Health. |
| `health/wait`, `health/wait/specialist`, `wait`, `wait/specialist` | `/projects/wait-times` | Keep one catalog entry and two distinct views. Canadian ER waits and B.C. surgery waits use different time units and populations. Specialist bookmarks select `?view=specialist`. |

## Recommended next

| Priority | Page | Suggested treatment |
| --- | --- | --- |
| 1 | [Floodplain Change](https://pgmaps.ahmadjalil.com/dev/floodplains) | The 2017–2023 land-cover comparison by watershed is a self-contained study. The route exists outside the Dev menu. Check the public raster source and preserve the distinction between published change and calculated valley confinement. |
| 2 | [Nechako water, weather and streamflow](https://pgmaps.ahmadjalil.com/dev/water-temperature) | Give the three station views one project and cross-link the existing Nechako Watershed Research Portal. Its research records serve a different purpose from the station time series. |
| 3 | [BCER oil and gas wells](https://pgmaps.ahmadjalil.com/dev/bcer) | Keep the map, production records, dashboard, operators, areas and formations together. Show the source date and preserve links to each view. |

## Candidates with a narrower scope

| Pages | Recommendation |
| --- | --- |
| `transit` | A Prince George transit accessibility study would fit if the schedule period is clear. Keep route planning in the interactive map. |
| `forestry/drought-risk`, `forestry/cciss-suitability`, `forestry/fuel-types` | A published regional assessment with fixed assumptions could be a project. Keep the interactive modelling and lookup tools in Forestry. |
| `forestry/timber-sales`, `forestry/bcts-sales` | Both cover the provincial sales schedule. Choose a single public map and a reporting period before adding a catalog entry. |
| `lidar/change`, `corridor` | The Plumas repeat surveys and Prince George tower profiles could each support a guided case study. Keep the model comparisons and simulated alerts clearly identified. |
| `indoor-maps`, `ski-hills` | Strong place-based maps. Keep directions, floor switching, trail planning and rides together. A campus tour or a particular hill guide could be a project. |
| `nechako`, `nechako/portal` | Keep the portal preview, comparison, administration and import tools in Dev. Point readers to the existing research portal and Nechako learning map. |
| `early-learning`, `interact/sewage` | The first is a local-only review. The second uses [sample monitoring points](../src/pages/dev-interact-sewage/data.ts). Keep both out of the public catalog in their present form. |

## Keep as tools, services or prototypes

| Pages | Reason |
| --- | --- |
| `gov`, `gov/air`, `weather`, `aqmap`, `aqmap/main`, `aqmap/ring` | Monitoring dashboards, live weather and alternate displays. Keep variants together. A dated event retrospective could stand alone. |
| `cambio`, `cloudburst`, `viewshed`, `viewshed/terrain`, `isochrone`, `flatten`, `flatten/pg`, `outdoors` | The user supplies a starting point, route, terrain or plan. Outputs vary with each run. |
| `trace`, `mmgis`, `georeference`, `view`, `illustrated-map`, `acknowledgement`, `contract-review`, `legal-rules` | Operational, editing, authoring or review workspaces. A finished atlas, map or mission could be published separately. |
| `data`, `boundaries`, `boundaries/bcer`, `interface`, `interact`, `color-palettes`, `design`, `load` | Data browsing, geometry checks, component demos and styling tools. |
| `forestry`, `forestry/block-planning`, `forestry/legal-review`, `forestry/fresh`, `forestry/castor`, `forestry/airphotos`, `forestry/streams`, `forestry/fish-habitat` | Planning, scenario analysis and evidence gathering depend on the chosen area and user inputs. |
| `forestry/road-design`, `forestry/road-restoration`, `forestry/block-sheets`, `forestry/visual-quality`, `forestry/timber-volume`, `forestry/avast-volume`, `forestry/thlb-impact`, `lidar/restoration` | Engineering, screening and reporting workflows. Keep the two restoration routes together. |
| `lidar`, `lidar/coverage`, `lidar/catalogue`, `lidar/data`, `lidar/tiles` | Survey discovery and import. The catalog already has LiDARBC Data Availability. |
| `lidar/canopy`, `lidar/maps`, `lidar/trees`, `lidar/forestry`, `lidar/species`, `lidar/buildings`, `lidar/transects`, `lidar/compare`, `lidar/volume`, `lidar/inventory`, `lidar/forsite` | Related point-cloud inspection, inventory and comparison tools. Keep them in one workbench. |
| `/dev`, `projects`, `view/edit`, `forestry/patches`, `forestry/roads`, `networks` | Navigation or compatibility links. Preserve the destinations without adding catalog cards. |
