# Find ground to log

**Find ground to log** (`/dev/forestry/open-ground`) shows where a new block could go: an operating area with everything that rules harvest out greyed over, and what is left in white. Code: `src/lib/forestry/openGround/` (reads and counts) and `src/pages/open-ground/` (the page).

## Use it

1. Choose a BCTS operating area or a timber supply area, or zoom the map and press **Use map view**. A plan’s **All blocks** tab opens it round that plan with **Open ground around them**.
2. **Open ground** gives the hectares left, and what grows there: conifer 80 years or older, younger conifer, aspen, birch or cottonwood, and ground with few or no trees. Under the hectares is the volume standing on it. The map can show the slope of the open ground instead.
3. **Where the older conifer is** lists the open pieces, most older conifer first, each with its volume and leading species. Choose one for its volume per hectare, species, site index and nearest road, then **Draw here**. The cutblock editor opens on it with the closed ground still showing.
4. **Layers** lists what counts as closed, with its hectares in the area. Turn any row on or off and the count changes at once. Your own polygons can be added as a layer. They stay in the browser tab.

## What counts as closed

On at the start: private land, parks and protected areas, First Nations reserves, logged ground, blocks under permit or published on a Forest Operations Map, woodlots and community forests, legal and non-legal old growth areas, the old growth review’s ancient forest and remnants, retention and partial retention visual objectives, terrain stability classes 4 and 5, no-harvest winter range and habitat areas, lakes, rivers and wetlands.

Drawn but still counted as open: conditional winter range and habitat, and streams.

Off at the start: big-treed old growth and First Nations woodland licences, which count as closed once ticked, and land tenures, recreation, and power, rail and pipelines, which are only drawn. Where such a licence covers more than 5% of the area, the page says how much of the open ground is outside it, and **Take that ground out** ticks it. Ticks you change are kept in this browser.

- Archaeology is not a public layer. The page says so and does not guess.
- Terrain stability is mapped for only part of the province. None mapped does not mean stable.
- A layer that could not be read is marked, and its ground is not taken as open without saying so.

## Your office’s own layers

**Layers → Connect a server** reads layers from an office’s own server: ArcGIS Server, Portal or Online, a WFS, or a GeoJSON file on a web server. Paste the address, choose a layer, then say what it does: **Keep blocks out**, **Stay out if you can** or **Just show it**. Code: `src/lib/forestry/officeLayers/`.

- Up to eight layers are kept, as addresses, in this browser. A key is kept for the visit only and never written down.
- The browser reads the server directly. It sends a box round the area and asks for shapes only, no attributes. Nothing passes through PGMaps.
- The server has to allow reads from other sites (CORS), use https and answer without a sign-in page. A key in the address works.
- **Save this list** makes a file. Put it on the office’s web server and one address connects everyone to the same layers.
- The **Rules** tab on the Forestry page says how much of the working block each layer covers. A layer that failed or came back cut short is never shown as clear. These layers are not counted in the block’s answer or in the planning report.

## What grows there

Each cell takes the stand it is in from the forest inventory (VRI). The volume is each stand’s open hectares times its own m³ per hectare, through the shared estimate (`vriEstimate` with `VRI_AVAST_RULES`: 17.5 cm, live and reported dead, stands 60 years and older). Code: `openGround/stands.ts`.

- Volume covers every species, not only the older conifer, and is shown to two figures. It is for comparing ground and is not a cruise.
- What adds nothing is said in hectares: stands under 60 years, ground the inventory does not call treed, and ground with no volume on record, which is unknown and never zero. Where the inventory reports no dead volume, only the live is counted, and the (i) says on how much.
- Species is the leading one of each stand, by hectares. The spruce hybrids are one name.
- Site index is the inventory’s, weighted by hectares over the stands that have one.
- The nearest road is a straight line to the closest mapped road that is not grown in, looked for within 5 km when an area is chosen. A closer grown-in road is mentioned. It does not check for a river between, or who may use the road (`openGround/road.ts`).

## How it is counted

Layers are drawn on a grid of 20 m cells in BC Albers, coarser for a very large area. Each cell is open or closed, so overlapping layers are never taken off twice. Ground joined only by a strip narrower than 100 m is listed as two pieces, and pieces under 10 ha are counted but not listed. Both cut-offs, and the 80 years, are PGMaps’ own. Hectares are to the nearest cell, so measure a block in the editor.

The area’s outline goes to the BC Data Catalogue’s map services. Its name is only used to look it up in the province’s own list.

## What the list and the map leave you to check

The list starts with eight areas and says how many there are; **Show more** adds eight. The nearest mapped road to the chosen area is drawn in brown. **Layers** repeats the open total, so you can see what a tick changes. The volume counts reported dead trees in stands 60 years or older. A block’s own volume counts live trees of any age, so the two can differ.

The cutblock editor says how many hectares of the active block are not open, by the ticks you had when you pressed **Draw here**. It says nothing for a block that runs past the area you looked at.
