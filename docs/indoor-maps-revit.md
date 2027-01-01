# The indoor map's corrections and the Revit model

The map's drawings are compiled from the Revit model, then corrected by scripts.
This page compares the corrections of December 2026 with the model. **None of them needs a
change to its geometry.** They repair what the export or the map's drawing left out.

They were checked on 23 December 2026 against the June 30 Fixed Library RVT, whose digest starts
`8c294549` and is pinned in `revit-reference.mjs`. Reviter `41a1adab` read the file. It
was not opened in Revit, and the DXF has not been linked there.

## Each correction in the model

| On the map                                                                    | In the model                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Glass added at the low corner of each end of the walk beside 04               | It is there: curtain panels 1849136 (south) and 1850389 (north), type **With Glazing**, with the same material as the panels beside them. Do not add another |
| Eight small piers left out on Floor 2                                         | Curtain wall mullions 2320999, 2321000, 2322287, 2322288, 2322936, 2322937, 2323154 and 2323155                                                              |
| Three piers left out beside 03-3046C on Floor 4                               | Short walls 488521, 488522 and 488523                                                                                                                        |
| Four more scraps left out on Floors 2 and 3                                   | None is an element of its own. They come from the floor drawings                                                                                             |
| The colour of 03-3066 ends at its outer wall                                  | Wall 710747 stands there                                                                                                                                     |
| The colour of the 05 offices ends at their outer wall                         | Curtain walls 1084427 and 1084519 stand there, glazed. The map draws them as plain walls                                                                     |
| Halls in 03, 09 and 10, and the one beside the Archives, show the floor below | The slabs are open there, and the floors below are at the heights the map draws                                                                              |
| Walls drawn straight past columns (`wall-posts.json`)                         | A simpler drawing. Leave the columns                                                                                                                         |
| Path colours and outdoor paths under **Developer**                            | Page settings, with no geometry                                                                                                                              |

The map is simpler than the model in one of those halls. Beside 03-3046C a stair, run
1430260, drops from Floor 2 to a landing at 3.0 m. Seen from Floor 4, the map
draws flat floor over it.

The glass is missing from the export because Reviter only infers the shape of those two panels,
and `revit-reference.mjs` reads native surfaces alone.

## Offices by room

The model has no Room elements, so there is nothing to attach an office to yet. The room
numbers on the map come from the survey drawings. Place and number the rooms first. Then
`indoor-map-rooms.csv` can fill parameters such as Department and Occupant by room number.

The list comes from UNBC's public pages on the date in `campus-directory.json`. Leave out the
**People** column if the model is shared widely. People move, so run the refresh first. UNBC
also names 07-122, 08-172 and 10-1553, which the map does not have.

## Find the places in Revit

**Manage → Select by ID** finds each element above. To see them all at once, make the overlay:

```sh
python3 scripts/indoor-maps/export_revit_changes.py /path/outside/the/repository
```

| File                     | What it holds                                                             |
| ------------------------ | ------------------------------------------------------------------------- |
| `indoor-map-changes.dxf` | Outlines of the two panes, the piers the map leaves out, and roof 1848155 |
| `indoor-map-rooms.csv`   | Offices, groups and people by room number                                 |

Link the DXF into a copy of the model, with import units of **feet** and positioning **Origin
to Internal Origin**. `PG-CHECK-ROOF-1848155` should lie on the edges of that roof. Its
corners are within 1 mm of the model's, and the panes within 2 mm of their panels. The pier
outlines come from the floor drawings and can sit up to 0.2 m away.

The positions come from `scripts/indoor-maps/revit-changes.json`. To convert others by hand,
take page millimetres (x east, z south, height), divide by 304.8 and use

```text
X =  x cos(t) - z sin(t) - 1.5131448815317867
Y = -x sin(t) - z cos(t) + 287.29482336869        t = 0.2832500807584849 rad
Z =  height
```

## After changing the model

A saved model has a new digest, and the build stops until the pin is reviewed. Follow
[Rebuild the main campus from Revit](indoor-maps.md#rebuild-the-main-campus-from-revit),
then update `model` in `revit-changes.json`. A full rebuild runs `walk_panes.py`,
`open_halls.py` and `wall_posts.py` itself, so the display corrections come back
without the patches.
