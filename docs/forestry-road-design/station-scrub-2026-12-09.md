# The selected station, held outside page state (9 December 2026)

A hover or drag along the road changes the selected station on every frame. With the station in
the designer page's React state, each step re-rendered the whole page; only the design sidebar
was shielded (`memoWithLatestHandlers`). The station now lives in a store, and only what shows it
subscribes.

## How it works

- `stationStore.ts` (DOM-free) holds the station asked for: `get`, `set` (a value or an updater;
  an unchanged value notifies nobody) and `subscribe`. `useRoadWorkspace` makes one store
  (`w.stationStore`); `setStation` is its `set`, so it never changes identity.
- `roadStation.tsx`'s `createStationScope` makes the page's scope, `PageStation`. `PageStation.Root`
  wraps the page's output, subscribes once, and derives the page's view of the station with
  `stationViewOf`: the section shown (`at`, the calculated station nearest the one asked for, or a
  typed station evaluated exactly), its readout, a typed station's note and a design-only road's
  file ground. Root also provides the sidebar's `RoadStationProvider` and the plan's
  `useSelectedSection`.
- Each pane that shows the station renders inside `PageStation.View`, which re-renders with the
  station while the page around it stays put: the profile, the mass-haul and grade charts, the
  section and its tools, the 3D view, the engineering summary, the landing panel, the station
  table, the station bar and a running lesson's snapshot.
- Handlers read the committed view (`readAt`, `readStation`) when they run: saving the section
  CSV, shifting the section or the formation, a typed station's nearest occurrence, playback.
- The plan is given no station. Its few parts that show one read it themselves through
  `useShownSection`: the `road-section` source (`PlanSectionSource`), the active marker
  (`PlanActiveStation`), the chainage labels (`PlanStationLabels`, each label memoized, so a scrub
  adds and removes one label at most) and the follow-station pan (`FollowStation`). A plan given a
  `station` prop (a test, a page without the scope) uses it as before.
- The sight distance panel follows the station only in `SightAtStation` and two `StationValue`s, so
  a scrub with the panel closed renders nothing of it.
- A typed station is let go when any other selection moves the station: a store listener compares
  with the typed station as it stands when the update runs, because the next keystroke may already
  have replaced the one the listener was added for (found by `forestry-road-stations-culverts.spec.ts`).

## What was measured

`scripts/road-design/measure-station-scrub.mjs` against the dev server, the training example in the
workbench at 1512 × 982: a press on the profile dragged across 70% of it in 60 moves, two frames
after each. Components are those React rendered; render time is the root's `actualDuration` (dev
build); long frames are long-animation-frame entries over the whole drag.

| Per step                  | Station in page state                                     | Station in the store                                                                     |
| ------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Commits (with work)       | 2 (1)                                                     | 2 (1)                                                                                    |
| Components rendered       | 670                                                       | 107                                                                                      |
| Render time, dev build    | 35 ms                                                     | 18 ms                                                                                    |
| Long frames over the drag | 15 (896 ms, worst 79 ms)                                  | 0                                                                                        |
| Where rendering started   | the page, 4 sidebar `StationValue`s, `SightDistancePanel` | `PageStation.Root`, 4 `PageStation.View`s, 4 `StationValue`s, the plan's 4 station parts |

The second commit each step renders nothing in both cases.

Of the 107 components left, the profile chart is about 49 and the section chart about 19; between
them they hold most of the remaining render time (`SizedChart` about 2.7 ms and `CrossSectionChart`
about 2 ms a step). Both redraw because they show the station. Keeping the profile's drawing apart
from its station cursor is the next step if a scrub needs to be cheaper still.

## Checks

- Unit: `stationStore.test.ts`, `roadStation.test.tsx` (a scope re-renders only its `View`, the
  plan's part and the sidebar's `StationValue`; a pane given its own station keeps it), and every
  test under `src/pages/dev-forestry-roads/` and `src/pages/help/`.
- Browser: `forestry-road-band-scrubbing`, `forestry-road-plan-hover` and
  `forestry-road-stations-culverts` pass. `forestry-road-section-assembly`'s phone case fails the
  same way without this change.
