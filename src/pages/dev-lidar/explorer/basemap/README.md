# Basemap

**Basemap** in Layers drapes a picture of the surroundings over the terrain, about 600 m across for a 50 m core. It starts hidden and works for published plots only. A local file's position is never sent online, so its row has no switch.

## Imagery

The pictures come from [Esri World Imagery Wayback](https://livingatlas.arcgis.com/wayback/). PGMaps lists the releases that changed this spot and reads the date of each photo. It shows the photo taken closest to the LiDAR survey, which is not always in the release closest to it: a release can hold a photo that is years old. Without photo dates, the closest release is used and the row says so.

The row gives the photo's date, its distance in days from the survey, its source and the release. The date is read at the plot's centre. Photos further out can have another date. The middle is sharper than the rest only where Esri has the same photo at a closer zoom.

## Terrain

**Terrain** shades the bare ground from [Mapterhorn](https://mapterhorn.com/) elevations. Colours show light and shade, not height.

Both pictures lie on the same ground. Returns are drawn by height above ground, so the ground under the plot is level at 0 m. Outside the plot it blends into the real terrain over 150 m, as height above the plot's mean ground. On a slope, the ground beside the plot is therefore not the surveyed surface. Do not measure on it.

Hills between the viewer and the plot are left out. The basemap is hidden in views from the side or from below.

## Accuracy

Pictures are reprojected from Web Mercator to the plot's own coordinates. NAD83(CSRS) and WGS 84 are treated as the same, which can shift the picture by 1–2 m.
