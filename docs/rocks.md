# Rocks

There is one way to put a rock in a scene: `rockFaces` in `src/lib/rocks/rocks.ts`. A kind, a place, a size and a turn give its triangles. The web map,
PGMaps Field and any other scene draw them their own way.

| Kind      | Looks like                                         |
| --------- | -------------------------------------------------- |
| `boulder` | rounded by ice or water, as on the campus's stairs |
| `stone`   | worn, with some flat sides                         |
| `broken`  | freshly broken, with sharp edges                   |
| `slab`    | flat and level on top                              |

There are eight shapes of each. A rock's place decides which one it has, so it is the same on every visit. A rock has 110 triangles, or 42 when it is `plain`.

## Add a rock to the campus

- **Outside a building**, in a file of `src/pages/dev-indoor-maps/outside/`. One part has any number of rocks, each `[along, across, lowest point, long, wide, high,
degrees turned to the left]` in the group's own metres:

  ```json
  {
    "what": "Boulders",
    "shape": "rocks",
    "kind": "boulder",
    "look": "stone",
    "material": "boulder",
    "ground": true,
    "source": "…",
    "sure": "high",
    "rocks": [[-4.76, -10, 0.14, 1.46, 1.02, 0.55, 41]]
  }
  ```

- **On open ground**, in `stones` of `campus-scenery.json` or `campus-gardens.json`: longitude, latitude, metres across and metres high.
- **In another scene**, call `rockFaces` and draw the triangles. Never write a rock of one's own.

The materials are `boulder` and `grey-boulder`. `fieldstone`, `pale-rock` and `grey-rock` have the joints of a wall, so they are for walls and banks only.

A place and a size are measured. The shape is a drawing.

## Measure rocks from a photograph

The boulders of the north stair were measured from one photograph that lies right on the model. The survey says how far back a boulder is. From there, the box around it in
the photograph gives its place, its width and its height. On that stair the feet came out within 0.1 to 0.3 m of the steps under them.

## Where the shapes come from

[GeoloJS](https://github.com/maxliebscher/GeoloJS) (MIT, `public/licenses/geolojs/`) made them, once. Neither the page nor the phone loads it.

```bash
GEOLO_DIR=/path/to/GeoloJS node scripts/rocks/build.mjs
```

The script names the revision it wants. For another kind of rock, add it to `KINDS` there.
