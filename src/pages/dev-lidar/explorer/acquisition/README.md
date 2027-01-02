# Scanner path and occlusion voxels layers

Open **Layers → Scanner path** or **Layers → Occlusion voxels** in the LiDAR explorer, or use a link with `with=scanner,occlusion`. One collection file feeds both. Each has its own row and eye, and either row can open, replace or close the file. `useAcquisition.tsx` holds the file and the state of both. The parser, geometry and settings are a separate chunk that loads with the first file.

No plot here ships a scanner path or a visibility grid, so the layers start empty and offer **Open file…** and **Show synthetic example**. A link or a row's eye opens those two choices and never draws the example by itself. A local file stays in the tab. It is not uploaded or stored in a link, and choosing another plot closes it. A rejected file leaves the open one in place.

The example's positions, times, quality labels and pulse counts are invented. Both rows, the scene legend and the inspection card label it. **File options → Download example** saves it.

## Position on the plot

`frame` is free text, so the layers compare the file's numbers with the plot's. This is never a check of the alignment, and the row says so.

- Coordinates that fall on the plot, or within 1 km of it when the plot has a coordinate system, are read in that system. On a plot without a coordinate system the file must overlap it.
- Any other file is drawn in the middle of the plot. The row and the scene legend say that this is not its real position.
- **Change position** offers the other readings that leave the file near the plot, such as metres from the plot's corner.
- Heights are read as given or as elevations, whichever lands nearer to the plot's heights. On plots with heights above ground, elevations are lowered by one ground height, the one nearest the middle of the file. Slope is not removed. The lowest point can also be set on the ground.
- The synthetic example always stands on the ground in the middle of the plot.
- **Zoom to it** frames the whole file. **Hide points** uncovers what stands under the crowns.

## File format

Use a UTF-8 JSON object of up to 32 MiB. This small mixed example can be imported directly.

```json
{
  "format": "pgmaps-acquisition-v1",
  "source": "synthetic",
  "title": "Walk past a fixed scan",
  "frame": "Local XYZ in metres, east north up",
  "timeBase": "Seconds from first scan",
  "stations": [{ "id": "A", "quality": "measured", "xyz": [1, 0, 1.8], "time": 0 }],
  "paths": [
    {
      "id": "Pass 1",
      "quality": "estimated",
      "note": "Illustrative trajectory",
      "samples": [
        [0, -1, 1.5, 0],
        [1, -1, 1.7, 2],
        [2, -1, 1.5, 4]
      ]
    }
  ],
  "occlusion": {
    "origin": [0, 0, 0],
    "size": 0.5,
    "cells": [
      { "index": [1, 1, 2], "state": "hit", "hits": 6, "misses": 2, "blocked": 2, "fraction": 0.2 },
      { "index": [1, 0, 2], "state": "empty", "hits": 0, "misses": 3, "blocked": 0, "fraction": 0 },
      { "index": [1, 2, 2], "state": "occluded", "hits": 0, "misses": 0, "blocked": 3, "fraction": 1 },
      { "index": [1, 3, 2], "state": "unobserved", "hits": 0, "misses": 0, "blocked": 0, "fraction": null }
    ]
  }
}
```

The fields `format`, `source`, `title` and `frame` are required. Use `survey` for survey products and `synthetic` for simulations. All nonempty text fields are limited to 180 characters. Describe the shared coordinate system, axes and vertical reference in `frame`. Supply east, north, up positions in metres. PGMaps shifts the coordinates onto the plot as described above. It does no reprojection or alignment check.

Include at least one of the three products. Omit unavailable products. Use finite JSON numbers throughout. Absolute coordinates, cell centres and indices must be at most 100,000,000. Absolute times in seconds must be within JavaScript’s safe integer range. Fractional seconds are allowed.

- `stations` accepts up to 1,000 fixed positions. Each has an `xyz` triple and optionally `time` in seconds.
- `paths` accepts up to 100 trajectories and 100,000 samples in total. Each path needs at least two ordered `[east, north, up, seconds]` samples with strictly increasing times. Split discontinuous tracks into separate paths. PGMaps keeps those lines separate, including when the times overlap.
- Each station and path needs a unique `id` and a `quality` of `measured` or `estimated`. Both support an optional `note`. Supply the optional file-level `timeBase` to describe the time reference, which defaults to elapsed seconds.
- `occlusion` needs a three-coordinate `origin`, cube edge `size` from 0.001 to 10,000 metres, and 1 to 200,000 distinct `cells`. Each signed integer index locates a cube centred at `origin + (index + 0.5) × size` on each axis. Only explicit records appear. Missing indices stay absent.

### Pulse summaries

Each cell requires `hits`, `misses` and `blocked` as unsigned 32-bit integers. The declared `state` must agree with these rules in order.

| State        | Count rule                     | Interpretation                   |
| ------------ | ------------------------------ | -------------------------------- |
| `hit`        | hits > 0                       | At least one pulse returned here |
| `empty`      | hits = 0, misses > 0           | Pulses passed through            |
| `occluded`   | hits = misses = 0, blocked > 0 | Only seen behind another return  |
| `unobserved` | all three counts = 0           | No pulse information             |

The optional `fraction` is the product's reported blocked fraction in [0, 1]. Leave it absent or `null` when unavailable, including all unobserved cells. PGMaps preserves supplied values and never computes a missing fraction. Narrowing the inclusive range hides unknown values. Class totals describe the full imported grid. The scene footer counts visible records.

## Scanner path

The first path opens by default. In a file with several trajectories, expand **Visible paths** and enable individual paths or choose **All paths**. The example has a mobile pass and a return pass. **Active only** keeps one.

The time scale spans the earliest and latest sample across the displayed paths. Equal timestamps receive equal colours. PGMaps uses the supplied seconds without aligning clock origins, so confirm a common time reference before comparing passes. Fixed stations do not set this range. With stations alone there is no time scale.

The top of a gold tripod marks a station. Its size and legs are symbolic. Pick a sample to locate its time on the colour scale and see the position within its own path. The playback buttons, duration and 3D length follow the active path. Playback advances one sample at a fixed rate and stops at the end of that path. Folding the row stops it.

## Occlusion voxels

Hit and empty voxels cover the returns, so a file that also has occluded or unobserved voxels opens with just those two. Colour by class or by the reported blocked fraction. Narrowing the fraction range hides unknown values. Class totals describe the whole file.

Voxels are drawn as cubes without the faces between neighbours. Up to 300,000 open faces, or 600,000 triangles, are drawn this way. Beyond that each voxel becomes a dot at its centre, and the row says so. For the largest file, 200,000 voxels:

| Arrangement                                | Triangles as cubes | Drawn as |
| ------------------------------------------ | ------------------ | -------- |
| Solid block                                | 41,172             | Cubes    |
| Random half of the cells in a block        | 1,231,180 (60 MB)  | Dots     |
| No two voxels side by side, the worst case | 2,400,000 (118 MB) | Dots     |

Indices too far apart to number, such as both ends of the coordinate range, are also drawn as dots.

**Inspect first**, the previous and next buttons and the numbered field in the inspection card give keyboard access to every visible record of either layer. Picking a return or another layer closes the card.
