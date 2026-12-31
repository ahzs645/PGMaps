# Storage racks

There is one way to put a steel storage rack in a scene: `rackFaces` in `src/lib/shelving/shelving.ts`. The line it stands on, a place in front of it and its foot are enough.
It gives plain faces with corners in metres, as the lockers do ([lockers.md](lockers.md)). Both stand on `standOn` (`src/lib/standing.ts`): use that for the next thing that has its back to a wall.

| Setting           | What it is                                                   | Without it                             |
| ----------------- | ------------------------------------------------------------ | -------------------------------------- |
| `line`            | where it starts and ends on the plan                         | needed                                 |
| `toward`          | any place in front of it                                     | needed                                 |
| `foot`            | the height it stands at                                      | needed                                 |
| `on`              | whether the line is its `back` or its `middle`               | `back`                                 |
| `bays`            | frames beside each other, which share the posts between them | as many of 1.83 m as fit the line best |
| `tiers`           | shelves over each other                                      | 5                                      |
| `levels`          | how high the top of each shelf is, from the lowest           | evenly apart, the lowest at 0.13 m     |
| `depth`, `height` | metres                                                       | 0.61 and 2.134                         |
| `deck`            | `wire`, which one sees through, or `board`                   | `wire`                                 |
| `braces`          | a slanting bar at both ends                                  | yes                                    |

Each face says which `part` it is of: the `frame` or the `deck`. With `plain` a rack has fewer wires and no braces, for many racks at once.

The usual size is the Gorilla Rack with five wire shelves, 72 inches wide, 24 deep and 84 high, as Costco sells it in
[Canada](https://www.costcobusinesscentre.ca/p/-/gorilla-rack-5-tier-industrial-rack/100378320) and
[the United States](https://www.costco.com/p/-/gorilla-rack-5-tier-industrial-rack-72-x-24-x-84/4000355839). It also comes 48 inches wide and 72 high.

## Add a rack to the campus

In a hall of `indoor-halls.json`, as a part of the shape `racks`. `material` is for posts and beams, and `deck` for the shelves if they are of something else:

```json
{
  "what": "Black storage rack between the lockers and the stair",
  "shape": "racks",
  "material": "black-steel",
  "floors": ["3"],
  "source": "…",
  "sure": "medium",
  "racks": [
    {
      "line": [
        [-6.176, -11.561],
        [-6.39, -13.377]
      ],
      "toward": [-7.67, -8.224],
      "foot": 9.16,
      "levels": [0.13, 0.7, 1.17, 1.65, 2.12]
    }
  ]
}
```

As with lockers, a hall whose floor is higher than the rest of its storey needs `foot`, and `python3 scripts/indoor-maps/route_obstacles.py` has to run afterwards, so that directions go round it.
