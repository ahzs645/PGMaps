# Geophysics rasters

Magnetic and gravity maps drawn as one picture under a page's own data. The
[drillhole explorer](drillhole-explorer.md) offers them from the magnet button in
its map's title bar. They are ordinary sources of
[Raster data sources](raster-sources.md) with the theme `geophysics`, so the same
picker lists them and **Add your own** opens a person's GeoTIFF, which stays in
their browser.

## The two grids

| Source        | Reading                       | Cell on the ground | File                                             |
| ------------- | ----------------------------- | ------------------ | ------------------------------------------------ |
| `bc-magnetic` | Magnetic anomaly, nT          | about 900 m        | `public/data/geophysics/bc-magnetic.tif`, 1.7 MB |
| `bc-gravity`  | Bouguer gravity anomaly, mGal | about 2.4 km       | `public/data/geophysics/bc-gravity.tif`, 0.4 MB  |

Both are cut from the grids of McCafferty and others (2023), _National-scale
geophysical, geologic, and mineral resource data and grids for the United States,
Canada, and Australia_, U.S. Geological Survey data release,
<https://doi.org/10.5066/P970GDD5>. Its record states no access constraints and asks
that the U.S. Geological Survey, the Geological Survey of Canada, Geoscience
Australia and the original authors be acknowledged. The Canadian readings come from
Geological Survey of Canada compilations (Miles and Oneschuk 2016, Open File 7799).

- **Blank blocks are in the source.** The magnetic grid has no readings over some
  square blocks and much of the coast. They are left clear, never filled.
- They are regional maps. A 900 m cell says nothing about one hole.
- The files are Web Mercator, so a picture of the whole province is true at every
  point and not only at its corners. Values are whole numbers with `scale` and
  `offset` in the source file.

Rebuild them from the release's GeoTIFFs:

```sh
python scripts/geophysics/build_bc_grids.py GeophysicsMag_USCanada.tif GeophysicsGravity_USCanada.tif public/data/geophysics
```

Checked on 24 December 2026 at 4,000 random points: correlation with the original
0.994 (magnetic) and 0.9997 (gravity). Moving the magnetic grid by half a cell in any
direction fits about five times worse, so it is not shifted.

Not included: the release's radiometric grids cover about a tenth of the province.
Natural Resources Canada's 200 m grids are finer; a person can download one and open
it with **Add your own**.

## How it is drawn

`src/lib/rasterSources/stretch.ts` (free of DOM access, tested beside it) holds the
rules; `FieldLayer`, `FieldControls` and `useField` in `src/components/raster-data/`
draw them.

- **One read.** The whole grid is read once, up to 6,000,000 cells. Moving the map
  loads nothing and never removes the picture. A new source replaces the last one
  when it is ready.
- **Any projection the app knows** is put on a Web Mercator grid by nearest cell.
- **Spread colours over** the whole grid, or what is on screen. The second gives the
  colours again when the map stops, so the same colour can then mean another value;
  the legend always gives the values in force.
- **Equalise** gives each colour the same area. Off, colours are even by value, and
  the lowest and highest 0.5% take the end colours. An equalised legend also shows its
  middle value, because that is not halfway between the ends.
- **Hillshade** lights the readings as if they were hills. It shows slopes in the
  readings, not the land.

## Use it on another page

Read the source with `useField`, give the result to `FieldLayer` with a
`layerOrder` below the page's own layers, and draw the legend from the scale it hands
back. `Geophysics.tsx` in `src/pages/dev-drillholes/` is the example.
