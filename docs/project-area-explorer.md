# Area explorer projects (`area-explorer-v1`)

An area explorer is a project you look through rather than read: a map of areas (polygons) with
figures for each, a search, filters, a colouring choice, a list, the shared table with CSV and Excel
downloads, and a click that focuses one area. `public/data/projects/bcts-operating-areas-lidar.json`
is the working example.

Code: the parser `src/lib/projectAreaExplorer.ts` (DOM-free, hand-written), the renderer
`src/maps/project-areas/` (`ProjectAreaExplorer.tsx` orchestrates, `AreaExplorerSidebar.tsx` draws the
sidebar, `FocusFrame.tsx` the dimmed map and outline of any focused area, `areaModel.ts` holds rows, search, filters, figures and templates and is DOM-free,
`useAreaLevels.ts` loads each level once (the shown level first, then the others behind it, so a tab opens on its polygons; a tab opened before its level is read keeps the page and the phone's sheet in place and says so in the sidebar), `LidarBcFocusLayer.tsx`, `FocusLegend.tsx`, `focusGround.ts` and `focusShapes.ts` draw a focused
area). `ProjectWorkspace.tsx` mounts it for `workspace.type: "area-explorer"`.

## The package

The envelope is the usual project package (`kind: "research-pack"`, `scenes: []`). The workspace:

```json
{
  "type": "area-explorer",
  "schema": "area-explorer-v1",
  "map": { "center": [-124.6, 53.9], "zoom": 4.4, "minZoom": 3, "maxZoom": 15 },
  "labels": { "loading": "Loading areas…", "unavailable": "The areas could not be read" },
  "levels": [ ... ]
}
```

Each **level** is one set of areas, shown as a tab (operating areas, business areas):

| Field | Meaning |
| --- | --- |
| `id`, `label`, `singular`, `plural` | The tab and how the sidebar names one and many. |
| `data` | The polygons: a `/data/…` path or an HTTPS URL (GeoJSON). |
| `parts` | Optional, 2–12, for an ArcGIS `/query` URL only: read as that many smaller queries at once (`readQueryInParts`, `src/lib/arcgisQueryParts.ts`). The service generalizes and projects every shape before its first byte, so one query of BC's 700 operating areas waits about 2.2 s and six about 0.9 s (11 December 2026). The ids are read first, and a part cut short or a count that differs refuses the level, never draws part of it. |
| `attributes` | Optional join: `data` (a `/data/` JSON of records), `boundaryProperty` on the polygons, `attributeProperty` on the records, `recordsProperty` when the records are not the file's `records` array. Read through `loadStorySource`, as story layers are. |
| `idProperty`, `nameProperty` | Each row's id (kept as a string) and name. A repeated id keeps its first polygon. |
| `colourBy` | Colourings to choose from: `property`, `classes` (`value`, `label`, `#rrggbb`), `otherColor`. The legend lists the classes with counts; a click hides a class from the map, list, figures and table alike. An optional `hatch` and `focusView` are below. |
| `fields` | What the card and table show: `property`, `label`, `format` (`text`, `number`, `percent`, `hectares`, `year`, `years`), `table`, `card` (both default true). The card draws a `percent` as a labelled bar on a 0–100% scale and the rest as rows. `amount` on a percent names the property holding its hectares, printed beside it (give that field `card: false`); `of` on a `number` names its total, so the card reads "24 of 29". A percent or hectare column writes its unit into the download's header (`exportHeader`). |
| `summary` | The figures over the rows shown: `count`, `sum` of a property, or `ratio` of two sums (a percentage of a total, never a mean of percentages). Counts and sums are drawn as tiles, ratios under them as labelled bars on one 0–100% scale, each in the order given. A figure whose field no shown row holds reads `–`, never zero. |
| `search` | `placeholder` and the `properties` searched beside the name. Arrays and objects are searched by their values, so a list of flights finds a year or a project. Words are folded (case, accents, dashes). |
| `filters` | One dropdown per `property`, its choices the field's distinct values. |
| `sort` | The list's order: `property`, `direction`. Missing values sort last. |
| `lists` | Lists on the card: `property` (an array of objects), `label`, `text` and an optional `href` per item, as templates. |
| `links` | Links on the card, as templates. |
| `drill` | Opens another level's areas inside this one: `level`, `property` (on that level), `value` (on this one), `label` (`{name}`, `{count}`). The drilled level starts with no search, filter or hidden class. A drill to a level the package does not hold is dropped. A focused area draws the areas it drills to (below). |
| `focus` | What a focused area draws (below). |
| `note` | The figures section's subtitle. |

A **template** fills `{key}` from the item, then the row; in a link each value is URL-encoded. A link
fills to a site path or an HTTPS URL, or the parser drops it. `{key|number}` groups a count's thousands; a
plain `{key}` does not, so a year stays a year. A `/data/` link opens the file through
`withBase`; another site path opens in the app in a new tab.

## Hatching areas that are two things at once

A colouring gives an area one colour. `hatch` on it draws diagonal lines over the areas that colour
cannot tell apart, such as a BCTS area with some ground listed and some flown with nothing listed:

```json
"hatch": {
  "label": "Partly flown, not listed",
  "color": "#f59e0b",
  "where": [
    { "property": "pointcloud_pct", "min": 0.1 },
    { "property": "flown_unavailable_pct", "min": 1 }
  ],
  "value": { "property": "flown_unavailable_pct", "format": "percent" }
}
```

An area is hatched when every `where` field is a number of at least its `min`; a hatch with a condition
that cannot be read is dropped whole. `value` adds a line to the hatched area's hover card. The legend
gives the hatch its own row and count, and a click shows or hides the lines only: the areas, list,
figures and table stay. The hatch marks the whole area, not the ground inside it, so say so in the
package's `details`. The focused area is not hatched, because its tiles and gap are drawn there.
`AreaHatchLayer.tsx` draws the map and the swatch from one sheet symbol.

## Focusing an area

A click on an area, a list row or a table row selects it, fits the part of the map no phone sheet covers
to it (`fitPadding`) and shows its card. With
`focus: { "type": "lidarbc-tiles", "product": "pointcloud", "gapLabel": "…", "outline": "…" }` the map
also reads LidarBC's tile index under the area with the coverage page's reader (`readProductTiles`)
and draws:

- ground no listed tile covers in red (`FOCUS_GAP_COLOUR`);
- with `flown: { "label": "…", "unflownLabel": "…" }`, that ground split by LidarBC's yearly acquisition
  footprints (layer 0, `src/lib/lidar/lidarBcFootprints.ts`): hatched amber where it was flown, red where
  no footprint reaches, each with its share of the area and the footprint years in the legend;
- the tiles by acquisition year (`yearColorExpression`), newest on top, the legend naming the years present;
- the map outside the area dimmed, and the area outlined.

The legend's toggle changes what colours the area. A pick is kept from area to area until another colouring
is chosen; a colouring's `focusView` sets the view an area opens in (default `tiles`):

| View      | Toggle  | Colours                                                                                                                                                                                    |
| --------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tiles`   | Listed  | The listed tiles by year, as above.                                                                                                                                                        |
| `flights` | Flown   | All flown ground by its newest flight, listed or not, with each year's share; hatched white where nothing is listed from that flight or later. Offered only when the footprints were read. |
| `density` | Density | The listed tiles by the index's stated points/m² (`DENSITY_CLASSES`). Offered only when tiles are listed.                                                                                  |

Pointing at or clicking a spot names the years it was flown, the point clouds listed there, the flights with
nothing listed and the stated density. Density is the index's figure, not a count of points, so label it
"listed". A package that colours its overview by flight year or density takes its colours from `yearColour`
and `DENSITY_CLASSES`; a test holds the BCTS package to them.

`outline` is a template for the area's full outline, read when it is focused. Give it whenever the
level's `data` is simplified for drawing (`maxAllowableOffset`): the tiles and the gap are then read
against the area itself, not a drawing up to the offset off. The gap is painted only once the tiles
and footprints are read, so a slow or failed read never shows the whole area as one. If only the
footprints fail, or the tile list was cut short, the gap stays whole under `gapLabel` and the legend says so.

`focusGround.ts` cuts the area, in BC Albers as the scraper does, into pieces with the same flights and the
same listed tiles. The views, shares and spot cards all read those pieces, and the shares agree with the
card's: 33 BCTS areas read live on 16 December 2026 matched within 0.07 points, each cut in under 0.12 s.
Join the tiles before they meet the area: clipping each to the outline took 5.6 s for Alberni. The focused area's own
class colour is not drawn under the gap, because a see-through red over amber read as flown ground.

The count on the card is every tile the index lists in and round the area, which can be more than the
tiles a scraper counted as overlapping it: tiles that only touch the edge are listed too.

### A focused area with areas inside it

A level with a `drill` and no `focus` of its own, such as the BCTS business areas, draws the drilled
level's areas inside the focused one: in that level's colouring of the same `id` (else its first), with
its hatch, the rest of the map dimmed (`FocusFrame.tsx`). The focused area's own fill is taken away,
because its figure is for the areas inside it: Stuart - Nechako's 93.7% is for 661,634 ha of operating
areas in a 4.6 million ha boundary, and one of its 29 has nothing listed. The legend counts the areas
inside by class. A click on one opens it on its own level with the drill set, in the same colouring;
Back returns to the area it was opened from. Until the drilled level is read, the focused area keeps
its own colour.

## Downloads

The Table button opens the shared table (`useMapTable`) over the rows shown. Its menu downloads CSV
and Excel (`tableXlsxBytes`, exceljs loaded on the click): one sheet, header frozen, numbers as
numbers, empty values as empty cells.

## Linking to the coverage page

A flight's `href` can open `/dev/lidar/coverage/` with the area loaded and that survey's point-cloud
files chosen: `?area=<GeoJSON URL>&name=<name>&survey=<year>|<project>` (`src/lib/lidar/coverageLink.ts`).
The area is read only from this site's `/data/` or the Province's map services
(`COVERAGE_LINK_HOSTS`), so a link cannot make the page fetch elsewhere. The LiDAR workspace keeps
these parameters when it tidies its address (`resolveLidarRoute`, `COVERAGE_LINK_PARAMS`).

## Licensed areas

When the polygons are licensed Access Only (BCTS operating areas), store only the measured figures
in `public/data` and draw the polygons live from the Province's map service, joined by id
(`attributes`). Check the live service against the licensed source (count, names, areas) and say so
in the package's `sourceNote`.
