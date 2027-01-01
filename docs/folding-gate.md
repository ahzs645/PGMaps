# Folding gates

There is one way to put a folding gate in a scene, as across the front of a shop: `gateFaces` in `src/lib/foldingGate/foldingGate.ts`. Narrow panels hang
between upright posts from a track, and fold together at its end.
It gives plain faces with corners in metres, so any web map, PGMaps Field or other scene can draw them its own way. `open` is how far it is: 0 for shut, 1 for folded away.

| Setting  | What it is                                                                      | Without it |
| -------- | ------------------------------------------------------------------------------- | ---------- |
| `track`  | the line it hangs from, from the jamb it shuts against to the end of its pocket | needed     |
| `shut`   | from and to along the track, in metres, when it is shut                         | needed     |
| `folded` | the same when it is folded away                                                 | needed     |
| `foot`   | the height it stands at                                                         | needed     |
| `height` | metres from foot to top                                                         | needed     |
| `panels` | how many there are                                                              | needed     |
| `fold`   | how far its folds stand out to one side of the other when it is shut            | 0.05       |
| `bars`   | the middle of each thin bar across the panels, over its foot                    | none       |
| `rail`   | the height of the rail along the foot and along the top                         | 0.1        |
| `wide`   | posts that are wider, counted from the jamb. The first one always is            | none       |

Each face says which `part` it is of: the `frame` or a `pane`. The scene gives each its colour.

## Open and close it

The faces and their order are the same however far it is open. So a scene writes new corners over those it has, and makes nothing anew. A panel keeps its width: the closer
its posts come along the track, the further they stand to its sides.

`gateMotion` says how far it is at any time. `toward(1, now)` opens it in 3 seconds, slow to start and to stop, from wherever it is. `moving(now)` says whether to draw another picture,
and `toward(1, now, true)` has it there at once, for the first picture and for who asks for less motion.

## Add one to the campus

As a part of the shape `gate` in a hall of `indoor-halls.json` that has **nothing else**, as the map writes that hall's corners anew while it moves. `track` is along and across the hall, and `foot` is over Floor 1:

```json
{
  "what": "Folding gate across a shop",
  "shape": "gate",
  "material": "latch-steel",
  "pane": "indoor-glass",
  "clear": 0.16,
  "source": "…",
  "sure": "medium",
  "gates": [
    {
      "track": [
        [0, 0],
        [6.3, 0]
      ],
      "shut": [0, 4.65],
      "folded": [4.95, 6.3],
      "foot": 0,
      "height": 3.17,
      "panels": 26,
      "bars": [1.56]
    }
  ]
}
```

- `material` is for posts and rails, `pane` for the panels, and `clear` says how much a panel covers.
- Name its floor in `gatedFloors` (`gates.ts`). A test fails without it.
- A choice holds for every gate, and the hours are those of the Bookstore (`GATE_SHOP`). A second shop needs its own.
- Directions never go round a gate, and `route_obstacles.py` leaves it out.
