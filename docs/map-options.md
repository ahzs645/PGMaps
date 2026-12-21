# Map options

One typed record for what a map lets its reader set: units, bearing reference, contours and the terrain analysis drawn from the DEM with its filter values. The coordinate format is offered beside them but is not in the record: every map shares one (below). A page opts in; nothing changes on a map that does not.

| Piece                                                                         | File                                      | What it is                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MapOptions`, `DEFAULT_MAP_OPTIONS`, `parseMapOptions`, `serializeMapOptions` | `src/lib/mapOptions/mapOptions.ts`        | The record and its defaults. No DOM or network access; the core type check holds it (`scripts/core-typecheck/files.txt`), so PGMaps Field can read the same record. `BearingReference`, `TerrainAnalysisKind`, `AspectSector` and `ASPECT_SECTORS` are the toolkit's, re-exported. |
| `formatElevation`, `formatDistance`                                           | same                                      | `1,250 m` / `4,101 ft`; `640 m`, `12.3 km` / `328 ft`, `3.1 mi`, in the toolkit's pinned locale.                                                                                                                                                                                   |
| `terrainKindUses(kind)`                                                       | same                                      | Which filter values a terrain kind reads (elevation band, slope range, aspects, time).                                                                                                                                                                                             |
| `shadeInstant(options, now)`                                                  | same                                      | The moment the shading is drawn for: `now` while following, else today's date at `shadeMinutes`, in the browser's time zone.                                                                                                                                                       |
| `useMapOptions(storageKey, defaults?)`                                        | `src/lib/mapOptions/useMapOptions.ts`     | `[options, update(patch), reset()]`, kept in this browser.                                                                                                                                                                                                                         |
| `MapOptionsPanel`                                                             | `src/components/ui/map-options-panel.tsx` | The controls, for the Layers control's `children` or a sidebar.                                                                                                                                                                                                                    |
| `MapStatusBar bearingReference`                                               | `src/components/ui/map-status-bar.tsx`    | The status bar's bearing in the chosen reference, labelled `T` or `M`.                                                                                                                                                                                                             |

## The record

| Field                          | Default                            | Notes                                                                                                                           |
| ------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `units`                        | `'metric'`                         | `'metric' \| 'imperial'`; only what is shown changes.                                                                           |
| `bearingReference`             | `'true'`                           | The toolkit's `BearingReference` (`calculations/bearings.ts`), `'true' \| 'magnetic'`.                                          |
| `contours`                     | `true`                             |                                                                                                                                 |
| `terrainAnalysis`              | `null`                             | `'slope' \| 'aspect' \| 'elevation' \| 'flat' \| 'custom' \| 'shade'`, the toolkit's terrain analysis kinds; `null` draws none. |
| `terrainOpacity`               | `0.6`                              | 0 to 1.                                                                                                                         |
| `minElevation`, `maxElevation` | 500, 2000 (the toolkit's)          | Metres always, whatever `units` shows; held to −500 … 9000.                                                                     |
| `minSlope`, `maxSlope`         | 35, 45 (the toolkit's)             | Degrees, held to 0 … 90.                                                                                                        |
| `aspects`                      | `['N', 'NE', 'E']` (the toolkit's) | Compass order, no repeats; an empty list matches no aspect.                                                                     |
| `shadeMinutes`                 | `null`                             | Minutes after local midnight, 0 to 1439, drawn on today's date (`shadeInstant`); `null` follows the present time.               |
| `temperatureDisplay`           | `'air'`                            | `'air' \| 'feels-like'` (`src/lib/weather/forecastUnits.ts`): which temperature a weather readout leads with. PGMaps Field keeps its own copy in its settings. |

`parseMapOptions(value, defaults?)` never throws. It takes a record, its JSON text or anything else; a missing or invalid field takes its default, a number is held to its limits, a range given high to low is swapped, and aspects are filtered, deduplicated and put in compass order. `null` is a value for `terrainAnalysis` and `shadeMinutes`, not a missing field; `shadeMinutes` is rounded to a whole minute and held to the day. The defaults it is given are checked the same way. A stored `coordinateFormat` or `shadeTime` from before is ignored, so an old shade time migrates to following the present.

The shade time is a time of day, never a date. It was first stored as a whole timestamp (`shadeTime`), so 14:00 set in December still drew December's low sun when the page was opened in April, while the slider read 14:00. A page turns the minutes into the moment its layer draws with `shadeInstant(options, new Date())`, passes `null` on while following (the toolkit's `MapTerrainAnalysis` then steps the present itself), and memoizes the moment on the minutes and the local calendar day, so a fixed time does not give the layer a new time, and new tiles, on every render. The ski page's `useShadeTime` (`src/pages/dev-ski-hills/SkiTerrain.tsx`) does this.

The types come from the toolkit's modules (`@pgmaps/geo-toolkit/calculations/bearings`, `@pgmaps/geo-toolkit/terrain/analysis`), not the `/terrain` entry, whose DEM tile loader needs a browser and would fail the core type check. The filter defaults are the toolkit's `DEFAULT_TERRAIN_ANALYSIS_FILTER`, so the two cannot drift; its `flatMaxSlope` is not an option here. `mapOptions.test.ts` asserts each type equals the toolkit's.

## Keeping the options

`useMapOptions('pgmaps-<page>-map-options', pageDefaults)` keeps the options under that key, the same pattern as `useStoredImageryBasemap`: storage that is missing or throws leaves the options for the session. A page's defaults go over `DEFAULT_MAP_OPTIONS` and are compared by content, so a literal is fine. Only a change is written, never the defaults a page opened on, so a page that changes its defaults later reaches everyone who has not set the options themselves; `reset()` returns to the defaults and removes the stored copy. Every change goes through `parseMapOptions`, and two changes in one handler build on each other.

It is a plain hook, not an Effect atom (`docs/state-atoms.md`): it is a browser preference kept in `localStorage`, read by one page, and it starts no asynchronous work. A tool already on atoms that needs the options in its atoms can hold them in a `keepAlive` atom seeded from the same key and format.

## Coordinate format and bearings

The coordinate format is the app-wide store every map's status bar and right-click menu print (`src/components/ui/map-coordinate-format.ts`, kept under `pgmaps.coordinateFormat`). The panel's Units group reads and sets that store directly (`useMapCoordinateFormat`, `setMapCoordinateFormat`), so clicking the status bar's coordinate and choosing in the panel are one setting; `MapOptions` holds no copy and the panel calls no `onChange` for it.

The bearing reference reaches the status bar as a prop: `<MapStatusBar bearingReference={options.bearingReference} />`. Left out, the bearing prints as before (`↻ 23°`). Given, it is labelled through `formatBearing` (`↻ 023° T`); with `'magnetic'` it is converted by `bearingInReference` with `magneticDeclination` at the map's centre on today's date, worked out once now and once per `moveend` (`followDeclination`), never per frame. As before, the bearing shows only once the camera is turned. Wiring the prop through `map-essentials.tsx` for a page is the page's change.

## The panel

```tsx
const [options, setOptions] = useMapOptions('pgmaps-ski-hills-map-options', { terrainAnalysis: 'slope' })

<MapControls position="top-right">
  <MapLayersControl basemaps={BASEMAP_CHOICES} basemap={basemap} onBasemapChange={setBasemap}>
    <MapOptionsPanel
      options={options}
      onChange={setOptions}
      sections={['units', 'terrain']}
      terrainKinds={['slope', 'aspect', 'custom', 'shade']}
      labels={{ slope: 'Avalanche slope angle' }}
    />
  </MapLayersControl>
</MapControls>
```

- `sections` picks and orders the groups (`'units' | 'bearing' | 'contours' | 'terrain' | 'weather'`, default all but `'weather'`, which a page with weather readouts asks for: `/dev/weather` shows `['units', 'weather']`). `terrainKinds` picks and orders the kinds; `labels` renames one over `TERRAIN_KIND_LABELS`, so a page's own wording (ski terms, say) never enters the general code.
- The terrain group shows _Off_ and the kinds; pressing the chosen kind again switches it off. With a kind on, it adds the opacity slider and only the inputs that kind reads: the elevation band for elevation and custom, the slope range for custom, aspect chips for aspect and custom, and the time of day with _Now_ for shade. A range's two thumbs stop at each other rather than cross. Elevations are labelled in the chosen units and stored in metres.
- The time slider sets `shadeMinutes`, a time of day in the browser's time zone, drawn on whatever day the map is viewed; unticking _Now_ fixes the present time to the slider's 15-minute step, and ticking it goes back to following the present.
- Built only from shared pieces: `SegmentedControl` for units, coordinates and bearings, `CheckboxField` for contours and _Now_, `FilterChipGroup` for the kinds and aspects, `NumericRangeField` for every slider. Every control is in flow. Never put a portalled control (`StyledSelect`, a popover) in it while it sits in the Layers control: that panel closes on a press outside itself and when the pointer leaves it, so a dropdown's list, which is portalled, would close the panel as it opens.
- The panel holds nothing; the page applies the options to its layers.

Tests: `mapOptions.test.ts` (including the toolkit types and defaults), `useMapOptions.test.tsx` (including storage that throws or is missing), `map-options-panel.test.tsx` (including the shared coordinate format), `map-status-bar.test.ts` (`cameraReadout`, `followDeclination`), `src/pages/dev-ski-hills/SkiTerrain.test.tsx` (the memoized shade time).
