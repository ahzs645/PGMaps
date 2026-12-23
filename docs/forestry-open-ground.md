# Find ground to log

**Find ground to log** (`/dev/forestry/open-ground`) shows where a new block could go: an operating area with everything that rules harvest out greyed over, and what is left in white. Code: `src/lib/forestry/openGround/` (reads and counts) and `src/pages/open-ground/` (the page).

## Use it

1. Choose a BCTS operating area or a timber supply area, or zoom the map and press **Use map view**. A plan’s **All blocks** tab opens it round that plan with **Open ground around them**.
2. **Open ground** gives the hectares left, and what grows there: conifer 80 years or older, younger conifer, aspen, birch or cottonwood, and ground without trees. The map can show the slope of the open ground instead.
3. **Where the older conifer is** lists the open pieces, most older conifer first. Choose one, then **Draw here**. The cutblock editor opens on it with the closed ground still showing.
4. **Layers** lists what counts as closed, with its hectares in the area. Turn any row on or off and the count changes at once. Your own polygons can be added as a layer. They stay in the browser tab.

## What counts as closed

On at the start: private land, parks and protected areas, First Nations reserves, logged ground, issued permits, woodlots and community forests, legal and non-legal old growth areas, the old growth review’s ancient forest and remnants, retention and partial retention visual objectives, terrain stability classes 4 and 5, no-harvest winter range and habitat areas, lakes, rivers and wetlands.

Drawn but still counted as open: conditional winter range and habitat, and streams.

Off at the start: big-treed old growth and First Nations woodland licences, which count as closed once ticked, and land tenures, recreation, and power, rail and pipelines, which are only drawn. An area with more than 5% under a First Nations woodland licence says so.

- Archaeology is not a public layer. The page says so and does not guess.
- Terrain stability is mapped for only part of the province. None mapped does not mean stable.
- A layer that could not be read is marked, and its ground is not taken as open without saying so.

## How it is counted

Layers are drawn on a grid of 20 m cells in BC Albers, coarser for a very large area. Each cell is open or closed, so overlapping layers are never taken off twice. Ground joined only by a strip narrower than 100 m is listed as two pieces, and pieces under 10 ha are counted but not listed. Both cut-offs, and the 80 years, are PGMaps’ own. Hectares are to the nearest cell, so measure a block in the editor.

The area’s outline goes to the BC Data Catalogue’s map services. Its name is only used to look it up in the province’s own list.
