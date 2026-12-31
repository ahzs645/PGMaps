# OpenStreetMap on a map: transit lines and places near by

Two things on a map come from OpenStreetMap in squares. The squares of a trip's own cities travel in its zip. Anywhere else a button fetches the area in view, once:

- **Transit** and **Buses**, beside **Table**: every train, subway, tram and bus line in the lines' own colours, with the stations and their names. Point at a line to read which lines run there. `/trips` and `/dev/trip-options` have it, and what is on is kept for both in the browser.
- **Places near by**, in **Explore** on `/dev/trip-options`: sights, temples, museums, parks, views, baths, theme parks, food and shopping that are not in the trip.

| Part | Where |
| --- | --- |
| The squares a view needs (pure, core-typechecked, like the next two) | `src/lib/osm/squares.ts` |
| The question for the lines, reading the answer, what is drawn | `src/lib/osm/transit.ts` |
| The same for the places | `src/lib/osm/places.ts` |
| One question and one reader for any kind of square | `src/lib/osm/ask.ts` |
| Squares in a file | `src/lib/osm/saved.ts` |
| The copies kept in the browser, and asking | `src/lib/osm/web/keptSquares.ts`, `osm.worker.ts` |
| Photo of a place, with its credit | `src/lib/osm/photo.ts`, `web/useEntryPhoto.ts` |
| What is in view | `src/lib/osm/web/useOsmSquares.ts` |
| Buttons, note and layers of the lines | `src/components/map/useTransitOverlay.tsx` |
| Dots and card of a place | `src/pages/dev-trip-options/NearbyPlaces.tsx` |

To add the lines to a page, call `useTransitOverlay(map)`. Put its `layers` in the `Map`, and its `actions` and `status` in the page's `MapTableToolbar` (with `inlineButton: true` on `useMapTable`, so there is one toolbar). Its `drawn` says which kinds are on the map and some of their colours, for a legend. Anything else read this way is a new `SquareKind` with a question and a reader, never a second worker.

## Where the squares come from

- **From a zip.** `node scripts/trip-options/add-map-data.mjs <trip.zip> --out <new.zip> --cache <folder>` works out the squares within 3 km of the trip's places, reads those and no others, and adds them as `map-data.json` beside `trip-options.json`. `--dry` only counts them. Opening the zip on `/dev/trip-options` puts them in the browser, for `/trips` too. For a trip to four cities in Japan that was 77 squares, 13 MB, or 2.7 MB in the zip.
- **By a button.** Where the browser has no square, the map says **Get the lines of this area** or **Get places near by for this area**. One press fetches what is in view at that moment. Moving the map never asks anybody.
- Either way a square is kept in `pgmaps-osm-v1`, up to 400 of them, until it is cleared in the storage settings. It does not expire: the data is as old as the day it was read.

The map is cut in squares of 0.25° for rail, from zoom 10, and 0.1° for buses, from zoom 12.5, and for places, from zoom 11. One view has at most 9 of a kind, nearest to its middle first.

## The server

`ovp.dresel.systems` answers. It is free without a key, open to apps that say who they are, and has a database for each part of the world (`serverOf`). A square across a border of two parts has only what one of them knows. Never use `overpass-api.de` for this: it is for people who edit OpenStreetMap, asks apps that only read to go elsewhere, and shut this address out.

- One question is asked at a time, across every tab. After a refusal nothing more is asked until somebody presses again.
- Only the square is sent, never a trip or its places.

## Lines

A track is drawn once however many services use it. Each colour on it is a stroke, side by side, at most four. A named service without a colour of its own, such as an express, is left out where a coloured line has the track, and grey elsewhere. Bus lines rarely have a colour in OpenStreetMap, so most are one teal. The overlay shows where lines run, not when: it has no timetable and does not plan a route.

A square that was read stays on the map while it moves. The overlay lies under every layer with a place in the drawing order, so a trip's own routes and pins stay on top. Check it with `scripts/map-loading/setups/transit.mjs`.

## Places

A place is read when it has a Wikidata entry, or was made for visitors: an attraction, a museum, a lookout, a bathhouse, a hot spring. Branches of a chain are left out. An entry says nothing about whether a place is open or worth it. Hours, website and article are shown as OpenStreetMap has them.

`fame` counts the languages that have a name for a place, with a little more for an article, an entry and being an attraction. It is a rough measure: the copy of the Statue of Liberty in Tokyo comes first there, since it is mapped with the names of the real one. `comeInAt` gives each place the zoom its dot appears at, so that dots stand 34 pixels apart and the best known have the room first. What hardly anybody has heard of waits for zoom 12 or 13 however much room there is, and from zoom 16 every place has its dot.

The photo in an open card is the one Wikidata has for the entry, from Wikimedia Commons, with who took it and the licence. It is asked for when the card opens, so it needs a connection. Never show one without its credit.
