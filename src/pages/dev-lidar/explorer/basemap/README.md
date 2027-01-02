# Basemap

**Basemap** in Layers puts the 3D scene on a live map, with real terrain around the plot. It starts hidden and works for published plots only. A local file's position is never sent online, so its row has no switch.

## How it is drawn

The scene has one renderer and two places to draw. With the basemap off it is `PointScene` on its own canvas, and nothing is requested. With it on it is the toolkit's `MapPointScene`, which draws the same points, voxels, surfaces, rasters and models as a layer of the map, in the map's own 3D space. Hills hide the scene and the scene hides what is behind it.

`SceneMap.tsx` is the map and is loaded only when the basemap is switched on. `place.ts` gives the plot its position. `publicPlot` in `overview/location/site.ts` is the only thing that allows a position to go online: keep every request behind it.

The camera is shared. Switching the basemap keeps the view, and a view link opens the same one. A map is never seen from below, so **Bottom** is missing and the lowest view is 10 degrees above level. Perspective is the map's own.

If the map cannot be drawn, the scene returns to its own canvas and the Basemap row says why.

## Imagery

The pictures come from [Esri World Imagery Wayback](https://livingatlas.arcgis.com/wayback/). PGMaps lists the releases that changed this spot and reads the date of each photo. It shows the photo taken closest to the LiDAR survey, which is not always in the release closest to it: a release can hold a photo that is years old. Without photo dates, the closest release is used and the row says so.

The row gives the photo's date, its distance in days from the survey, its source and the release. The date is read at the plot's centre. Photos further out can have another date. The middle is sharper than the rest only where Esri has the same photo at a closer zoom.

## Map

**Map** shows the map of the other PGMaps pages over shaded relief.

## Terrain

Terrain comes from [Mapterhorn](https://mapterhorn.com/). Returns are drawn by height above ground, so each one stands that far above the map's terrain at its own place. The map's terrain is not the survey's own ground: read heights from the returns, never from the map.

The terrain is a coarser mesh than the ground the returns came from. The scene is therefore drawn as if it were 3 m nearer, so that the mesh does not cut through the ground returns. Returns just behind a rise can show through it.

## Accuracy

Plot coordinates are changed to longitude and latitude. NAD83(CSRS) and WGS 84 are treated as the same, which can shift the plot by 1–2 m against the imagery.
