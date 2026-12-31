# Lockers

There is one way to put a row of lockers in a scene: `lockerFaces` in `src/lib/lockers/lockers.ts`. The line it stands on, a place in front of it and its foot are enough.
It gives plain faces with corners in metres, so any web map, PGMaps Field or other scene can draw them its own way.

| Setting   | What it is                                                          | Without it                              |
| --------- | ------------------------------------------------------------------- | --------------------------------------- |
| `line`    | where the row starts and ends on the plan                           | needed                                  |
| `toward`  | any place in front of the doors                                     | needed                                  |
| `foot`    | the height it stands at                                             | needed                                  |
| `on`      | whether the line is the row's `back` or its `middle`                | `back`                                  |
| `across`  | doors along it                                                      | as many of 0.305 m as fit the line best |
| `tiers`   | doors over each other                                               | 2                                       |
| `depth`   | metres from back to front                                           | 0.305                                   |
| `height`  | metres from foot to top                                             | 1.83                                    |
| `upright` | metres between two doors beside each other                          | 0.045                                   |
| `latch`   | the side of a door that opens: to the line's `start`, `end`, `none` | `start`                                 |

Each face says which `part` it is of: the `case`, a `door` or a `latch`. The scene gives each its colour. With `plain`, a door has 4 triangles in place of 20,
for many rows at once.

The usual size is twelve inches wide, twelve deep and 72 high, as steel lockers are sold ([Lyon](https://www.globalindustrial.com/p/standard-2-tier-locker-36w-x-12d-x-66h-3-wide-steel-gray-assembled),
[Tennsco](https://www.officedepot.com/a/products/809401/Tennsco-Double-Tier-Locker-1-Wide/)). The campus agrees: on the 2020 locker map, 24 of the 27 banks have doors of
0.304 to 0.306 m when there are two over each other. No ready-made generator with a licence that PGMaps can use was found (December 2026), so this one is our own.

## Add a row to the campus

In a hall of `indoor-halls.json`, as a part of the shape `lockers`. `line` and `toward` are along and across the hall, and `foot` is over Floor 1. One part has any number of `banks`:

```json
{
  "what": "Teal lockers along the theatre wall",
  "shape": "lockers",
  "material": "teal-locker",
  "case": "black-steel",
  "latch": "latch-steel",
  "floors": ["3"],
  "source": "…",
  "sure": "medium",
  "banks": [
    {
      "line": [
        [-5.455, -5.452],
        [-6.17, -11.511]
      ],
      "toward": [-7.67, -8.224],
      "foot": 9.16,
      "across": 20,
      "latch": "end"
    }
  ]
}
```

A hall whose floor is higher than the rest of its storey needs its own height in `foot`, or the map takes what stands on it for a ceiling and leaves it out.

`material` is for the doors. The three are materials of `indoor-materials.json`. Then run `python3 scripts/indoor-maps/route_obstacles.py`, so that directions go round it.

The numbered banks of Floor 1 stay in `locker-banks.json`, which search and both maps use. The first-person view draws those with the same piece (`walk/lockerBanks.ts`).
