# Walking distance

Open **Dev Library → Walking distance** at `/dev/isochrone`. The demo starts
with a 15-minute walk from the Presidio in San Francisco. Switch to Prince
George to start at City Hall. The interaction takes inspiration from
Matteo (@matteodotsui)'s walking search concept.

[Watch the mobile demo (MP4)](assets/isochrone/mobile-demo.mp4) ·
[Desktop](assets/isochrone/desktop.png) · [Selected place in Forest dark mode](assets/isochrone/forest-selected.png) ·
[Phone](assets/isochrone/mobile.png) · [Results](assets/isochrone/matches.png) ·
[One hour](assets/isochrone/one-hour.png) · [Walking route](assets/isochrone/route.png) ·
[Prince George](assets/isochrone/prince-george.png)

Choose **Appearance** in the site navigation to change the cards, controls and
result highlights. Light and dark modes share the evening basemap, keeping the
illuminated streets and place symbols consistent. You can change the theme
while a route is selected.

Drag out from the blue dot, then back in for a shorter walk. Release to
keep that time as a search filter. The dot accepts arrow keys, Page Up/Down,
Home and End. The slider provides the same 1–60 minute range. Clear the time
chip to search all indexed places on the network. The result count opens or
collapses the list on a phone. Select a place to see the route to the nearest
walkable corner. Choose **Start here** to explore from there, or use the
current start label to pick a street on the map.

**Use my location** requests a single browser position only when clicked.
It must be within 200 m of a walkable node in the selected city. Routing
and search run locally. The map requests tiles for the visible area from
[CARTO](https://carto.com/attributions). Street reach and search work without
those tiles once the application and the city's graph have loaded.

## Calculation and coverage

The page reuses the [Flatten datasets and routing engine](flatten-sf-dev.md).
A shortest path tree on directed walking arcs provides distances to all
reachable nodes. Travel time assumes 4.5 km/h (`src/lib/walking.ts`), the
speed City access uses. Each place includes a straight
connector to a walkable node up to 200 m away. Times round up to the next
whole minute. Routes display the network portion. The model omits delays at
crossings, grades, opening hours, temporary closures and accessibility checks.
It is an estimate for exploring the local snapshots.

The San Francisco graph stops at the middle of the Golden Gate Bridge. The
demo adds the continuation of the east sidewalk as a terminal branch for
the illuminated paths, starting at [node 8978535801](https://www.openstreetmap.org/node/8978535801).
The simplified geometry in `src/pages/dev-isochrone/walk.ts` is from
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via
[BBBike's San Francisco extract](https://download.bbbike.org/osm/bbbike/SanFrancisco/),
under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The original
graph still determines available starting points and destinations.

GeoToolkit clips the path geometries at the current budget, including partial
edges from both ends. Its contour is a smoothed visual guide. The time filter
uses the travel times directly, so smoothing over a barrier cannot admit a
place. The map shows a subset of labels to avoid overlap. Search and the
virtualized list include all matches. The table button in the expanded
panel opens the same results for sorting or CSV export.
