# Linked LiDAR cross-sections

In the 3D explorer, choose **Tools → Cross-section** or press T. On the built-in inventory, [core 1-19](/dev/lidar/explorer/#plot=1-19&panel=section&axis=y&center=25&width=10) opens a 10 m east–west band. The section opens beside the 3D scene, so the scene, its layers and the plot details stay in view and follow the band. Each view uses the same survey coordinates and source IDs.

- Drag the band to move it, drag either white grip to resize it, or tap the plan outside the band to reposition it. The sliders provide the same adjustments. On the focused plan, arrow keys move the band by 0.5 m and Shift + arrows resize it.
- On a projected grid, north is up. East–west profiles run from west to east at the chosen northing. North–south profiles run from south to north at the chosen easting. For a local grid with unknown orientation, Y is up and profiles run along X or Y. Changing direction keeps a visible pick in the band.
- Normalized profiles report height above ground, including negative residuals. For local data with absolute Z, the vertical axis reports metres above the lowest non-withheld Z in the file or loaded Potree levels. A finer Potree crop keeps the overview's Z reference. This elevation difference can include terrain slope. Both axes use metres. **Equal scales** makes one metre the same length on both axes.
- Click a coloured return in either view. In the focused profile, arrow keys step through matching rows. Home and End select the first and last matching rows. Escape clears the pick. **Highest return** inspects the maximum matching height, which can include outliers. Closing the section keeps the band as a filter until you clear it. A matching pick keeps a place within the existing 3D draw limit.
- The plan keeps muted context for orientation. **Dim** includes muted returns on the profile too. Only coloured matches can be picked. If a filter moves a pick outside the section, its location remains marked on the plan.

## Interpretation and checks

The shared scene selection applies point filters, an optional local boundary and the inclusive band limits before the 3D draw limit. The displayed interval is clipped to the loaded footprint. On a separate 20 m tile, the axes keep offsets from the survey origin. Nazko views use the loaded sample. Counts and extrema describe those rows only.

Each occupied display pixel stores a source row for picking. The plan favours the uppermost overlapping return. The profile can superimpose returns at the same location. Rasterization affects screen visibility only. The count, extrema and filtered CSV use the full matching row list. No surface interpolation or gap filling is performed.

Run the focused checks from the PGMaps root.

```sh
node_modules/.bin/vitest run src/pages/dev-lidar/explorer/section
node_modules/.bin/eslint src/pages/dev-lidar/explorer/section
node_modules/.bin/prettier --check src/pages/dev-lidar/explorer/section
```

For a browser check, select the highest return in core 1-19, change direction, then verify that the same return ID appears in the 3D scene. Repeat after changing the 3D draw limit and enabling dimmed context.
