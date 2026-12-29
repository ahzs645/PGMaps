# Design Lab

Open `/dev/design` and choose Files → Blank map, or edit the example in place.

To compare the same example, open `/dev/design?layout=classic`, `/dev/design?layout=story` or `/dev/design?layout=cards`. The shortcut only sets the starting layout. Saving keeps whichever layout you chose last.

## Telling a story

- **Classic** opens an individual note when someone chooses a marker, path or area. Select the feature to edit its label and Markdown note.
- **Story** combines sections into one scrolling article. Link each section to one or more elements. Scrolling, selecting an element and using the arrow buttons synchronize the article and map.
- **Cards** uses the same sections in a horizontal strip. Swipe or use the arrow keys. The section controls add, delete and reorder cards.

Switching layouts preserves notes and articles. Under Story → Convert content, preview sections built from the notes. Replacing linked notes with articles overwrites the notes for those elements and can be undone. Preview hides drawing controls. The Share panel offers phone, tablet and custom sizes.

## Drawing and colors

1. Choose Marker and a family. Choose Place on map, then click the map, or use At center. A photo can be uploaded or linked by URL.
2. Choose Path and a style, then Add path. Click at least two waypoints and choose Finish path. Use Snap to roads on a finished path to request a driving or walking route.
3. Choose Area and a shape. Circles and ellipses take a center and an edge. Rectangles and squares take opposite corners. For a polygon with a hole, draw the outside first and choose Start hole.
4. Drag a marker or vertex to move it. Shift-click items of one kind to edit their appearance together. Find lists all elements, including hidden ones. Use Reusable styles to save an appearance and apply it again.
5. Colors offers 41 current themes and 24 original ones. Remix adjusts the active theme. Element palettes recolor the overlays. Style controls individual basemap classes. Available basemap features depend on the tiles and zoom.

## Keeping a design

Auto-save writes the complete map to IndexedDB in this browser and updates the address. Open Files → Recent designs to find local copies. Download map JSON or press Ctrl/Command + S for a portable copy. A drawing becomes part of the document when it is finished. Esc cancels unfinished drawings. Use Undo to restore deleted elements and their article links.

With auto-save off, use **Save in browser** to update your local copy. If the toolbar says **Save failed**, keep the tab open and choose Files → Download map JSON. You can retry saving after freeing browser storage. Opening an older design creates a new copy, and Undo returns to the previous design.

Share creates a snapshot link. Anyone with the link can read all included notes, images and settings. Later changes require a new link. A shared link can hold 7,500 characters and up to 64,000 uncompressed bytes. Larger maps transfer as a `.pgmaps.json` file, or a native JSON backup above 8 MiB. Open either under Files → Open design or data file. QR codes have a smaller capacity. Keep a downloaded copy before clearing browser data.

Only the Share link is intended for distribution. The editor address can contain a compressed copy of the design or a reference to a draft available in this browser alone.

## Scope and services

- Version 2 JSON and the older PGMaps downloads are accepted. A legacy theme URL can only recover data it originally contained.
- Import supports GeoJSON, KML, KMZ, GPX, CSV, TSV, XLSX, Markdown, TXT and extracted PDF text. Use coordinates for bulk spreadsheet imports. Address lookup is limited to 25 rows. No OCR is performed.
- Search and address lookup send queries to Photon. Routing sends the selected waypoints to the public Valhalla service. The editor loads CARTO tiles, optional Mapzen elevation, Google Fonts and Iconify results on demand. The OpenStreetMap preference shows a link for editing on OpenStreetMap. It never submits edits automatically.
- AI Design and AI Auto use the browser's on-device Prompt API when a model is installed. Sampling image colors and converting notes also work without a model.
- Current theme colors are converted from the supplied capture. Materials, patterns, brushes and coordinated palettes are local implementations. The layer mapping supports CARTO's Protomaps and older OpenMapTiles naming. Rendering depends on available tile classes.
- Classic map exports use the current viewport. The export limits output to 48 million pixels. External images need to permit cross-origin access. Shared title, description and icon apply in the map reader. A URL fragment cannot set server-side social cards.

## Regression checks

Run `npx vitest run src/components/map-editor/design.test.ts` for the schema, palettes, geometry and history. Run `npx playwright test tests/e2e/design-lab.spec.ts` for browser checks with a deterministic tile-free map. The tests exercise the editor through its public controls and compare the downloaded data before and after reload.
