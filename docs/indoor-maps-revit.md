# Carry the indoor map's corrections back to Revit

The map's drawings are compiled from the Revit model, then corrected by scripts.
Those corrections are not in the model. This page says which ones belong there,
and which only change how the map draws the building. It covers the December 2026
corrections. The model is the June 30 Fixed Library RVT, whose digest starts
`8c294549` and is pinned in `revit-reference.mjs`.

None of this has been tried in Revit. The model was not available when the
corrections were made.

## Make the files

```sh
python3 scripts/indoor-maps/export_revit_changes.py /path/outside/the/repository
```

| File                     | What it holds                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `indoor-map-changes.dxf` | The two panes, a roof outline to check the placement, and the piers the map leaves out |
| `indoor-map-rooms.csv`   | Offices, groups and people by room number, from `campus-directory.json`                |

The positions come from `scripts/indoor-maps/revit-changes.json`. Add to that file when a
later correction belongs in the model.

## Link the DXF

1. Work in a copy of the model.
2. Link the DXF with import units of **feet** and positioning **Origin to Internal Origin**.
3. Check that `PG-CHECK-ROOF-1848155` lies on the edges of roof 1848155, the long
   sloping roof beside 04. If it does not, stop. The model has another origin
   than the one the map was made from.

The coordinates are feet from the model's internal origin, with heights from its
zero elevation. To convert by hand, take page millimetres (x east, z south,
height), divide by 304.8 and use

```text
X =  x cos(t) - z sin(t) - 1.5131448815317867
Y = -x sin(t) - z cos(t) + 287.29482336869        t = 0.2832500807584849 rad
Z =  height
```

## Belongs in the model

### Two missing panes in the walk beside 04

The curtain walls under roof 1848155 have a frame but no glass at the low corner of
each end. Their panels and mullions have IDs from 1846155 to 1850466. Feet:

| Corner of the pane           | South end, X, Y, Z     | North end, X, Y, Z     |
| ---------------------------- | ---------------------- | ---------------------- |
| Low, at the edge of the walk | 1.432, 173.389, 14.600 | 1.433, 305.692, 14.600 |
| Low, at the first mullion    | 4.972, 173.388, 14.600 | 5.134, 305.695, 14.600 |
| High, at the first mullion   | 4.972, 173.388, 20.541 | 5.134, 305.695, 20.541 |
| High, under the roof         | 3.425, 173.390, 20.072 | 3.405, 305.692, 20.020 |

The panes are 1.33 and 1.41 m². Select the panel there first. It may exist as an empty
panel, or be glazed already and only missing from the export. If it is empty, change its type
to the glass of the panel beside it. Trace `PG-ADD-GLASS` only if there is no panel.

When the model has them, `walk_panes.py` finds no opening and adds nothing.

### Offices by room

`indoor-map-rooms.csv` can fill room parameters such as Department and Occupant,
matched on room number. It comes from UNBC's public pages on the date in
`campus-directory.json`. Leave out the **People** column if the model is shared more
widely than it should be. People move, so run the refresh first.

UNBC's pages also name 07-122, 08-172 and 10-1553, which the map does not have. Look for them
in the model: each is a missing room, an old number or a mistake on the page.

## Only how the map draws it

Do not change the model for these.

| On the map                                                                                             | Why the model stays as it is                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fifteen small piers left out on Floors 2, 3 and 4 (`PG-MAP-ONLY-PIERS`), three of them beside 03-3046C | They come from the building drawing, and those on Floor 3 are only slivers. They looked loose because the map cuts the walls 0.61 m above the floor and draws no glass between them |
| The colour of 03-3066 and of the 05 offices ends at the outer wall                                     | The map filled the wall and a corner column with the room's colour                                                                                                                  |
| Halls and stairwells show the floor below                                                              | The openings are real. The map showed scraps of slab edge through them                                                                                                              |
| Walls drawn straight past columns (`wall-posts.json`)                                                  | A simpler drawing. The columns are real                                                                                                                                             |
| Path colours and outdoor paths under **Developer**                                                     | Page settings, with no geometry                                                                                                                                                     |

The pier outlines come from the floor drawings, which pass through geographic
coordinates. They can sit up to about 0.2 m from the model. Use them to find a pier, not to
place one.

## After changing the model

A saved model has a new digest, and the build stops until the pin is reviewed. Follow
[Rebuild the main campus from Revit](indoor-maps.md#rebuild-the-main-campus-from-revit),
then update `model` in `revit-changes.json`. A full rebuild runs `walk_panes.py`,
`open_halls.py` and `wall_posts.py` itself, so the display corrections come back
without the patches.
