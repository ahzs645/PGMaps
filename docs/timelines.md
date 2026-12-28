# Timelines

## The maps' timelines

Nine maps have one: Food Safety, ICBC, WARS, Litter, Water, Crime, Drought, CANUE and BC Assessment. The
website and PGMaps Field read the same description, so a date and a window mean the same on either.

- `src/lib/mapApps/mapTimelines.ts` (`MAP_TIMELINES`) holds each map's step, its window choices, the window it
  opens with, what its bars count and what the map shows. A map opens on its latest date with records.
- **Every window ends at the chosen date.** "3 mo" at March is January to March. **To date** is everything up
  to it. CANUE and BC Assessment show one date at a time and have no windows.
- Days are compared as `YYYY-MM-DD` text, so a time zone never moves a record into another month.
- A link holds `date` (`2023`, `2023-06`, or the first day of a week) and `window` (steps, or `all`). A window
  the map opens with is left out. Links with the names used before (`months`, `violationTimeline`,
  `assessmentYear`) still open.
- A week is named by its first day, so **Jul 2–9** is the two weeks from 2 to 15 July. The legend gives the days.

| | Website | PGMaps Field |
| --- | --- | --- |
| State | `useMapTimeline` (`src/hooks`) | `useTimelineControl` (`apps/mobile/src/maps/useTimeline.ts`) |
| Position and days covered | `useTimelineView` (`src/lib/mapApps`), shared | the same |
| Control | the toolkit's `MapTimeline` | `apps/mobile/src/components/MapTimeline.tsx`, above the tab bar |
| Records | with the map | with the map; Water's 18 MB of samples and CANUE's years when the timeline opens |

To give another map a timeline, describe it in `MAP_TIMELINES`, filter its records by the span on both
clients, and write its link through `writeTimelineLink`.

### On the phone

Three of the scrubbers below suit a phone panel, and the options button on it chooses between them:

- **Bars**, the default: the whole record at once. Drag anywhere to move the date, or the window's start to
  resize it.
- **Dial**: the record slides under a fixed mark, and a flick glides. It is the default where bars would be
  narrower than four points, and is offered from thirteen dates up.
- **Years**: a year a row and a month a column, for monthly records of two years or more.

The choice is kept on the phone (`timelineStyle`). The rest of the seventeen need a pointer, a lens or more
height than the panel has.

`Date` is slow in the iPhone's JavaScript engine: reading the 92,000 water samples held the app up for 11
seconds until each different date was read only once. Remember dates by their text in anything that reads a
whole dataset.

## The timelines page

`/dev/timelines` holds seventeen ways to scrub through time, so they can be tried against each other before
one goes into a map. Every one drives the same live map. `?timeline=` opens one by ID.

"Show me" plays a scrubber's gesture with a drawn pointer, the arrows step to the next scrubber, and the
sidebar explains each one and has its tuning sliders. "Copy settings" copies the values you settled on.
Each scrubber keeps its place while you look at the others.

On a phone the panel is one line of controls, one line saying what the mark is on, and a lower canvas
(`compact` in the catalogue; `kit.fit(roomy, compact)` places the marks). Where the drawing already names the
date (`dated`), that line leaves it out.

The vibrate button turns on haptics: a tick for every step of a drag, with or without the click sound. It shows
only on touch devices that can tick. Android uses its vibration call. An iPhone has none, so `haptics.ts` lays an
unseen native switch over the scrubber and has the finger flip it. That relies on how Safari tracks a finger on a
switch, starts about a quarter second into a drag, and cannot tick once the finger is off, so a glide after a
flick is silent there. Check it on a real iPhone after any change: no desktop browser has it.

### What each one shows

| Records | Scrubbers | On the map |
| --- | --- | --- |
| One year of food inspections | Original, Focus ring, Speed gears, Pull to refine, Density lens, Arc dial, Twin rings, Side rail | The place inspected, that day's others, and the four weeks before. Click a dot to go to its date. |
| Food inspections by month | PGMaps today, Window brush, Year grid | Places inspected in the window, larger for more visits |
| Esri Wayback releases | Loaded track, Open a year | The release itself. Dates are asked for the ringed spot, so move the map to ask about another. |
| Sentinel-2 burn ratio, Dixie Fire | Two dates | Both dates, split at a divider you can drag |
| The simulated corridor day (`/dev/corridor`) | Now line | Hazard areas, dashed when forecast |
| B.C. drought reports | Shuttle | Each basin's level that day |
| Mapped rezonings | Event lanes | Rezoned that day, before, and still to come. Click one to go to its date. |

Only the corridor day is simulated.

"PGMaps today" copies the behaviour of the shared `MapTimeline` for comparison. It is not that component, and
nothing on this page changes it.

### How it is built

Everything is in `src/pages/dev-timelines/`:

- `catalogue.ts`: the list, its texts, which tuning sliders each has, and the gesture "Show me" plays.
- `variants/`: one class a scrubber. A `Variant` draws itself on the shared canvas `Kit`, and says three
  things: its readout, its buttons, and its `Scene`, a small plain object such as `{ kind: 'months', from, to }`.
- `hand.ts` and `TimelineScrubber.tsx`: pointer, wheel, keys and "Show me", and the frame loop.
- `MapScenes.tsx`: the map layers for each kind of record. They read only the `Scene`, so a scrubber can
  move to another map by drawing its scene there.
- `useTimelineData.ts` and `useWayback.ts`: the records, read the first time a scrubber needs them.

To add one: write its class, add it to `variants/index.ts` and to the catalogue.

Moving the mark changes paint, feature state or the canvas picture, never a source. The imagery uses the
shared hand-off (`docs/map-layer-loading.md`).

### Local data

The food inspection files come from `npm run data:sync-from-bcdatamapper`, which `npm run dev` runs first.
Without them those eleven scrubbers say the records could not be loaded.
