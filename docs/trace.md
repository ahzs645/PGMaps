# Trace for São Paulo and Porto Alegre

The PGMaps Dev Library links to `/dev/trace` and the Portuguese walkthrough at `/dev/trace?lang=pt&tour=1`. Use `/dev/trace?tour=1` for English. Select **PT** or **EN** to change languages. Trace translates its workflow, content and commands. Shared PGMaps controls such as Find tools, panel actions and the interface chooser retain their English labels.

## Workspace

Trace uses the shared PGMaps workspace components from the road designer in build `87221cc8`. In Ribbon, the eight tabs run across the top. The **About the data** button (ⓘ) beside the language switch opens the data sources, licences, the Porto Alegre route assumptions and the pilot proposal; the guided demo's last step opens it too. Use **Alt+Q** to find a command, drag a tab to reorder it, or use the chevron to collapse the tools. The summary on the left is resizable. Summary settings can move the measurements above the map or hide them. Select a material to filter the map and schedule. The schedule also lists records for review.

Choose **Ribbon → Side guide** or **Faixa de opções → Painel lateral** to put the steps down the left with their main actions. The browser remembers the chosen layout. A link with `?interface=ribbon` or `?interface=guide` overrides that preference. Phones show one overview panel at a time. Use **Map**, **Materials** and **Records** to switch panels.

Both layouts share the same project. The `traceKit` registry supplies the labels, icons and layouts to `WorkspaceKitProvider`, `WorkspaceTools`, `WorkspaceHeader` and `InterfaceChooser`. The overview uses `MetricSummaryLayout` and `TiledWorkspace`. The route loads the same `brand/access.css` as Road design. The DDC mark, rule and type are unchanged and the product name reads Trace. The brand is subject to the [DDCNorth usage terms](../public/brand/LICENSE.md).

## Map and chart

The collection, vehicle and atlas views use the same PGMaps `Map` and GeoToolkit MapLibre components as Access and Visual Quality. `src/components/map/WorkspacePointMap.tsx` manages selectable points, connections, the shared layer pane, legend, measurement tools and map table. `WorkspaceMapControls.tsx` keeps fitted locations in view as the pane resizes. It preserves a manually adjusted camera. Use **Fit to data** to frame the current layers again.

Use **Basemap** on the right to choose the street map, satellite imagery or a plain background. The street map and imagery use the application's online providers. The sample has no terrain survey. The straight connections represent planned movement and the numbered stops show vehicle order. They do not provide driving directions. The public atlas has its own dataset and no planned trips.

The material chart uses GeoToolkit’s `renderDonutSvg` through `src/components/ui/share-donut.tsx`. Selecting a segment or its legend row filters the map and upcoming pickups. Selecting it again clears the filter. The layer controls affect the map and its own table. They do not change the cooperative’s totals.

## Present a collection

1. Start with **Reset demo** or **Reiniciar** on a previously used device. It replaces the local sample. Choose **Guided demo** or **Demonstração**.
2. Click a material on the overview. The map connects the matching pickups to the cooperative. Switch to Routes to show the order of stops. Compare list order and shorter tours, then reduce capacity to surface unassigned pickups.
3. Choose **Claim · Bridge Repair Studio**, then **Weigh in**. Enter 120 kg as received and DEMO-R-012 as the receipt. This example represents an independent collector. Claiming reserves a ticket in this browser. Release opens it again. The Plan checkbox independently controls route inclusion. Saving the weight closes the ticket, removes the stop from the plan and creates one local batch.
4. Inspect the earlier Mosaic Market batch. Its 0.5 t declaration and 480 kg receipt remain distinct. A note can document a review without changing the measurements. Try the sample manifest CSV. From a fresh project it adds one batch and identifies two duplicate rows.
5. Show the metal offer. Select a buyer row or chip to load its terms into **Test a counteroffer**, then drag the price and delivery sliders. R$ 4.20/kg times 120 kg gives R$ 504. Delivery costs R$ 90, leaving R$ 414 before other costs. The higher price requires 350 kg. Compare a counteroffer of R$ 4.50/kg with R$ 100 delivery for R$ 440 net.
6. In **Reports**, select plastic. A declaration of 60 kg still needs a reading. The 260 kg declaration with a reading of 245 kg shows a difference of −15 kg. Print the municipal summary or export its CSV. The 1,165 kg measured total includes the new metal reading. Only the cooperative exports contain individual site and document references. Keep them local.
7. Filter the public atlas to show 24 cooperative locations. Select one to see its distance from Horizonte, the sites within 2 km and its nearest neighbours; select a neighbour to move to it.
8. In **Follow a load**, play the glass route and select the buyer on the map. Compare the receipt and invoice. Then try cardboard to see the handcart example.
9. Discuss one material, one participating cooperative, one authorized export and who should see each field.

## Read the evidence

The municipal comparison uses GeoToolkit’s `ShareBars` with the same scale for both series. Select a row to examine a material or a period. Only dates in the register appear. Weeks begin on Monday. Time groups use the batch date, which can differ from the date a receipt was entered. Grouping and selection affect the interactive breakdown only. The printed table and aggregate CSV always cover the entire São Paulo project.

The original six batches declare 1,300 kg. Two declarations totaling 220 kg await readings. The other four declare 1,080 kg and weigh 1,045 kg, so the paired difference is −35 kg. The CSV records the pending quantity and paired difference separately. A blank difference means that no comparison was possible.

## Follow a load in Porto Alegre

Open `/dev/trace?lang=pt&load=glass` for the Portuguese glass example. Replace `glass` with `paper`, `cardboard` or `plastic` for the other cases. Play or scrub the planned route. Select a numbered stop to open its first record. Select an individual event in the timeline to highlight its site.

| Example | What to show |
| --- | --- |
| Glass | The cooperative scale ticket is missing. The buyer recorded 7,400 kg against an invoice for 10,000 kg. The records alone cannot explain the gap. |
| Paper | Five handovers document the trip from market to mill. The buyer weighed 100 kg less than invoiced. |
| Cardboard | An independent collector estimated 300 kg and delivered 280 kg by handcart. The diesel model assigns zero fuel to this trip. |
| Plastic | The last delivery is planned. The buyer reading and the invoice difference remain unknown. |

These fixed examples never enter São Paulo inventory, offers, reports or exports. They adapt the scenarios and seven saved OSRM driving routes from DDC North’s `PGMaps-TRACE` Brazil pilot, branch `brazil-circular-poc`, revision `75698a5d`, file `src/trace/trailRoutes.json`. The routes use [OpenStreetMap data © its contributors](https://www.openstreetmap.org/copyright) under ODbL. The handcart path uses a driving route as a proxy. Dashed legs lead to sites awaiting review or delivery. Replay shows the path with a compressed time scale. No GPS, routing service or photo storage is connected.

Illustrative diesel consumption is 14 L/100 km for small trucks and 32 L/100 km for large trucks. The estimate multiplies total planned litres by 2.68 kg CO₂/L. It includes pending legs. It excludes other emissions and gives no avoided emissions credit.

## Implementation and boundaries

- The supplied TRACE collection scenario, receipt rules, buyers and equal-load comparisons are adapted in `src/pages/dev-trace`. The demo adds collector roles, simulated manifest identifiers and linked receipts. Where pickups share a meeting point, the map opens a choice of records at their actual coordinates. The JSON export retains the original Trace v1 fields. The original workspace can read the base project and may discard additional fields.
- Numbers and institutions in the sample operation are fictional. A planned estimate never becomes stock. Measured stock is assumed unsold. A missing observation stays unknown. A recorded zero counts as a measurement. Receipt coverage requires both a reading and a reference. Neither a matched declaration nor a CDF text entry verifies recycling.
- The supplied research did not establish a usable national manifest feed. The source README describes a catalogue metadata download. The seven-column CSV is an illustrative adapter, with a shared movement key agreed for this example. It accepts up to 250 rows per import and compares origin, date, material and normalized kg before merging. Incompatible declarations stop the whole import. The example makes no requests to government or buyer systems.
- Travel uses first-fit capacity assignment and the shorter of input order and nearest neighbour per load. Distance is great-circle distance multiplied by 1.25. Departures are at 08:00, with 24 km/h and stop service times. All vehicles return to the cooperative. The map and schedules are planning estimates without street directions, traffic or time-window guarantees.
- Device storage uses the local browser key `pgmaps:trace:v1`. Storage can be disabled in restricted browsers. Export before closing the tab. There are no accounts, permissions, server synchronization or filing services. Use fictional data only.
- The public catalogue selects fields from the uploaded GeoSampa snapshot, 2 December 2026 UTC. It contains 128 Ecopontos and 24 cooperative sites. See [the attribution and changes](../src/pages/dev-trace/DATA-LICENSE.md). The snapshot cannot establish current operations or participation. No links to the demo trips are inferred.
- Street tiles are credited to CARTO and OpenStreetMap contributors. Imagery credits are available through the map’s information control. Inter is bundled under the [SIL Open Font License](../public/brand/Inter-OFL.txt).

## Build and checks

Use the PGMaps checkout with its pinned submodules initialized recursively. Run `npm ci`, then `npm run dev` and open `/dev/trace` on the development server. The route ships with the main PGMaps build.

Run `npm run build` for PGMaps, `npm test -- src/pages/dev-trace` for calculations, and `npm run e2e -- tests/e2e/trace.spec.ts` for the English desktop walkthrough, Portuguese phone entry and workspace interactions. The route is in the static host fallback list for direct navigation.

## Standalone build and export

Trace also builds as a site of its own and exports to a repository of its own (DDC North's `trace`), the same way the road designer goes to Access ([standalone build and export](forestry-road-design/standalone-build.md)). The machinery is shared: `scripts/standalone/graph.mjs` walks the imports and `scripts/standalone/export.mjs` writes the snapshot. Trace's part is its manifest.

- **Boundary.** `scripts/trace/manifest.mjs` lists Trace's own code (`src/pages/DevTrace.tsx`, `src/pages/dev-trace/`, `standalone/trace/`), the shared folders it may reach, the `public/` files it loads (`brand`, `interface-previews`, `favicon.svg`) and its submodules (`packages/geo-toolkit`, `vendor/brandkit`). `npm run trace:check-boundary` fails when Trace imports another page or the app shell. `npm run check:all` runs it before every merge.
- **Build.** `npm run trace:build` builds `standalone/trace/dist/` from `standalone/trace/main.tsx` and `vite.trace.config.ts`, then checks it with `standalone/trace/verify-build.mjs`. `npm run trace:dev` serves it on port 42181. Trace opens at the site's root, and its links keep working: `/?lang=pt&tour=1`, `/?load=glass`.
- **Export.** `npm run trace:export -- --out ../trace --commit` writes the snapshot into another git working tree, with its own `package.json`, pruned lockfile, configs, `README.md`, `AGENTS.md`, `wrangler.jsonc` and `.github/workflows/build.yml`. `EXPORTED-FROM.json` records the PGMaps commit and every file written. Add `--push origin --branch main` to push. **Trace standalone** (`.github/workflows/trace-standalone.yml`, by hand) does the same from GitHub Actions with a `TRACE_EXPORT_TOKEN` secret. Develop in PGMaps: a change made only in the exported repository is replaced by the next export.

| Variable | Default | What it sets |
| --- | --- | --- |
| `TRACE_BASE` | `/` | The path the standalone site is served from |
| `VITE_TRACE_BACK_URL` | `/dev` in PGMaps, empty standalone | Where the header's back arrow goes: a route, an https URL, or empty for none (`src/pages/dev-trace/deployment.ts`) |

Set them in `standalone/trace/.env`, a git-ignored `.env.production.local` beside it, or the build's environment. Browser storage is per origin, so a standalone site starts from the sample and never sees the project saved on PGMaps.
