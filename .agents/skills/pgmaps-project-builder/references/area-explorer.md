# `area-explorer-v1`

Use this mode for a map of areas (polygons) to look through: figures per area, search, filters, a
colouring choice with a legend that hides classes, a list, the shared table with CSV and Excel, and
click to focus. Levels are tabs (for example operating areas and the business areas they sit in),
and a level can drill into another.

The complete contract is `docs/project-area-explorer.md`; the working example is
`public/data/projects/bcts-operating-areas-lidar.json`.

- Keep the figures in a `/data/` JSON built by a scraper (in `vendor/bcdatamapper`) and join them to
  the polygons with `attributes`. Draw licensed polygons live; never store them.
- Give a percentage of a total as a `ratio` summary of two sums, never a mean of percentages.
- When `data` is simplified for drawing, give `focus.outline` the full outline's URL.
- A level with a `drill` and no `focus` shows the drilled areas inside a focused one; give both levels'
  matching colourings the same `id`.
- Every `href` must fill to a site path or HTTPS URL; `{key}` comes from the item, then the row.

Check in the browser: the polygons draw with the colouring, legend clicks hide classes everywhere,
search and filters move the figures, a click focuses (card, flights, tiles and red gap), each tab and
its drill and Back, the table's search and both downloads, and a phone size.
