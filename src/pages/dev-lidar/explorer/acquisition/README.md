# Scanner positions and occlusion products

Open **Scanner & occlusion** in the LiDAR explorer, download **Example JSON**, then use **Import JSON** to open a registered dataset. Files stay in the current view and are never uploaded. Switching out of this view discards the import. A rejected import leaves the previous scene intact.

The default scene is an invented teaching example. Its positions, times, quality labels and pulse counts are synthetic. The explorer plots have no supplied scanner or occlusion product. This view reads supplied coordinates and pulse summaries independently of the plotted returns.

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

The fields `format`, `source`, `title` and `frame` are required. Use `survey` for survey products and `synthetic` for simulations. All nonempty text fields are limited to 180 characters. Describe the shared coordinate system, axes and vertical reference in `frame`. Supply east, north, up positions in metres. PGMaps draws the coordinates as registered and performs no coordinate transformation or alignment check.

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

## Inspection

Use **Occlusion** to pick a cube and see its voxel index, centre, pulse counts and reported fraction. Switch to **Scanners** to select a station or time sample. The tip of a gold tripod marks the station, and the legs and reference grid are visual aids. **Inspect first**, the previous and next buttons and the numbered item field provide keyboard access to every visible record.

The first path opens by default. In a file with multiple trajectories, expand **Visible paths** and enable individual paths or choose **All paths**. The synthetic example has a mobile pass and a return pass. Choose **Active only** to focus on one. These choices also control the lines over the occlusion grid.

The time scale spans the earliest and latest sample across the displayed paths. Equal timestamps receive equal colours. PGMaps uses the supplied seconds without aligning clock origins, so confirm a common time reference before comparing passes. Fixed stations do not set this range. With stations alone there is no trajectory scale.

Pick a sample to locate its time on the colour scale and see the position within its own path. The playback buttons, duration and 3D length follow the active path. Playback advances one sample at a fixed rate and stops at the end of that path. The interval between samples in the file can vary.
