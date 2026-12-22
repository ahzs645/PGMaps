# Timelines page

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

## What each one shows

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
nothing here changes it.

## How it is built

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

## Local data

The food inspection files come from `npm run data:sync-from-bcdatamapper`, which `npm run dev` runs first.
Without them those eleven scrubbers say the records could not be loaded.
