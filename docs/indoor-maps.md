# UNBC campus map in PGMaps

Open **Dev Library → [UNBC indoor map](https://pgmaps.ahmadjalil.com/dev/indoor-maps/)**.
The card also links to [Directions](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?view=directions)
and an [indoor walk](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?from=06-350&to=07-148&instruction=1).
The page is one map. It opens on the campus over the street map; zooming in shows
the rooms. Direct links can also open `?view=3d`, `?view=plan` (Floor 1) or a saved
instruction. Outdoor connections are walking previews.

See [Check an indoor journey](indoor-journeys.md) for visitor scenarios, shared web and Field behavior,
reference checks and the separate fictional clinic rehearsal.

## Sport Centre and Forestry Lab visitor floors

Open [Northern Sport Centre](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?view=nsc)
or [Enhanced Forestry Laboratory](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?view=efl).
Both open in place on the campus map. Choose a level from the floor menu, then a
room, then **Directions** or **Start here**. The main Directions search also
accepts those room numbers. **Follow steps** moves the same map from floor to
floor.

- [Bookstore to the training track](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?from=07-240&to=14-304&lift=1)
  uses L02, entrance 14-200 and reception. Check in before continuing.
  Some areas require a fob. **Use Sport Centre elevator** selects the lobby
  elevator instead of stairs, including on mixed trips.
- [Lab lobby to Level 2](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?from=11-121&to=11-201&instruction=1)
  uses the estimated stair. Arrange access with the lab first. Office trips
  stop on the corridor side. The entrance is on the east edge
  of City outline 187629, about 5.7 m from L16. No elevator is confirmed.

The 32 destinations, entrance walks and ten floor connections come from
drawings and still need field verification. Do not use them as evidence of step-free access. The strict profile rejects
these routes. Avoiding stairs across floors works only inside the Sport Centre.
LiDAR slopes outdoors are estimates (**Ground and slopes** below). The two buildings are endpoints only.

`facility-floors.json` stores display shapes rounded to decimetres, without
CAD entities, source labels or editing metadata. PGMaps loads this file on
demand and generates the display walls locally. `facilityRoutes.ts` supplies
the visitor labels and explicit links for GeoToolkit. To update the plans,
regenerate the display file in the private workspace, check the corridor lines
against the walls and review the public destination list separately.

For the web cutaways, run `python3 scripts/indoor-maps/facility_rooms.py`
after checking the registered floor atlas. This regenerates `facility-cells.json`
with the walls, counters, doors, floors, stairs, room tops and picking
rings of each level, in millimetres. The drawing and hit test share the same outlines.
The walls, counters and doors are from `facility-walls.json`, which
`facility_walls.py` traces from the campus drawing (the DWG, private). It
draws each wall as thick as in the drawing, so walls meet at every corner, joins the
gaps at posts and glass, and fits each door between its jambs. The floor goes
under the walls. `test_floor_build.py` fails when two walls leave a slit.
The 23 Level 1 spaces include the four separate greenhouse compartments.
On Level 2 the
five office labels and washroom sit inside their own boundaries. Directions
follow the centre of the hall, branching to stops 40 cm outside the five
office doors. On Level 1 the storage edge recedes 134 mm at corridor
11-112 to keep the passage between both doors clear. Unlisted spaces
can be inspected by use without adding names or destinations to the public
directory.

The July 2024 Northern Sport Centre brochure shows all three plans on PDF
page 2. Match its Ground plan to Main. The Lower, Main and Upper levels
have 15, 32 and 6 selectable surfaces respectively. The 14-206 selection
follows the staff side of the counter around three separate unlisted
offices. The check-in stop stays on the lobby side. Walks between the
side aisles use the three cross corridors. From the Upper stair or lift,
the track route passes through the lobby double doors. Eight additional
stops use descriptive keys for the workout studio, weights and circuit
training, weight room, offices, physiotherapy, two washrooms and change
rooms. These keys identify approaches to areas. They are not assigned
room numbers. For example, try [the walk to the studio](https://pgmaps.ahmadjalil.com/dev/indoor-maps/?from=14-200&to=14-STUDIO).

Web and Field raise the 32 Main rooms and 12 Lower change rooms to the
60 cm cut height. Both the tops and sides respond to a tap. The field
house, basketball courts, Upper track and training areas and the walking
surfaces stay at slab level so routes and court lines remain visible.

Run `python3 scripts/indoor-maps/prepare-sport.py` after
`facility_rooms.py` to keep the markings on the lower slab in sync.
`sport_markings.py` supplies the field, court and track lines (see below for which are measured).
The muted courts visible through the Main and Upper openings stay on
the lower slab. They do not add walkable space or selectable rooms above it.

## Publish or restore the visitor

PGMaps builds from the pinned `scripts/indoor-maps/visitor.zip`. No sibling
checkout, Drive credentials or source drawings are needed on GitHub Pages.
`npm run build:deploy` runs Vite and then `scripts/write-spa-fallback.mjs`.
The second step writes the real entry page and verifies the ZIP against
`src/pages/dev-indoor-maps/visitor.json`. Only the module, two workers,
six checked drawings and license notices are written to the versioned
`dist/unbc-visitor/<sha256>/` directory. Each floor loads on demand.

To refresh the package from an approved public OpenIndoorMaps revision,
use the clean sibling checkout described below. Run these commands in PGMaps.

```sh
(cd "${OPENINDOORMAPS_DIR:-../openindoormaps}" && npm ci && npm run build:campus)
node scripts/indoor-maps/prepare-entrances.mjs
node scripts/indoor-maps/pack-visitor.mjs
node --test scripts/indoor-maps/visitor.test.mjs
npm run build:deploy
```

Commit the ZIP and its pin together. Check the built site from the
PGMaps directory with `npx vite preview --host 127.0.0.1 --port 42174 --strictPort`. Python's
`http.server` drops connections when the map asks for many files at once.
In another terminal run the public browser tests.

```sh
PGMAPS_INDOOR_PUBLIC=1 PGMAPS_E2E_BASE_URL=http://127.0.0.1:42174 npx playwright test tests/e2e/indoor-maps-public.spec.ts --workers=1
```

Keep the original DWGs, source archives, Reviter drawings and working
files outside the checkout and web root. The following reference guide
and private review controls are available in local development only.

## Explore the campus guide locally

Choose **Campus guide** under **Explore**, then **Directory** (`/dev/indoor-maps?view=guide`) or
**Site plan** (`/dev/indoor-maps?view=site`). The directory shows nine main
buildings, 33 numbered destinations and nine lettered lecture theatres. The
site plan places the buildings in the context of roads, residences, parking
and the bus loop. On phones, the overview turns to use the available height.
Pinch to zoom, or select a marker to see its detail.

Select a building, marker or printed list entry. The panel also searches by
name or key. **Focus** enlarges the selected area. **Show all** restores the
overview. Try **Bookstore** or **07-238**. **Open 3D** shows the matching
room or building. **Directions** fills the destination and uses the normal
visitor routing rules. The table lists the filtered entries.

**Print / PDF** and **SVG** use the entire landscape sheet (14 × 8½ inches)
with live text, regardless of the current zoom, selection and screen size.
Open the panel on a phone to find those actions.

### How the sheets are made

The UNBC _Main Building Directory_ (April 2026) and _Overhead Campus Map_
(March 2026) supplied the schematic outlines, positions, captions and keys.
The development page reads [guide.json](../src/pages/dev-indoor-maps/guide.json).
GeoToolkit draws its paths, type, symbols and legend from those records.
The diagrams preserve the design of the supplied sheets, including the
Building 14 inset. Their page coordinates have no geographic scale. They
are independent of the City fit, current floor plans and route graph.

[guide.ts](../src/pages/dev-indoor-maps/guide.ts) links the nine theatre
numbers plus the Bookstore, Senate and Cashiers to floor-specific
OpenIndoorMaps records. The Bookstore marker opens the Bookstore, without
assuming a separate Parking Office location. Building 14 opens its CAD-based exterior.
Unmatched services remain available on the diagram. Entrance stars and lift symbols add no
connections to the walking network.

To regenerate from the two supplied files, use Python with PyMuPDF and run

```sh
python3 scripts/indoor-maps/import-guide.py unbccampusmapsmainbuildingdirectory.pdf unbccampusmapssitemapbuilding-overview.pdf
npx vitest run src/pages/dev-indoor-maps/guide.test.ts
```

The importer checks both input hashes and the drawing order. When UNBC
issues new sheets, review the drawing order, labels and room matches before
adapting the importer. The campus artwork remains attributed to UNBC.
Confirm redistribution rights before including it in a public release.

## Northern Sport Centre

Open `/dev/indoor-maps?view=sport`, select **14** on the map, or open
Building 14 from either guide sheet. In the room search, **NSC** and
**14-200** open the same review. On a phone, expand the bottom sheet.
**From Bookstore** calculates a walking preview to the proposed exterior
door. **Directions** lets you choose a different start. The stop works in
either direction. Exclude it from the building panel during field review.

With the default fit the route from 07-240 is 474.3 m across 11 instructions.
It uses a lift, the 06-201 exit and the bus loop path. The short
links J16, J15 and J19 are part of the paths they join, and the last
9.6 m from L02 under the canopy are part of the walk. Confirm that the bus loop
path meets the exit at the intended floor before relying on this walk.

### Evidence for the exterior

The two files in the supplied UNBC Floorplan folder are a site drawing and
a multi-layout building drawing. Buildings 03 through 10 already have
visitor scenes. Building 14 is the ninth building in the main guide. The
drawings also cover 02 Physical Plant, 11 Enhanced Forestry Laboratory,
12 Maintenance and 19 Bioenergy. Building 11 has a visitor preview.
Buildings 02, 12 and 19 have [separate floor plans](#separate-building-plans).
Their placement and exterior links need field controls.

The footprint of the distinctive wing and main roof in the site drawing
matches unnamed City of Prince George Building Outlines feature 187677,
beside the main campus footprint 187676. The six-corner rigid fit between
the main floor and the City polygon has 0.26 m RMS residual. Leaving one
corner out at a time gives up to 0.70 m discrepancy. Those numbers measure
agreement of the drawings. The actual position of the door is unknown.

The L02 trace ends at n0009. The provisional turn follows the orientation
of the outer and inner swing pairs by vestibule 14-200. It stays separate
from both the original walking graph and the indoor worker. The July 2024
Northern Sport Centre brochure, pp. 1–2, supports the covered entrance,
lower field house and gym, main-level squash courts, and upper 280 m
track. The open space over the courts must stay open. An accessible
facility designation gives no door-specific clearance, grade or opening hours.

Rebuild `sport-exterior.bin` with
[`python3 scripts/indoor-maps/prepare-sport.py`](../scripts/indoor-maps/prepare-sport.py)
after updating the visitor floors and their placement. It needs NumPy and
Shapely 2.1 or later. The three CAD-derived public drawings in
`facility-floors.json` supply the walls, end stair bays, rear wing and angled
lobby. The exterior shares the floors' local axes and fitted entrance.
Looking down through the Upper track in 3D shows the central strip of Main
and both halls on Lower. Only the active plan has labels and picking.

City outline 187677 gives the covered approach. The [UNBC viewbook, page 10](https://www.unbc.ca/sites/default/files/sections/admissions/undergraduate/viewbook2627international.pdf#page=10)
shows the curved roof profile. Its crown at 18.4 m above the lower floor and
its rise of 5.5 m come from the public LidarBC surface of 2024
(`npm run lidar:fetch-analysis`). That surface has readings only at the two
ends of the halls, which agree to 0.05 m. The source drawings establish the
horizontal extents. The intermediate roofs use the 4 m display storeys, and
the middle spine is not measured.

Rebuild `lab-exterior.bin` with `python3 scripts/indoor-maps/prepare-lab.py`.
The two plans define the EFL office block, laboratory and greenhouse wings.
City outline 187629 gives a height of 7.12 m above its 775.42 m datum.
[UNBC's greenhouse photograph](https://www.unbc.ca/office-research-and-innovation/unbc-building-names)
provides a visual reference. The glazing, roof pitch and intermediate heights
are illustrative. Both facilities use the same compact format and blue-grey
roof and wall colours as the main campus.

Ground beneath the entrance and paths still uses the bare-earth model.
[`prepare-ground.py`](../scripts/indoor-maps/prepare-ground.py) also writes
the approach samples in `trail-terrain.json`. Terrain heights use CGVD2013.
The survey export keeps modelled terrain separate from measured elevations. Interpolation
under roofs and the resolution of the raster preclude deriving sill heights,
grades or a step-free classification. Contains information licensed under
the Open Government Licence – British Columbia and the Open Government
Licence – City of Prince George.

### Local drawing review

**Review floor plans** opens the lower, main and upper drawings. Select a
room on the current floor to enlarge it. These 47, 55 and 13 distinct
room labels are for visual checks only. The source importer reported DWG
warnings. Compare the originals before using any measurements. Check the
door, lobby, accessible lift landings and stair connections independently
before relying on the visitor estimates.

For an authorized local copy, use Reviter's flattened millimetre entities
within layouts 50, 51 and 52 of the supplied floor drawing as `plan50.json`,
`plan51.json` and `plan52.json`. Run
[prepare-local-plans.py](../scripts/indoor-maps/prepare-local-plans.py)
from that private working directory. The output lives in
`../UNBC-private/sport-plans.json` beside PGMaps. Keep it outside version
control, public data, deployment artifacts and the OpenIndoorMaps build.
The optional endpoint checks the bound and remote addresses, host and
same-origin browser request and disables caching. It will be unavailable
on a LAN-bound development server. The exterior and directions still work.

### See the floor plan drawing over ours

Where a page comes from the private photo server, or has joined it, the basemap menu has **Floor plan drawing**: **Over ours** lays
UNBC's drawing on the open floor, and **Differences** shows only what one of the two has. **Make our floor paler** helps to
see the lines. The lines lie at the height of the floor, so they stay in place when the map is tilted. Stairs and fixtures show from close by.

The drawing is private. The page finds it as `views/plan-drawing/<floor>.json` beside the photos, and shows no such choice where there is none: not
on the public site, and not through the public gateway. Send new files with `npm run photo-server -- --plan-drawing <folder>`.

A file has the lines of one floor (`drawing/planDrawing.ts` reads it). Each is `[x, z, dx, dz, …]` in whole centimetres of the campus
drawing: the first place, then steps. `layers` has walls, doors, windows, stairs, columns and fixtures, `differences` what only the `drawing` or only
our `model` has over `toleranceCm`, and `rooms` a place in each room, which tells how high its floor is.

`compact_drawing.py PACK OUTPUT` makes the files from the private pack, where each sheet is already in the map's metres. It drops
doubles, hatching, title blocks and dimensions, joins what runs on, and moves no wall by more than 1 cm. It refuses to write into
a checkout. Run it again after the floor details change, as `differences` compares with them. `drawing_lines.py` sorts the lines
into layers; its test uses a made-up room.

### Lines on the floors

The lines of the field house come from two photographs (`sport_markings.py`): two white pitches side by side, z -22.1 to 6.2 and
8.1 to 35, and one wide yellow pitch across both. `markings` are the white lines of a cell and `yellowMarkings` the yellow
ones. The west end was out of view and mirrors the east. The south side line (z 35) mirrors the north. The gym's lines are still
schematic. The track has four white lines for three lanes, spaced by eye. Turf and track have drawing colours of their own
(`facilityPalette.ts`), which become `turf` and `track-rubber`. After a change run `facility_rooms.py` and then
`prepare-sport.py`, which paints the same lines on the slab that shows through the upper floors.

## Walk between rooms and outdoor stops

Open **Directions** and choose a starting point and destination. Both fields
search rooms, the bus shelter and the 57 path anchors. Select a path on
the map to use a specific point. Choose **Walking** and turn on **Route via
outdoors** to leave one building and enter another. Two rooms default to an
indoor route. A trail stop always includes the outdoor network.

- **Try Bus shelter → Bookstore** starts at the shelter and enters near
  06-201. The default placement gives a 107.7 m trip.
- **Try Bookstore → 10-1060 via outdoors** shows both transfers. The default
  placement gives 334.9 m including 36.5 m outside between 08-156 and 10-1300.
- **Follow steps** guides you through the trip (**Following a trip** below). Select a numbered entrance label to see
  its indoor approach. **Overview** returns to the entire trip.

Purple lines follow the indoor route on the selected floor. At a change
of floor, the transfer label opens the adjoining floor. The campus overview
shows the full trip. Blue lines follow the walking graph.
The short links that join the traces were accepted on 18 December 2026: they are
drawn, named and measured as the walking paths they join, on the web and in Field.
The campus map shows 27 main campus approaches plus the Sport Centre
and lab doors as dashed lines. Directions include the full distance
through each estimated threshold. Walking previews can use the two
outdoor stairways at the Agora. Public access, grades and step-free
passage remain unverified.

### Following a trip

The web page and PGMaps Field follow a trip the same way, from the same three files.
`tripGuide.ts` turns the trip's instructions into steps: the move and its picture, a
short title, the distance on its own, the floor a lift or stair reaches, what is left
and the step's place on the progress line. `stepCamera.ts` places the map between the
cards with the way ahead up the screen. Each side draws its own `TripCards.tsx` and
holds no rule of its own.

- **Walking is seen from above**, indoors and out. Only a step that changes floor is
  seen in 3D; the next step is flat again. The 3D button still works during a step.
- **A lift or stair shows the floor it leaves, then the one it reaches** 0.9 seconds
  later (`ARRIVE_AFTER`), while the card stays on that step.
- **Entrance paths** follow the floor of the door. On the web, each outdoor
  leg appears with the floors it serves. Field shows the outdoor legs in
  the campus overview. Both floor drawings continue through the vestibule
  from the exterior sill to the indoor path. At 07-276, Floor 2 shows the
  entrance and stairs, Floor 1 shows the hall and Floor 3 has no route.
- **The card at the top** has the distance, what to do and what comes after it. Its
  close button returns to the overview. **The card at the foot** has the progress line,
  the time and distance left, and a button back and on. On the last step the second
  button ends the trip. The legend gives way to them.
- Field's main building is the visitor's own drawing, so GeoToolkit moves that camera
  (`show(index, guide)`), reads the trip's floors ahead and gives each step its metres.
  MapLibre on the phone ignores a negative bearing: keep `headingOf` between 0 and 360.
- On a phone's browser (`phone` in `DevIndoorMaps.tsx`, narrower than 768 px) a found route folds the form
  away: its time and length, **Start**, and one **From / To** line with **Change**. The sheet rises only that far,
  and has **Start** when it is lowered too. Choosing the second end asks for the route without **Show route**.
- Following on a phone hides the sheet, the site's toolbar and the floor bar, and keeps the screen on
  (`useFollowing.ts`). The buttons say **Back**, **Next step**, **Exit** and **Done**, a swipe over the instruction
  does the same, and **Back to this step** appears once the map is moved. Held sideways (`SHORT`), the cards stand
  beside the map.
- The overview draws the parts of the route on the building's other floors as broken lines (`floorOverlay.ts`).
- Outdoor lines are drawn before the main building's floor (`keepPathsOnDeck`): Floor 2 carries the depth of the
  raised deck, which hides any line drawn after it.
- The layout follows Apple Maps by eye. Nothing was taken from it.

### Reopen a route at an instruction

With a route open, copy the address bar. PGMaps records indoor directory keys or
trail references, the selected profile, outdoor preference, exclusions
and the current one-based instruction. The page recalculates the route
after reload and returns to the overview if the step is out of range.
A different local placement can change the calculated instructions.
Use the following local examples for review.

- `/dev/indoor-maps?from=07-240&to=14-200&instruction=9`
- `/dev/indoor-maps?from=07-240&to=10-1060&via=outside&instruction=4`
- `/dev/indoor-maps?from=06-350&to=07-148&instruction=2`

A link can also carry `out`, once for each lift or stair that is closed: `out=lift:Lift+04`. The page and PGMaps
Field then plan around it as if it were in `out-of-service.json`, for that visit only. A kiosk writes it, so that a
phone counts the same steps. `closureLink.ts` reads and writes it.

The selected outdoor line is emphasized.
For a trip wholly inside, **Follow steps** advances through the same
floors without adding outdoor warnings.

### Entrance matches

Open **Developer** and choose **Review entrances**. Select a row to
zoom to its stretch. The indoor button opens that stop on its floor.
Exclude an entrance to keep it out of subsequent trips. Active route links
retain exclusions on reload.
**Back to campus** keeps the endpoints so you can calculate a new route.
The GeoJSON checklist contains 27 main campus entrances for the current fit.
Blank measurement fields are intentional. The following four indoor stops control
the elevation check. The revised L16 target at n0303 has no independent
trail reading. Keep the measurement at n0304 with its original point.

| Indoor stop | Floor | Trail point              | Gap    | Trail point relative to City outline |
| ----------- | ----- | ------------------------ | ------ | ------------------------------------ |
| 06-201      | 2     | L11, partway along e0236 | 11.3 m | On the south outline by construction |
| 07-211      | 1     | L18, n0313               | 1.5 m  | 2.6 m inside                         |
| 04-238      | 2     | L16, n0303               | 7.4 m  | 2.9 m outside                        |
| 10-1314     | 1     | L04, n0079               | 11.3 m | 4.4 m outside                        |

The four distances use the default fit to City building 187676, moved to the survey. At 07-211 both
endpoints fall inside the polygon. The model has an area stop
here. The other three stops have adjoining indoor door edges. None of
these observations establishes a public exit. The site diagram is schematic.
The trace elevations are all zero. The model height at 10-1314 is 1 m above
its local zero on level 1.25, displayed on Floor 1. Do not add model heights
to the City's building-wide ground elevation.

The LiDAR ground at each door gives Floor 1 a height of its own. Three doors
agree that it is near **760.9 m** (CGVD2013), within 1.2 m of one another:
06-201, 04-238 and 10-1314. At 07-211 the ground is 765.5 m, about 4.6 m above
Floor 1 and level with Floor 2. The drawings put 07-211 inside the
entrance to theatre 07-212, below the walk. It remains in the original
four-point comparison only. The working graph, review checklist and
directions exclude it. Likewise, 07-237 opens into theatre 07-238.

At n0319 on L18, the walking preview uses the upper entry at 07-276.
Both thresholds lead to the 4.4 m landing. Follow the first flight
to the 3 m lounge, turn around the guard and descend 07-S201 to Multi
Purpose Hall on Floor 1. The two directions meet the existing 07-216
visitor stop. Check door access and hours on site. The connection
requires stairs. Try `?from=n0319&to=07-216` and `?from=07-216&to=n0319`.

The following links use estimated door positions between the public visitor
stops and the walks. Their bends follow the approach to each vestibule or
lobby. Each one needs a check in both directions. The estimated positions
are independent of the four original ground samples.

| Building                             | Indoor stops and outdoor walks                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| McCaffray Hall                       | 03-1052 on W24, 03-1101 on L03                                                                             |
| Research Laboratory                  | 04-201 on W26, 04-260 on W107 and W108, 04-S202 on L11                                                     |
| Library                              | 05-165 on W17, 05-180 on W21, 05-185 on W20, 05-200 on W103                                                |
| Conference Centre and Student Centre | 06-215 on L01, 06-388 on W25                                                                               |
| Agora                                | 07-100 on W22, 07-201 on W18, 07-302 on W19, 07-217 north on W34 and south on W35, 07-276 to 07-216 on L18 |
| Teaching Laboratory                  | 08-156 on W28, 08-217 on W26, 08-260 on W87, 08-267 on W27                                                 |
| Northern Medical                     | 09-201 on W11, 09-260 on W12, 09-270 on W16                                                                |
| Teaching and Learning Centre         | 10-1300 on W29, 10-B500 on W32                                                                             |

The north and south double doors of Multi Purpose Lounge 07-217 share
one visitor stop. Review or exclude each independently. The perimeter
of the other lounge, 07-178, has no corresponding exterior door in the
reviewed section. At 10-B500 the double door opens onto a level apron.
Check the change in elevation between the apron and drive. The visitor
checks each indoor leg within this separate basement corridor.

On Floor 2 the upper walk meets the double doors at the Rotunda
(04-260) and the landing beside 04-246 (04-S202). The latter uses the
existing stair key for the landing on this floor. Check whether it
allows re-entry. The opposite Rotunda terrace has no confirmed through
connection. L16 reaches 04-238 from n0303 through the outer sill.
W25 reaches the upper west vestibule on the split third floor above
06-260. W19 reaches the south doors of the dining hall and follows the
partition back to the indoor stop.

Pay particular attention to the grade and stairs at 07-100, the upper walk
over the lecture rooms at 08-267, the upper west entrance at 06-388 and
the service turnaround at 08-156 and 10-1300. The Facilities plan also
marks emergency exits. A stair or service door alone does not establish
a public entrance.

At each location, survey the actual exterior threshold and the path on
the same elevation datum. Record the approach, clear width, sill, steps,
grade, curb cuts, automatic opener, posted hours and public access in both
directions. Include the date and any obstructions. A physical route review
and a separate data update are needed before enabling accessible trips.

These are candidates for field review. The distances come from the fitted
endpoints of the indoor routes. The matches need confirmation of door
locations, public access, levels, grades and barriers. The level of the
Building 8 bus loop trace remains unresolved. A portion overlaps the City
footprint. The retired 35.7 m link at Building 4 crossed the footprint.
Outdoor and combined trips are previews for walking only.

The planner checks the venue, graph, drawing and trail revisions and rejects
a changed indoor endpoint. It tests available indoor approaches with the visitor's
current closures. It discards a candidate if its indoor leg fails or the
adjusted drawing puts it over 15 m from the chosen trail point. Through
trips use distinct vestibules. The planner prefers trips avoiding the overlapping portion of L11,
then minimizes the combined distance. A selected stop on the overlapping portion can still
use it with a warning. Keep room and floor matches under review when
changing the drawing or importing new trails.

To limit requests to the indoor worker, `prepare-entrances.mjs` computes
minimum hallway distances from each public stop to the entrances. It
allows every public graph segment in both directions, including closed
and measured segments, then rounds down to whole metres. A missing
estimate counts as zero. This table can only rule out longer trips. The
planner recomputes the best choice whenever a worker rejects a leg or
returns a longer distance. Every indoor leg still requires the live worker,
including transfers between separate outdoor walks. If the user selects
the exact indoor endpoint of a link, that link can be walked on its own.

### Direction steps

Each transfer has a door icon, an **Enter** or **Exit** action, a floor, a
vestibule number and a trail identifier. Select it to focus the
connection. Use the neighbouring steps to move between map and floor.
The door is a step of its own, as in the hospital directories we compared:
the walk outside and the approach indoors stay apart, and the reverse trip
names the door the visitor then walks through. The UNBC instructions use the
actual walking direction at the transfer. Doors and floor transitions are
kept during smoothing.
PGMaps keeps the original drawing separately and preserves both ends
of each entrance stretch. No hospital data or SDK is used.

#### Fewer, plainer steps

The visitor says every bend of 30° or more. `plainJourney.ts` reads the finished trip
again before the page shows it, so a hallway that only bends is one step. On 1,500 trips
between rooms picked at random this took the mean from 17.3 steps to 11.6. The route,
its line and its length do not change, and neither does the visitor's package.

- **Indoors** (`plainSteps.ts`) a turn is said where a person could go another way: a
  hallway line leaves within 2 m of the bend, or the floor is open for 8 m. A bend under
  45° with no other way is left out; a sharper one is told in the step before it ("then
  the hallway turns left"). The last few metres become the side a door or lift is on.
  Lifts, stairs, steps, ramps and thresholds are passed on word for word.
- **What lies round a hallway** comes from the walking statistics' own network and open
  floor (`stepMap.ts`, `campus-stats.bin`). It loads with the first directions. If it
  can't be read, the trip keeps the visitor's own steps.
- **Out of a lift** the turn is from the way its doors face (`lift-doors.json`), taken from
  the gap in each shaft's wall on the plan. The visitor always said "Head straight".
  A corner that cannot be seen from the doors joins that step: "Leave the lift and turn left, then
  left again".
- **Outdoors** (`plainWalk.ts`) the numbered pieces of trail are "the path", and turns of
  45° or more are said where paths meet.
- A leg is left as it was unless its steps lie end to end on the drawn line and are as long
  as they say. A link saved with `instruction=` counts the plain steps.
- PGMaps Field shows the same plain steps, so `instruction=` means the same step on both.

### Lift cars

`lift-doors.json` has a row for each lift, or for the floors where it differs: `at` is the network's
landing, `door` the middle of the opening, `out` the way the door faces, and `car` the middle of the car
with its size. They were read from the shaft walls of the map's own drawing and checked against the
reference drawing where it covers the lift. It does not cover the two lifts of Building 10. Floor 2 of
Lift 07-224 has no `door`, because its open side is not clear. That lift is not in the network.

`liftCars.ts` draws the line from the landing through the door into the car, and out of the car on the
next floor. That part of the line is not counted in the length. The map fills the car and puts the badge
in its middle.

`gap` is how wide the doorway is between its walls, and `wall` how thick the wall is, both measured from the floors'
drawings. The walk through the rooms shuts each lift with two white leaves in a white frame (`walk/liftFronts.ts`), as
three photos show the one by stair 07-236. The look of the other lifts is assumed.

### Added links

`link-edits.json` joins two points of the packaged network that the visitor's own network leaves apart,
such as the doorway by 03-3030. Each link has an `id`, `name`, `floor`, `from`, `to`, and where it was
learned. The points are the drawing's metres and must be on points of the network. A link works both ways,
with or without stairs.

The visitor's package does not change. Its route worker holds its network in its own text, so
`routeGraph.ts` changes a copy of that text and the page runs the copy. When the answer is the visitor's
own, its words are used as they are. Otherwise `routeSteps.ts` writes the steps by the same rules.

The walking distances have their own copy of the network. After changing a link, rebuild them:

```bash
OPENINDOORMAPS_DIR=../openindoormaps node scripts/indoor-maps/prepare-stats.mjs --write
```

PGMaps Field plans a trip with the same `planTrip` and the same files, so added links, door hours,
closed entrances and blocked areas count there too. It always plans for now: choosing another time is
on the web page only.

### When doors lock

`door-hours.json` says when a door can be used. It is empty until somebody has checked real hours. A door
that is not in it is always open.

```json
{
  "id": "lift-hall",
  "name": "the door by 03-3030",
  "at": { "link": "03-3030-doorway" },
  "hours": {
    "week": {
      "mon": [["07:00", "22:00"]],
      "fri": [
        ["07:00", "12:00"],
        ["13:00", "02:00"]
      ]
    },
    "dates": [{ "from": "2026-12-25", "to": "2027-01-02", "spans": [], "note": "Holidays" }],
    "source": "Sign on the door",
    "checked": "2026-12-23"
  },
  "access": "fob"
}
```

- `at` is one of `entrance` or `room` with a number, `link` with an added link's id, or `door` with the
  network's own number for a door.
- A span that closes before it opens runs past midnight. A day left out is shut all day. `dates` come
  before the week.
- `access` is what the door is outside its hours, or always when it has none: `locked`, `fob` or
  `emergency`. Directions never use an emergency exit.
- `closed` shuts a door for a while whatever its hours: `{ "reason": "New floor", "from": "2026-07-01", "to":
"2026-07-31" }`. Each part is optional. Its hours come back after the last date.
- `note`, `source` and `checked` say what else to know, where the times come from and when somebody looked.
- Times are campus time (America/Vancouver) wherever the reader is.

A door that is shut now is drawn as itself: the opening in the floor plan, over its own line and width, solid red
with a lock. One for fobs or emergencies is white with an amber outline, and has a key or an exclamation mark. Tap
it for its times. An open door looks as it always did. Entrances 04-238 and 07-276 have no opening in the drawing,
so they get only the badge.

Directions go round a door that is locked when the trip is walked. When nothing else joins the two places
they go through it and say so. A door that locks soon gets a note. A trip is walked now, or at the time in
`?at=2026-07-14T06:30`. The **Leaving** choice shows only while a door or an area goes by the clock. PGMaps Field
has the same choice under **Directions**, and shows it too for a link that carries a time.

### Blocked areas

`closed-areas.json` blocks off part of a floor or of the outdoors. It has the fenced
yards at Parking Lot C, at Lots B and C, at the Childcare Centre, behind the Forestry Laboratory and by the first botanical
garden, and the fences of the Residence Parking Lot, the Rotary Community Garden and the compost garden.

```json
{
  "id": "works",
  "name": "Hallway works",
  "floor": "4",
  "ring": [
    [55.4, 129.2],
    [58.6, 129.2],
    [58.6, 131.6],
    [55.4, 131.6]
  ],
  "mode": "closed",
  "reason": "New flooring is being laid.",
  "from": "2026-07-01",
  "to": "2026-07-31"
}
```

- `floor` is a floor of the drawing, with `ring` in its metres, or `outdoors`, with `ring` in longitude
  and latitude.
- A `closed` area is never crossed, not even by a path with both its ends outside. When nothing else joins
  two places, the page names the area. Directions go round an `avoid` area where they can.
- `from` and `to` are dates, or dates with times. The last date counts to its end. `hours` limits it to
  part of each day, in the same form as a door's.

The map draws an area with slanted lines only while it applies. Tap it for the reason and dates.

### Lifts and stairs out of service

`out-of-service.json` takes a lift or a stair out of directions. It is empty.

```json
{ "id": "lift-04", "name": "Lift 04", "at": { "lift": "Lift 04" }, "reason": "Repairs.", "to": "2026-07-20" }
```

- `at` is a `lift` by its name in the drawings, or `stairs` by their number in the walking network. `from` and `to`
  work as they do for an area.
- It does not touch `confirmed-lifts.json` or the notes about lifts. Those say what a lift is, this one says that it
  is off.
- Only lifts and stairs of the walking network can be named. Lift 07-224 and most closed stairwells are not in it.

`planTrip.ts` is the one way to ask for a trip under all four files. An editor can pass it an unsaved
draft as `rules`. `campusRules.ts` checks each file and says what is wrong with each item.

## Live building view (simulated)

`/dev/indoor-maps/live` shows the main building, the Northern Sport Centre and the Forestry Lab as they would look with
live feeds. The ideas come from captures of an indoor-map vendor's public showcase. No code, icons, media or venue data
from them is here, and none may be added.

The address keeps `mode` (`rooms`, `offices`, `building`, `cameras`, `people`, `safety`, `work`, `feed`, or doors by
default), `building` (`sport`, `lab`), `scenario`, `look` (`flat`, `stacked`) and `floor`. Seeking or pausing also
keeps a `minute` from 420 through 1320 in five-minute increments. Changing scenario restores its start time.
Field uses the same choices for the aggregate preview and the link back to the full simulation.

| Mode        | Real                                                             | Made up                                               |
| ----------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| Doors       | The walking network's doors that the drawings have a doorway for | Open, closed or locked, its lock and battery          |
| Rooms       | The rooms; **Library, live** has the Library's own times         | The simulated day's bookings                          |
| Offices     | The offices                                                      | A numbered person in each, and whether they are in    |
| Building    | The rooms                                                        | Temperature, people, devices; by room or as a heatmap |
| Cameras     | The hallways, walls and doors in the picture                     | The cameras, the people, the light                    |
| People      | The walks                                                        | Five staff and their rounds                           |
| Safety      | Ways out, the detour, the recorded AED, naloxone and exit marks  | The incident, who comes, extinguishers and standpipes |
| Work orders | The walks between stops                                          | The jobs                                              |
| Live feed   | The places                                                       | Every message                                         |

A scenario (`live/scenario.ts`) is a made-up day with a time and, for most, a place. The doors, rooms, offices,
devices, cameras and feed all read the same one, so they agree about what happened.

| `scenario` | What happens                                                     |
| ---------- | ---------------------------------------------------------------- |
| (none)     | An ordinary day                                                  |
| `busy`     | Every room that can be booked is taken all day                   |
| `fire`     | Smoke at 13:10; everyone is out until 13:50                      |
| `power`    | Devices near one place are without power from 11:00 to 12:30     |
| `cold`     | A heating pump stops at 7:05; the rooms near it cool until 17:00 |
| `forced`   | One outside door opens at 21:32 while the rest are locked        |

Rules for this page:

- Every made-up value comes from `chance` in `live/day.ts`, by a place's own key, the time and the scenario, and
  each legend title says **(simulated)**. Keep that wording. Put a real feed beside it as a choice, as the Library's
  times are, never mixed into it.
- People in offices are **Person 012**, never a name, and the panel says that they are not whoever has the office. Do
  not join this mode to the staff directory.
- Extinguishers and standpipes are not recorded on this map. Keep the words that say that the ones here are made up and
  that the real ones are elsewhere: someone could look for one in a fire.
- A camera picture is the floor drawing seen from a hallway (`live/cameraPicture.ts`), with taller walls, a ceiling and
  walking figures. Keep **SIMULATED** in the picture itself, since a picture can be saved without its page.
- A way out is a door on the walking network, not a fire exit. Keep `exitNote` and the warning on a way that rides a lift.
- A detour is measured, not drawn: `withoutIncident` copies the network without what passes the incident, and the
  campus statistics' own engine runs on the copy.
- `plainRooms` takes the room-use colours out of the drawing, so that no colour on the map is read as a state unless
  it is one.
- The heatmap (`live/heat.ts`) colours the drawing's own floor. Temperature is a weighted mean of the rooms near a
  place and people are a sum. Both pass through walls, so it is a picture and not a model of air or crowds.
- A floor is drawn on its own. `live/floorsOnly.ts` leaves out what the campus map draws round it: lower roofs,
  skylights, courtyard railings and outlines without a room. It goes by where the rooms, hallways, stairs and slabs
  are, not by a list, so a rebuilt floor needs nothing here.
- A door is a panel in its own doorway (`live/doorPanels.ts`), from its sill: Floor 1 has slabs a metre apart, so
  never place anything at a height above the floor drawing's zero. An open door is a strip on the floor.
- `live/buildings.ts` has each building's floors, extent, bearings and the space between floors that are apart. Each of
  those floors is one `floorMesh` at its own height.

Check a change to how floors come and go with `scripts/map-loading/setups/indoor-live.mjs`; its header has the command.

## Ground and slopes

The campus map stands on 3D ground, and walking paths are coloured by how
steep the ground under them is. A trip with an outdoor part shows its profile,
climb and steepest stretch, and pointing at the profile marks the place on the
map. Walking time is the whole distance at 1.2 m a second.

`scripts/indoor-maps/prepare-ground.py` builds three files from LidarBC tile
093G086 4.4.4 (13 July 2024, 1 m cells, EPSG:3157, CGVD2013), read from
`public/data/lidar-analysis/bc-093g086`. It needs `numpy`, `shapely`,
`pyproj`, `tifffile` and `imagecodecs`.

- `campus-ground.bin` holds bare ground every 2 m. A cell under a roof or far
  from a ground return is left out, so 90% is measured and a walk through a
  building has no height rather than an invented one. `campus-ground.json`
  describes the grid, the inputs' digests and the doors.
- `trail-terrain.json` holds approach samples. The surface model masks
  covered ground under the three City outlines. It generates no buildings.

### Graphics memory on a phone

MapLibre paints the ground's flat layers into one 21 MB texture for each tile, and into another for
each label or 3D layer between two of them. On 29 December 2026 the map held up to 949 MB of them
while zooming at a tilt in WebKit on an iPhone 17 simulator. A phone short of memory may take the
graphics away for that, or reload the page. It now peaks at about 200 to 330 MB with the same
gestures. These are the sizes of the textures the page asks for, not a measurement on a phone.

- `raiseCreekNames` (`creekNames.ts`) moves the light basemap's creek names over the roads. Relief and
  imagery go under `LOWEST_ROAD`, where those names used to mark the place. Never add a label or a
  custom layer among the flat ones.
- On a touch screen the ground is drawn with 1024 px textures while the map moves
  (`movingTextureSize`) and is sharp again about 0.4 s after it stops. Do not use 1024 px at rest: path edges blur.
- When the graphics are lost anyway, the toolkit's `Map` takes the layers off, puts them on again and
  keeps the view. Losing them over and over makes WebKit end the page itself, which no page can stop.
- `campus-curbs.json` loads once the map settles, not on the first zoom in. A tab left open across a
  deploy reloads itself when it asks for a file that is gone, and that looked like a refresh from zooming.

### Rebuild the main campus from Revit

The model covers the main complex (03–10). The Sport Centre and lab keep
their separate plans. No model, authoring tool or private file is needed to
build or serve the website. All compilation happens offline.

Use Node 24, Python with numpy, pyproj and shapely 2.1 or later, a local
Reviter checkout at `41a1adab` with its dependencies installed, and a Git
checkout of OpenIndoorMaps with the revision in `visitor.json`. Keep the
inputs and build folders outside PGMaps and the web root.

- `UNBC_VIEWER` points to the December 16 **OpenIndoorMaps 3D setup**
  project's `UNBC.campus-viewer.zip` (digest starting `7a14cc29`). This is
  the registered Revit dataset with the current reviewed rooms. The older
  ZIP by the same name alongside the RVT has a different room revision.
- `UNBC_RVT` points to the June 30 Fixed Library RVT in the registered
  master's `model` folder. `UNBC_MASTER_ZIP` points to the matching
  `UNBC.master.reviter.zip`. These supply the solids, physical wall
  sections and the reviewed corrections used in the cutaways. Both
  projects reference the same RVT. A bare RVT lacks the room reviews,
  visitor graph and registered placement.

```sh
WORK=$(mktemp -d)
python3 scripts/indoor-maps/prepare-floors.py "$UNBC_VIEWER" --output "$WORK/floors"
python3 scripts/indoor-maps/prepare-exterior.py "$UNBC_RVT" --master "$UNBC_MASTER_ZIP" \
  --floors "$WORK/floors" --output-dir "$WORK/preview" --wall-report "$WORK/room-walls.csv"
python3 scripts/indoor-maps/test_floor_build.py
```

The first command exports the pinned OpenIndoorMaps source into a temporary
folder, installs its locked dependencies there, prepares the native levels
and regenerates the compact meshes and public drawings. Add
`--prepared "/path/to/02 - Floors.zip"` to reuse the matching private
**Compact 3D export** native preparation. Both paths rebuild the five
public floors and outline, including the flat and stepped theatre variants.
The site continues to use the visitor's search, selection and routing.

The floor build compares the directory and every triangle against the
current public release. Face positions matter for stair openings and
theatre switches. The `finishes` entries in
[`floor-patches.json`](../scripts/indoor-maps/floor-patches.json) identify
reviewed exports with differences in flat surface triangulation. Only
changed runs of horizontal room and walkway paint can borrow the approved
triangles. A new source hash, changed labels or a changed wall, threshold
or stair stops the build. The compiler reindexes the result and checks
every expanded byte before using the visitor's compressed representation
if local gzip differs. Each output folder contains a `comparison.json`.
An identical build needs no new download or change to `visitor.zip`.

#### Preview, apply and undo wall corrections

The second command builds the exterior and cutaways in isolation. Omit
`--floors` for a quick wall-only rebuild with the pinned public drawings.
Without `--output-dir` it checks the result in a temporary directory.
Use a separate copy of the patch file for changes.

```sh
cp scripts/indoor-maps/floor-patches.json "$WORK/changes.json"
# Edit the copy, then generate a preview.
python3 scripts/indoor-maps/prepare-exterior.py "$UNBC_RVT" --master "$UNBC_MASTER_ZIP" \
  --floors "$WORK/floors" --patches "$WORK/changes.json" --output-dir "$WORK/changed"
```

Set `enabled` on a named correction to test it independently. For another
measured wall, add a unique `id`, the visitor `floor` string, numeric native
`level`, `kind` of `wall-section`, a single Revit element ID in `elements`
and `enabled` set to true. Only real wall or column material above the
local floor can appear. The compiler clips it against the floor plate and
keeps room surfaces, walkways, treads and door openings clear. Room picking,
unaffected floors, the exterior and facility cells must match the current map.

To adopt a preview, repeat the command with `--output-dir "$WORK/applied" --apply`.
It updates only the correction file and affected cutaways. To reverse it,
use `--patches "$WORK/applied/previous/floor-patches.json"` with `--apply` and
a fresh output folder. The previous packets are saved alongside that file.
Check the named locations, floor switching, room selection and the zoom
journey before publishing.

#### Plain walls in place of columns

The building drawing shows every column, pier and boxed column, often as a
hollow outline. The map draws a plain wall there instead, and leaves out the
ones that stand alone, such as the four in the Canfor Winter Garden (07-216).
`wall_posts.py` finds them by shape and writes the result into each
`floor-details-*.bin` under `posts`, beside the original cutaway, which stays
as it was. It also runs the exterior's walls straight past the same piers
(`exterior-walls.json`). `prepare-exterior.py` calls it at the end of a full
rebuild. Run it alone, without the Revit file, after changing a label:

```bash
python3 scripts/indoor-maps/wall_posts.py          # about a minute
python3 scripts/indoor-maps/wall_posts.py --check  # counts only
```

On a Mac it fails with numpy 2. Use shapely 2.1 with numpy 1.26. For example:
`uv run --with "numpy==1.26.4" --with "shapely==2.1.1" python3 scripts/indoor-maps/wall_posts.py`.

The visitor also leaves some columns out and shows only a hole or a disc of
floor. The script carries the wall across those places, and across short
breaks where a partition stops up to 520 mm before the wall it belongs to.
Walls that bend, step aside or meet at a corner keep that shape. The space a
column leaves goes to the room or floor that shows beside it.

New walls can stand where there was none before, so `campusGround.test.ts`
checks that none crosses a walking path. A white patch in a hall floor can
look like a missing column. Label it **As drawn**.

A shape is left as drawn when the walls on its two sides differ too much in
thickness or line, when it stands out less than 80 mm, or when a stair
crosses it. A shaft inside the building wider than 700 mm also stays. The
Sport Centre and the Forestry Laboratory have their own drawings and are not
simplified.

To overrule the script, open **Developer → Label walls** on the local server
(`?view=review&queue=walls`). Select an outlined shape, or any column or box in
a wall, and choose **Plain wall**, **Remove**, **Solid block**, **As drawn** or
**Missing column**. A missing column is 600 mm wide unless `size` in the file
says otherwise, and round unless `turn` gives the angle of a square one.
Export the labels to `src/pages/dev-indoor-maps/wall-labels.json` and run the
script. It names any label that matches no shape. The pier at the foot of the
Agora steps is labelled this way, because its two walls do not line up.

The visitor draws each layer of a wall and each piece of a stair tread as a box of its own. The
sides of those boxes stood inside the wall and showed as dotted lines along its top. `buried_faces.py`
takes them away as the last step, on every floor. Tops and outer sides stay as drawn.

An outer wall ends the room behind it. Where the visitor fills that wall with
the room's colour, or lets the room stand up to 60 mm outside it, the script
draws the wall over it. The space a column leaves outside a corner of the
building stays empty. Doorways and rooms open to a hall keep their colour.

Different computers round a few of these shapes differently. After a run,
check that `wall-posts.json` lists only the shapes you meant to change.

In code, `readDetails(..., { posts: true })` returns the drawing with its
columns, for tests and review.

`exterior-walls.json` names the exterior's triangles by position. Run the
script again whenever `campus-exterior.bin` changes. `campusGround.test.ts`
fails when the two do not match. The file also starts the frames of 11 outside
doors 10 mm above Floor 1. They started at 1 mm, under the height where the map
cuts the exterior, and left a dotted line on Floor 1.

#### Rooms the drawing leaves as floor

The visitor raises a room only where the drawing gives it a filled outline. A few have a number
but no outline, such as the Thirsty Moose Pub (06-254), and stayed flat floor. `open_rooms.py`
lists them and fills each to the walls round it. `wall_posts.py` calls it. Laying the floor plan
drawing over every floor found the last of them, among them 10-2036 and 04-108 to 04-112. Corridors, lobbies,
stairs and open areas stay floor.

#### Walls and windows from the floor plan drawing

The Revit model was an early one, and UNBC's floor plan drawing is the more
accurate of the two. Where they disagree, the drawing decides. Two files hold
what it changed. Both give positions in millimetres.

`plan-fixes.json` corrects the inside of each floor, and `wall_posts.py`
applies it (`plan_fixes.py`):

- `wall` adds a wall that was missing, stopped short of the next one, or was
  two thin faces with a gap between them.
- `floor` fills a doorway that had nothing drawn in it, or a stair landing, vestibule or alcove that
  the visitor left white. Each lies open to the hall in the campus floor plan. White boxes with a
  cross in that drawing are shafts and stay white. `tint` gives the floor another colour, for a room
  nobody walks through. To lengthen a room instead, give the floor the tint of the plates (`0xf7f7f5`) with `low` and `top`
  one step over the slab, as the rooms 06-340 to 06-346 have it: the walk takes other heights for a raised block.
- `door` marks a doorway that has no mark, in the same blue as the others.
- `face` draws the upright side under a floor or wall that lies above the next one. Building 08 is
  1 m above the hall of 07, and the map showed white between the two.
- `rail` carries a guard rail past a column the map no longer draws.
- `gone` takes away a wall the drawing doesn't have, most often one drawn
  across a doorway. It closes the ends that are left and draws the floor, or
  the room's own colour when one room is on both sides. With a `tint` it also takes the sides of the room's raised block that
  stood at the old wall, and what stays of a side keeps its colour.
- `open` takes away a floor that the drawing has over a stair which is open to it. Directions go round it (`route_obstacles.py`).
- `screen` draws a glazed screen, pane by pane and post by post, where the map had a solid wall or a
  guard rail. The one round the top of stair 06-309 is in the drawing and in photographs. The stair by
  06-318, on the other side of the theatre, has the same one: its mirror fits the drawing's own panes there to 2 cm, and
  photographs show it. The door
  beside it, the door of 06-308 and the fire doors by 06-302 were already on the map.

The closed room between the landing of stair 08-S101 and Building 09, by its outside door, had no
floor on the map. It is now a plain grey room without a number, and no directions lead into it. Its
floor is drawn level with the hall of 07. That height is assumed: check it on site.

The map cuts every building at the campus height of the floor on show. Building 06's Floor 3 is
1.7 m higher, so its outside walls stopped short of its floor. `split_level.py` draws the walls and
windows in between, and `wall_posts.py` calls it.

`plan-windows.json` moves the outside windows (`plan_windows.py`). `out` lists
the ones to take away and `in` the ones to draw, each with its two ends, sill
and head. A full `prepare-exterior.py` run applies it. Run alone, it needs no
Revit file and also updates the lists that depend on the exterior:

```bash
python3 scripts/indoor-maps/plan_windows.py
```

The drawing is cut at one height, so sills and heads come from the model,
except on the walls below. The glass over a door stays as it was. The exterior has no wall to hold 237
of the drawing's panes. The model's own windows stay in those places.

On the courtyard walls of 04 and 05, sills and heads were measured in the
courtyard photographs, in metres above Floor 1:

| Wall                       | Floor 2      | Floor 3        | Floor 4        | Accuracy |
| -------------------------- | ------------ | -------------- | -------------- | -------- |
| 05, facing the courtyard   | 5.05 to 7.04 | 9.06 to 11.07  | 13.04 to 15.06 | 0.05 m   |
| 04, first six bays from 07 | not visible  | 10.48 to 12.08 | 15.06 to 17.31 | 0.1 m    |

The photographs put roofs 0.2 to 0.3 m lower than LiDAR does, so these heights
are tied to the LiDAR ground and roof edge. They are absolute: if a floor level
changes, leave them as they are. On Floor 2 of 05 only the window furthest right, seen from the courtyard, is
measured, because the deck hides the other sills. The drawing and the photographs
agree on the panes in each bay of 04: two on Floor 3 and five side by side on
Floor 4.

The lounge of 07 by 07-239 has its bays and stone piers on the courtyard from the plan of the building. Its glass
stands from 0.35 to 2.3 m and from 2.57 to 3.7 m over Floor 1. Photographs from inside put the bar between the two
rows 0.27 m higher than LiDAR and the courtyard do; it is drawn between the two readings.

`ROWS` in `plan_windows.py` holds the rows measured on other walls, for the model's own windows
too. LiDAR returns lie on the sills and heads of walls facing south and west. The rest come from
street panoramas, three or more places to a wall except where noted:

| Walls                             | Floor 1       | Floor 2      | Floor 3        | Floor 4                  | From                          | Accuracy |
| --------------------------------- | ------------- | ------------ | -------------- | ------------------------ | ----------------------------- | -------- |
| 04, west, and north wing          |               | 6.10 to 7.65 | 10.65 to 12.20 | 15.10 to 16.75, or 17.30 | LiDAR, panoramas              | 0.15 m   |
| 05, north-east and east, low wing | 0.50 to 2.40  |              |                |                          | panoramas                     | 0.35 m   |
| 06, south and east                |               | 5.50 to 7.80 | 9.95 to 12.05  |                          | LiDAR, panoramas (two places) | 0.3 m    |
| 08                                | 1.45 to 3.20  | 6.00 to 7.80 | 10.15 to 12.00 | 14.35 to 16.10           | LiDAR, panoramas              | 0.2 m    |
| 09, north                         | 0.10 to 1.70  | 3.80 to 5.70 |                |                          | panoramas                     | 0.3 m    |
| 09, north-east                    | -0.45 to 1.40 | 3.00 to 5.55 |                |                          | panoramas                     | 0.3 m    |
| 09, south                         | -0.55 to 1.80 | 4.00 to 5.75 |                |                          | panoramas                     | 0.2 m    |
| 10                                | 1.35 to 3.25  | 5.55 to 7.45 | 9.75 to 11.65  | 14.00 to 15.85           | LiDAR, panoramas              | 0.1 m    |

The glass front of 09 is one bay, from 3.3 m below Floor 1 to 6.3 m above it. Three bays in the west wall
of 08 have panels in place of windows on Floor 2, and its Floor 1 has none: LiDAR has the ground there 4.8 to
5 m up, right at the wall. The model's separate top lights are gone from
these walls. Walls that are not listed keep the model's heights, so rows can step at a corner: the
stair towers and glazed middle of 10, the round stairs of 04 and 08, and all of 03, where the panoramas disagree.

The indoor walking paths come from another project and may not match the drawing. A
wall that would cross one is left out, as between 06-244 and 06-246. The drawing itself is not in this repository.

`low` and `top` count from the zero of the storey, not from the floor of the building. On Floor 1 that floor is at 0 only in 09.
It is at 2000 in 08, 10 and a few rooms of 04, and at 1000 in the others. Floor 3 of 06 is at 1700. A wall entered at 0 there
lies under the floor and does not show; `test_plan_windows.py` finds those.

**What the map holds of that drawing, and what it does not.** In December 2026 every sheet was fitted to the map by its room
numbers and then its walls, 1 to 6 cm off. Three things were then looked at on every floor: drawn walls with nothing of ours
within 0.2 m, our walls with no line within 0.3 m, and drawn doorways that a wall of ours filled. What was certain is in
`plan-fixes.json`, so these no longer need the drawing: the walls between rooms, the doorways and how wide they are, room
numbers, and the outside windows. `test_plan_windows.py` keeps a few of each, without it. Still only in the drawing:

- which way each door swings, and which leaf of a pair is the small one (`door-leaves.json` has only doors seen in photographs);
- columns and piers, which the map leaves out on purpose, and the linings and casings round them;
- sinks, toilets, benches in laboratories, counters and fixed seats, but for the halls that are modelled;
- the small duct shafts in the hallways of 03, 04 and 09, and a whole lower level of 06 that the map does not have.

Two walls were left out because a walking path crosses them: the short one between 08-245 and 08-247, and the front of the
closet 06-302. Ask for a photograph before adding them.

#### Doors between rooms

The drawings have every doorway open. `door-leaves.json` lists those that photographs show, by floor and place, with a look
from `walk/doorLeaves.ts`: a birch or brown leaf with a steel plate at its foot, a blue or red one, a grey steel one with a pane, a
wood frame round glass, or a fire door (birch with a pane and a rail). The walk draws them shut, and one goes through. A door with `open`, a
direction east and south, stands open that way against the wall. `end` moves the nearer end of a doorway that the drawing has too wide. Add one only from a photograph: lay it flat on the doorway first.
Two leaves meet in the middle, as on the double doors of Building 06. The other doorways stay open, as nothing says what they have.
The wall over a doorway stands as far out as the drawn wall beside it and has its paint (`besideDoor` in `walk/indoorFloor.ts`).

#### Windows and openings between rooms

The visitor's drawings have no windows in the walls between rooms: there the wall is solid, or there is
no wall at all. `room-windows.json` has them, in metres on the plan (`x` east, `z` south) and above the floor. The walk
builds each window whole (`walk/roomWindows.ts`). The map and PGMaps Field show it as a strip of glass on top of the cut wall:
`inner_windows.py` draws the strips and `wall_posts.py` calls it, so run that script after changing a window. A window that
starts more than 0.6 m up is over the cut and is not on the map. The same work added the walls that were missing to
`plan-fixes.json`.

- `floors` lists the windows of each floor: both ends, a style, and how far from the first end each post stands. The
  places are the building plan's, except about 20 that were measured in photographs. The plan's narrow window beside
  Over the Edge (06-350) is left out: photographs of December 2026 have plain blue wall and a pinboard there.
- `styles` says how a window looks: `low`, `high`, its frame, the heights of its `rails`, and its `panels` (solid
  boards). A style without a `frame` is an opening with no glass, such as the café's front. `recess` is one with a back wall in `hallways-06`: the two on
  Floor 3 of Building 06. The map still has a flat wall there. `glazed` is an opening whose glass is
  in `indoor-halls.json`, such as the south end of the Student Street; the map shows that as a window too.
- `lids` has what the visitor draws as walls but which ends lower: the two curved rooms by the atrium on Floor 2, with a ceiling of
  their own, room 07-217, and three tables by the study bay on Floor 1 (`table`). A table is drawn whole from its triangles, in place of the
  visitor's pieces. With `base`, the outline of its foot, it gets a thin top and the foot stands back under it.
  With `open` nothing lies on the walls, and one looks down over them: the coffee shop of Building 10 (2.45 m) and the steel frame of the lift
  in its atrium. Such walls end level, and get no ceiling.

**Heights.** The plan has none. `timber` and `pale`, the styles of nearly all windows, go from 0.1 to 2.1 m with a rail at 0.9 m:
that is assumed from the few that photographs show. So are the ceiling of the curved rooms (3.0 m), the
third table by the study bay (0.95 m; photographs have the other two at 0.72 m), and a post in the middle of a window wider than 1.9 m. The other styles were measured in photographs.

**How the wall opens.** A window cuts every wall within 0.45 m that runs up to 10 degrees off it, because some walls are
drawn twice, a few degrees apart (`loose` in `walk/indoorShell.ts`). An outside window cuts only walls parallel to it. A window
also cuts the thin posts that a drawing has in its line, because it has posts of its own.

**Not drawn:** windows of the plan on outside walls (those are in `plan-windows.json`). The folding screen (-56, 120) and the
sliding door (-23, 130) of Building 06 have their places from the plan. Their heights are assumed, and the door is drawn half open,
as on the plan.

The wall south of the Basement's east lobby in 09 has no opening. The walking path to 09-106 and 09-107 went through
it, and now goes round its west end (`wallEnd` in `lowerFloors.ts`).

**Shut doors.** `"door": true` on a part of `indoor-halls.json` draws a door shut, and the walk lets one go through it. The
doors of the Canfor Theatre have it.

**The Bookstore's gate.** `b7-bookshop-gate` in `indoor-halls.json` is the folding gate across the shop ([folding-gate.md](folding-gate.md)).
It is the only thing on the map's floors that moves. **Bookstore gate** has three choices: **By its hours** (at first), **Open** and **Closed**. On the map
it is in the Basemap menu on Floor 1 with Real materials, and the walk has it under **View**. Both remember the same choice
(`state/gates.ts`). In the walk a button opens or closes it for who stands by it, as does a click on it, and a shut one
stops them. A photo beside the model has its own choice under **Model view**: by its hours means those of the minute when the photo was taken. A photo
without a time, the live view and PGMaps Field have it open.

Three photographs of a morning before the shop opens show it shut, and two of its hours show it open. The ceiling track and the pocket behind
the timber post are the building plan's. The 26 panels are counted from the photographs; the 3 seconds that it takes are made up.

**The Canfor Theatre (06-213).** Its rows were flat arcs of the drawing. Five halls of `indoor-halls.json` make it a room:
the walls round the stage (`canfor-theatre`), the wall behind the back row (`back-`), the aisles with their half steps and
railings (`steps-`), the roof (`roof-`, `walkOnly`, as it would hide the floor on the map) and the seats (`seats-`, with
`tablets-` and `desks-` for their tables put away and open). `shows` says with which of `Theatre` each is
there: `flat`, `steps`, `seats` or `tablets`. On the map **Lecture theatres** is in the Basemap menu, and in the Directions panel
on a floor with a theatre: **Flat**, **Steps** or **Seats**, with **Open all tables**. The seats need Real materials, so without
them the map shows the steps. It starts with the most that it can show and remembers the choice (`state/theatre.ts`). The walk has
**Show theatre seats** and **Open all tables** under **View**, and a photo beside the model has them under **Model view**. Both
start with the seats.

On the map the walls round the stage and behind the back row stay low (`mapTop`, a height over Floor 1). At their full 9 m they
stood between the viewer and the floor, and its room names showed through them. In the walk they have their full height.

- An `arc` is a block between two arcs round the hall's origin, and a part with `seat` stands on every seat of the hall's
  `seats`. The rows are 1.15 m deep and 0.41 m high, from the plan of the building.
- Each seat has a small table. Put away, it hangs on edge beside the seat; open, it lies in front of the sitter with its
  straight edge to them. It is one table with one size in both, and a test holds that. In the walk a tap on a seat opens or
  puts away its own table only: `Part.ones` names the seat of each triangle, and `tablesShown` (`walk/seats.ts`) picks what
  shows. **Open all tables** changes all of them and forgets the single ones. The map has only that switch. The seats
  themselves do not tip up: in every photograph the empty ones are level.
- The walk's address has the height over the floor for someone in the rows (`Spot.up`), as there are rooms under them.
- `ownWalls`, `hollow` and `outline` take away what the drawing and the closed building have in its place.
- Floors 2 and 3 both have the whole room, so the walk changes between them on the stage and behind the back row
  (`theatre` in `walk/indoorWays.ts`).
- There are 312 seats, counted from a photograph for the middle block and by their width for the others. UNBC says up to 350.
  The colours are those of the newest photograph; the older ones have teal seats.
- No photograph shows the wall west of the projection room, or the floor behind the back row. The webs and
  purlins of the roof, the places of the lamps, the height of the ways out at the back and how a table turns on its arm are
  assumed (`"sure": "low"`).

**Walls behind rooms.** The visitor draws a room as a block as high as its walls, and only the last centimetre of a wall
that such a block touches. Real materials lower the blocks to the floor, so `dressFloor` carries those sides down with
them (`feet`). Without that, one wall side in ten had holes.

**Strips on a wall of the walk.** Four things made thin strips of another colour, and `addFloor` in `walk/indoorFloor.ts` has a rule
for each. Two walls that the drawing has up to 2 cm apart meet in the middle (`welded`): a slit between them shows the back of
the wall's other side. A step between two walls that are not drawn is not drawn either (`isLeftOver`). The end of a wall
beside a window has on each half the colour of its own side (`wallEnds`). And an outside window also cuts a step of up to 10 cm
that it goes past. A deeper step than 2 cm is the drawing's own, and the sun still shows it as a line.

Three rules in the walk come from the same comparison. A wall ends under the steps of a lecture theatre and not between its seats. A
wall goes up to the roof when the edge of a hall's floor lies on it. And `"paint": true` on a `face` in `indoor-halls.json` keeps a
painted wall's colour up to the ceiling.

#### Outside walls under the ground

`buried-walls.json` lists the outside walls that the LiDAR survey puts wholly underground. The
map's terrain is smoother and sags at a deck's edge, where these walls and the ones behind them
showed below Floor 2. The map now draws them without colour, so they still hide what is behind
and the ground shows in their place. After changing the exterior or the ground, write the list
again:

```bash
npx vitest run src/pages/dev-indoor-maps/buriedWalls.test.ts --update
```

#### Room 07-239 under the outdoor stairs

The visitor draws this round room 1 m below the hall and covers it with the
circular outdoor stairs as one solid block. `round_room.py` replaces both on
Floor 1. `wall_posts.py` calls it and the result is part of the same `posts`
patch, so the web map and PGMaps Field show the same room. Field's flat map
leaves out the stage and the bench. The outlines of the room, its walls and its
ramps stay the visitor's own.

The heights came on 22 December 2026 from 70 aligned photographs taken inside 07. All heights are above the hall floor:

- The room's floor is 0.30 m down, good to about 5 cm. The ramp beside the
  stone pier is level for 1.65 m, then falls 0.30 m over 2.8 m. The far ramp
  was only seen from a distance and mirrors it.
- The stage is at 0.15 m. It fills the curved wall from corner to corner, and
  its front is the same curve the other way round, good to about 0.1 m. The
  bench follows the outer wall, 0.5 m deep and 0.45 m above the room's floor,
  with a carpeted back up to 1.3 m.
- The smooth concrete under the stairs is level at 2.1 m below the middle
  landing. From there it slopes down at the angle of the steps and meets the
  outer wall at 1.37 m. South of the walls beside the ramps, over the ramps and
  the hall, it rises the same way to 3.73 m at 5.7 m from the centre, then
  runs nearly level at 4.0 m to the hall's ceiling. That last piece is good to
  about 0.1 m. Only the walk draws it (`walk/roundRoom.ts`).
- The exterior model has the lower steps as whole rings, also in the hall and
  over the ramps. The walk leaves those out indoors.

The original drawing gives the steps, the outer wall and the curved wall by the
stage one centre. The stage and the bench are drawn round it too. The
photographs' own positions are about 0.2 m off the plan each way, so they give
sizes and heights here, not places.

The walk shows more of the room, from photographs of December 2026 (`b7-room-239` and `b7-room-239-stage` in
`indoor-halls.json`): a glass screen in a timber frame between the ramp and the hall, with its head sloping under the
concrete, dark carpet over the room, the ramps and the bench, a boarded stage, handrails, the ring of lamps and the
green pipes. The drawing has the wall between the ramp and the room twice, 0.2 m apart. `clearOfLedge` in
`walk/roundRoom.ts` takes away the strip of hall floor that was left between the two, and the steps of the stairs
outside that hung in the ramp are cleared there like those over the room. The far ramp has the same screen, seen from
a distance only.

The sign on the ramp wall reads 7-239. The public network has no path into the
room, so it can be found and selected but not used for directions. The
free-standing column beside Student Life is drawn too, good to about 0.3 m.
The one in the front wall there is round in the walk
and stays a plain wall on the map.

#### Outdoor stairs on Floor 1

`outdoor_stairs.py` ends three outdoor stairs where the walls of Floor 1 end,
0.61 m up: the round ones over 07-239, those beside the Cashier and those up to
the Library. The steps below that height are whole. The rest is one level face,
and nothing stands over a room. On Floor 2, outside and in the walk outdoors
the stairs are whole.

In the walk on Floor 1, the rooms under the stairs beside the Cashier show only
the undersides of the steps. The exterior's solid blocks and sunk boulders are
cut off there (`clearOfFlights` in `walk/indoorRoofs.ts`). What is really over
those rooms is not measured.

#### Roof heights from photographs

The heights in `photo_roofs.py` were measured on 21 December 2026 from 46
aligned photographs around the Agora court. Each roofline was read at the plan
position of the wall below it. Heights are metres above Floor 1.

| Building         | Model     | Measured  | Photographs   |
| ---------------- | --------- | --------- | ------------- |
| 04               | 13.4      | 19.2      | 11            |
| 05, main roof    | 13.4      | 17.0      | 10            |
| 05, east steps   | 10.4, 7.4 | 13.2, 9.2 | 4, 5          |
| 08               | 13.4      | 18.5      | 5, from 140 m |
| 03               | 13.4      | 17.1      | 2, from 50 m  |
| 10, main roof    | 13.4      | 17.6      | none, LiDAR   |
| 10, upper blocks | 17.0      | 22.15     | none, LiDAR   |

Upper blocks, skylights and atrium glazing rise with the roof beneath them.
The window rows of 04 and 05 are evenly spaced from the deck to the roof, so
each opening moves with its storey and keeps its height above the floor, except
the [windows measured in photographs](#walls-and-windows-from-the-floor-plan-drawing). The
same spacing is assumed for 03, 08 and 10.

The Dining Hall has four sloping facets around the stone tower. Their corners
are triangulated from the photographs and their edges follow the slab outline.
The far end of the fourth eave is out of sight and continues at the rise of
its neighbours. Eaves overhang the walls by about 2 m and are not drawn.

For the photographed roofs LiDAR was an outside check only. The median
difference fell from 5.4 to 0.4 m on 04, 3.5 to 0.1 m on 05, 4.9 to 0.2 m on
08, 3.3 to 0.4 m on 03 and 0.9 to 0.1 m on the Dining Hall. The same check
put 10 about 4 to 5 m too low and 06 about 1.5 m too low.

No photograph shows 10, so its two heights are the LiDAR medians over the
model's own footprint. That took the median difference from 5.1 to 0.1 m. The
shapes above its main roof come from the next section.

Floor elevations, routes and cutaways keep the 3 m storeys. A raised wall has
its own shade so the cutaways do not draw it.

##### Roof shapes from LiDAR

`lidar_roofs.py` draws the roofs that the Revit model has flat, too low or not
at all. The public LidarBC survey of 13 July 2024 has about 16 points per
square metre here. Each outline and height is a constant in the script. Heights
are metres above Floor 1.

| Building                              | Before                           | Now                                                  |
| ------------------------------------- | -------------------------------- | ---------------------------------------------------- |
| 10, centre                            | flat 17.6                        | a V, 20.3 in the valley to 22.1                      |
| 10, upper roofs                       | flat 22.15                       | curved, 22.2 at the crown to about 19.4              |
| 10, stair towers                      | 17.6 or 22.15                    | 18.3 at the north, 20.4 at the south-west            |
| 08, penthouse                         | 22.1, wrong outline at the north | 21.9, stair block 21.15, south end 21.25             |
| 04                                    | small skylights to 20.4          | penthouse 22.65, round hall 20.4, glazed screen 22.5 |
| 04, north-west block and bridge to 08 | 10.4                             | 14.2 and 12.55                                       |
| 05, atrium                            | pitched glass to 19.5            | vault, 17.5 at the eaves to 20.6                     |
| 03, atrium and plant room             | glass to 19.4, none              | ridge at 21.45, 21.6                                 |
| 09                                    | flat 7.4                         | north wing 6.25, waved middle roof 7.9 to 11.8       |
| 10 to 08 link                         | 7.4                              | 9.35                                                 |
| 06                                    | 12.3, theatre to 13.85           | 13.85, theatre 14.7 to 15.2                          |
| Dining Hall, fourth facet             | stops at the hall                | runs 4 m on over the flat roof                       |

It also adds the east porch and south sunshade of 09, the canopy of the link
and both entrance canopies of 10, which are open beams. Street panoramas show
the same canopies.

The walls and slabs up to each old roof stay, so the cutaways keep their
shape. The Floor 4 cutaway of 06 has its own copy of the roof at the model's
height. The middle roof of 09 crosses the Floor 4 cut, so a level lid closes it
there. Window rows do not move. Two rows on the north wing of 09 reach 6.78 m,
above its new roof, until `plan_windows.py` lowers them. Run these after
changing a roof, starting from the exterior as it was before this step:

```bash
python3 scripts/indoor-maps/lidar_roofs.py
python3 scripts/indoor-maps/plan_windows.py
python3 scripts/indoor-maps/wall_storeys.py
```

`prepare-exterior.py` runs the first two itself.

The slopes of the Forestry Laboratory in `prepare-lab.py` are from the same
survey's 1 m surface: the greenhouse climbs from 4.05 to 7.45 m to a strip at
8.45 m, and the lab roof falls from 7.1 to 4.7 m, above its lower floor.

Left as they are: the offices of the laboratory, flat at the City's height,
the main roofs of 03 and 04, about 0.4 m under the edges
measured in photographs, the curved hall roof of 07, the sloping east wing of
05, the drum west of 09, eaves, ducts and the sunshade frames on 10.

The closed buildings change wall colour at the floors the windows stand on, not
every 3 m, so a row of windows sits in one band. `wall-storeys.json` holds each
block's outline and real floors, and `storeyWalls` in `exteriorShell.ts` colours
the walls by it when the page loads. The drawing itself is not changed, because the
cutaways need its bands. 06 has its upper floor at 9.1 m in the model itself.
A wall cut there keeps the middle and the height of the whole wall (`walls`), and its
building, finish and cuts go by those, so its pieces never get two finishes. The
storeys were drawn a few centimetres off each other: `wallLedges` gives the tops of
those steps, under 0.35 m wide, the colour of the wall instead of the roof's. An
`area` in `building-materials.json` must be convex, or some faces are left out.
`BEYOND` in `wall_storeys.py` adds what stands out past a block's model, such as the curved front of 06 on Floor 3; without it
the walk takes the windows there for the storey below and hangs them 1.5 m too low. Write the file again after changing the
exterior or a measured roof:

```bash
python3 scripts/indoor-maps/wall_storeys.py
```

Floor 1 of 08 and 10 is 1 m above the rest of the campus's (`RAISED_FLOOR`), but the exterior is cut at one height
for every building. `raised-walls.json` lists the outside walls under those two, and Floor 1 draws them for that
metre, so no gap shows under the floor. The terrain still hides them where the ground is higher. They are drawn after
the exterior, whose slab at the cut would cover them. A face that ends at the raised floor, such as the side of a stairwell or of
a step down, hangs from it and says nothing about the floor beside a wall: read as a wall of a lower floor, it kept the stair tower of
10, the south end of 08 and the walls of the lecture theatres off the list. Write the file
again after changing the exterior or Floor 1:

```bash
npx vitest run src/pages/dev-indoor-maps/raisedWalls.test.ts --update
```

#### Lamp posts and the fire circle

The Revit model has no lamp posts and no fire circle. `courtyard.ts` holds nine lamps and the
circle beside the Library entrance, and builds their shapes. The positions came from the same 46
matched photographs as the roofs. Each lamp's foot and globe were marked in every photograph that
shows it (3 to 11 of them) and solved together:

- Seven lamps repeat to about 0.2 m. The one by the ring road, seen from one side, is good to about
  0.4 m, and the one across the road to about 0.7 m, using the height of the others.
- The lamps are 5.6 m tall. The photographs gave 4.8 m, read from the top of the snow. Summer street photos of
  the same lamps give 5.4 to 5.9 m.
- The fire circle was fitted to five photographs from two sides. Its middle is good to about 0.5 m
  and the benches' 2.0 m and 2.4 m radii to about 0.2 m. Snow hid the bottom of the benches and the
  pit, so the 0.45 m and 0.35 m heights are partly assumed.

Photos whose cameras were fitted to the buildings show the seven lamps of the court and the fire circle about 0.9 m
further north-east. Do not move them for it: the buildings are drawn 0.5 to 0.9 m north-east of the survey, and the lamps are where the
survey has them.

The lights elsewhere on campus are in **Street lights, stairs and ramps**.

Each piece stands on the terrain the map has loaded and moves with it as finer tiles arrive. Until
then it stands at the surveyed height in `standing-grounds.json`. The layer comes after the shell, whose terrain replacement would otherwise draw a wall over a lamp in
front of it. A floor clears the depth and paints over everything before it, so `floorMesh` draws the
same pieces again at the end of its own pass. PGMaps Field draws buildings as plain blocks and does
not have these pieces.

#### Street lights, stairs, ramps and shelters

`outdoor-pieces.json` has 176 lights, 19 flights of outdoor steps, two ramps, three shelters, four buildings of the
new botanical garden, and the pavilion, arbour, sculpture and two bridges of the older one. `outdoorPieces.ts` builds
them, with those of the older garden in `gardenPieces.ts`. They were found and placed by eye from street-level and campus photographs taken from several spots, then
moved 0.6 m east and 0.8 m north, which is how far those photographs sit from this map. No photograph is kept.
In December 2026 most lamps were set on the survey's points or on the foot of their pole in the aerial photo of 2026.

- Most lights are good to about 0.5 m. Some twenty under trees or without a clear pole in the survey are good to 1 to 2 m. Each has a kind, and sizes belong to the kind: 10 to 11 m on the roads and in
  the lots, 12.6 m in Lot C (`tall`, `tallDouble`), 18 m for the masts over Lots A and B, 3.6 m on the residence paths, 5.6 m for the courtyard's lantern.
- The number of steps in a flight was counted, and 0.15 m a step is assumed. A step's width and depth were not
  measured. The Library's east steps are lined up with door 05-180; the real ones are about 1.3 m further south.
- Every flight lies in its walk, and its foot and head touch pavement or a building; `outdoorSteps.test.ts` checks it.
  Where the ground climbs nearly as much as the steps do, the top step is at most 0.15 m over it. The upper flight west
  of Building 10 has 23 steps, as in the photo. Those by
  the garden's pavilion are 5, as its deck is drawn low.
- The steps south of Building 03 have a `landing` between two flights. Their place, their 2.9 m climb and the landing
  were read off the survey's points: 1.55 m up over 2.7 m, 1.7 m level, then 1.35 m up. The 19 steps are that climb at
  0.15 m each and were not counted.
- The bus shelter stands where the aerial photo has it, with roof heights from the survey. Its roof is twisted, so
  opposite corners are the high ones. The walls follow photos and street views: clear panes in timber frames on the
  front (west) and both ends, boards with gaps above them, and a solid back with light panels and a bench inside. The
  doorways are in the south end beside the front, and at the north end of the front. Each has a glazed screen 1.4 m
  inside. Clear panes are drawn as their frames only. The outside of the back was not seen in any photo.
- Both bike shelters are the same model: two bays of 2.8 m, each a smoked curved roof on green steel, 1.2 m apart and
  open on one side. The one by Building 08 was placed from the front posts in three street photos, the one south of
  McCaffray Hall from the aerial photo. That one also has green lockers between its bays (1.25 m high, by eye).
- The botanical garden's entry pavilion, shed, eight-sided gazebo and compost garden office are among the `shelters`.
  Their outlines are from the aerial photo. The gazebo's eave (2.35 m) and peak (3.3 m) and the pavilion's roof, 4.7 m on
  the west and 3.9 m on the east, are from the survey of July 2024. The shed (2.6 m) and the office (3.5 m) are newer than
  the survey: their heights are judged from their shadows. The pavilion's posts, deck and railings, and its lower roof on
  the north (about 3.1 m), are judged by eye. The five steps `cabin`, first placed from the street, now meet its deck.
- The older garden, between Lots A and B, has the Irving K. Barber Bridge (`barber-bridge`): 19.5 m from bank to bank by
  the aerial photo, its middle 1.05 m over its ends by the survey. The posts, rails and beams follow photographs and are
  judged by eye. The short bridge by the waterfall pond has its place and length from the aerial photo; its rise (0.25 m)
  and rail (0.85 m) are estimates.
- The Rotary Pavilion's roof is 8.7 by 9.7 m from the aerial photo of 2026, set where the survey has it, as a roof leans in an
  aerial photo. From the survey the roof is 5.4 m up on the west, 5.2 m where it is lowest and 6.4 m on the east, and the
  two columns go through it to 10.2 m. The columns are good to about 0.5 m; the braces, beams and rods are by eye.
- The arbour over the brick walk and the sculpture behind it were measured in photographs in January 2027: stone piers of 0.73 m, posts 1.1 m off the
  middle and beams that bend from 2.76 m down to 2.57 m, and a pedestal of 1.15 m with the top of the sculpture at 2.75 m. Only its rough shape is drawn.
- `campus-gardens.json` has the low things of the gardens: see "What the gardens hold".
- `outdoor-seats.json` has fourteen benches and eight tables, and `benches.ts` builds them. One bench carries advertising
  by the bus shelter. Another, of dark slats, is at the east end of the terrace by the Dining Hall with its back to
  Campus Ring Road. Most of the wooden ones are in the older botanical garden. The way those not seen in a photograph face is judged
  from the walk beside them. Three tables are concrete with a bench on each long side, and five are round metal ones with
  four seats fixed to them. Places and directions are from the aerial photo, good to about 0.3 m, and the kinds from
  photos taken nearby. No photo is kept. Sizes belong to the kind and are judged by eye, to about 0.1 m.
- Three of those tables are less sure. The ones on the terrace by the Dining Hall and on the lawn north of the Sport Centre
  show only in the aerial photo, and the most easterly of the three on the plaza overlaps another in the photos. The round
  tables are not all fixed: one on the plaza stood elsewhere in July 2024. The terrace is part of the building's model, so its
  table and bench have a `deck` height in place of the ground's, and are left out while a floor is open.
- The five **flagpoles** are marks of the kind `flagpole` in `campus-marks.json`, not in `outdoor-pieces.json`, so that the
  Places editor can add, move and remove one and choose its `flag`, and a search for `flag pole` finds them. `flagPieces.ts` builds
  them in the layer of the signs and fences, but they always show, as the lights do, with no switch and no symbol. Four stand in a row
  on the island of the bus loop, 4.9 m apart, numbered from the west, and one by the north-west corner of Lot A. All the street photos
  were searched. Those of the loop were placed from ten photos each and the one by Lot A from six, then moved to the thin returns of the
  July 2024 survey, 0.1 to 0.2 m away at the loop and 0.4 m at Lot A. They are good to about 0.3 m.
  - The survey's highest return on each is 10.5 to 10.6 m up, and the photos put the tops at 10.5 to 10.8 m. All are drawn 10.7 m
    tall (`POLE_HEIGHT`). How thick they are, the ball, the base and the size of a flag are judged by eye.
  - Flags seen in July 2024: pole 1 had the Canadian flag, drawn as red, white and red without the leaf. The others are plain cloth, as
    their designs were not told for certain. Pole 2 had a pale and dark blue one with some orange, perhaps British Columbia's, drawn blue. Pole 3
    had a dark red one and pole 4 a dark green one, both hanging. The one by Lot A had a rainbow flag with a chevron at the pole. It is plain
    blue: the owner asked for generic flags for now.
  - The pole, ball and flags keep their colours in dark mode (`keptColour`), where the drawing's others turn round: the white of a flag
    would go black.
  - When they were put up is not known. They date from the ground beside them (`groundSince`), as the lights do, which for all five is the
    first year of the slider, the same as the lamp closest to each.
  - Directions never end at one, and no walking path is within 8 m. The courtyards inside the campus cannot be seen from the
    street, so a pole there would be missing.
- A bench dates from the oldest path or lot beside it, as a light does. `since` is for one whose shelter or lot opened later.
- Loose chairs and tables are not drawn. Only about half of the street-level places were looked through, and an aerial
  photo shows nothing under trees or roofs, so a bench may be missing.
- The low flight between the main court and the terrace of the Dining Hall is part of `outside/courts.json`.
- The six steps west of Building 08 (`building-08-west`) are from the aerial photo of 2026, and their heights (0.98 m) from the
  survey. The photo of 2023 shows a rail at both sides of the top. The brown rails on both sides are drawn from that and one street-level photograph
  of July 2024. Their length and make are a guess. Rooms of Floor 1 lie under these steps, so an open floor does not draw them (`overRooms`).

None of this enters directions. A ramp here does not show that a way in is step-free.

#### Names and fronts

The names on the canopies of the residences are `face` parts made of strokes. The round front of Building 06 has its own
ground floor windows, and its cuts take the drawing's out. Its door is still the plan's: one pair in the middle, where
photographs show two pairs.

#### What the gardens hold

`campus-gardens.json` has the low things that stand in the two botanical gardens and the community garden, and
`gardenThings.ts` draws them on the map's own ground: walls of blocks, boulders, the timber edge of the Thyme Garden's
bed, the garden society's shed and raised bed, the log frame, and the terrace of the Rotary Pavilion. `sceneryThings` adds
them, so the map and the walk both have them. Each has the first year it is drawn (`since`).
The aerial photos show the society's shed, its fence and its gravel yard from 2018 and the raised bed from 2023.

- Places are from the aerial photo of 2026 and the lidar survey of 2024. Photos gave only colours and counts.
- A wall is a list of runs: both ends, and metres from the ground **that the map draws** at the run's middle to its level
  top. The map's ground is smoothed there, so about two thirds of a real wall shows.
- "Simple" has plain walls. "Real materials" has courses of blocks, the boulders, the boards in the Thyme Garden's bed
  and the river stones by the Rotary Pavilion.
- A boulder's place and size across are measured. Its shape is a drawing ([Rocks](rocks.md)).
- The terrace takes its level from the path west of it. Two round steps of 0.15 m go down on the east side.
- The older garden's north steps are ten treads almost 1 m deep, and two more below the landing.
- The signs are marks of kind `sign` with their own shapes: `welcome`, `round`, `society`, `donors`, `gabled`, `stand`.
  Small print is drawn as lines.

#### The loading bay of Distribution Services

The bay is outside, on the parking side of Building 03. `loading-bay.json` lists its parts as boxes along the
building's wall (metres to the south of the corner at x 74.25, z 116.98, metres out of the wall and metres over Floor
1), and `loadingBay.ts` adds them to the closed building, so they fade and are cut with it. The building's model has
only the canopy's slab and two doors behind it; the rest was missing.

- Two dock doors, the door between them, the ramp's door, the door round the corner and the canopy's south post were
  sighted from three to five street-level places. The sight lines meet within about 0.3 m. The door between the docks
  comes out 0.6 m north of where an old floor plan has it. That plan also has the steps and the south wall.
- The canopy's front edge is not parallel to the building: 2.6 m from the corner's line at the south end and about
  0.5 m at the north. The City's outline has the south end, and a step where the edge really slants.
- Heights were read from the same photographs, to about 0.3 m. The yard is about 1.1 m under the dock's floor there.
  Floor 1 of this map stands higher over the ground, so the steps and the ramp climb 1.6 m here, and the flight has
  eight steps rather than the six or so of the real one.
- Not drawn: the fence and the louvres south of the canopy (not the ones of the Dining Hall's terrace, below), the sign, the lamps and the yellow lines on the ground.
- The floor plan of Floor 1 shows the rooms behind the bay without a dock, and no room there carries the name
  Distribution Services. Nothing indoors was changed, and no directions use the bay.

The steps (`building-03-dock`) and the ramp (`building-03-dock-ramp`) are in `outdoor-pieces.json`.

#### The Dining Hall's terrace and the hill beside it

The building's model has the terrace between the Dining Hall and Building 03 as a plain block, 0.8 m too high and about a
metre from where the survey and the aerial photo have it. `diningTerrace.ts` moves the block's walls (`moved` in
`dining-terrace.json`), brings its deck down (`level`), and adds the louvres and the wall over the door. The steps, the ramp,
the beds, the railings and the tops of the walls are the group `dining-terrace` in `outside/student-services.json`; the
lowered doors and the foot of the glass are `dining-terrace-front`. The walk between the beds ends at a bench
(`outdoor-seats.json`), whose back is what shows from Campus Ring Road. The wall of blocks beside the hill and its railing (`dining-hill-wall` in
`outdoor-pieces.json`, drawn by `hillWall.ts`) stand on their own, so they stay when a floor is open. The grass is
`dining-hill` in `campus-roads.json`.

- The planters, the walk, the bench, the block wall's length and the edge of the grass are from the aerial photo, and the
  railings, the louvres and the looks from street-level photographs, all to about 0.5 m. No photo is kept.
- The south and east walls moved 0.83 m west and 1.44 m south, the short north wall 0.27 m east and 0.93 m south. The west
  end meets Building 03 1.2 m further west. Building 03 and the Dining Hall stay. An open floor shows the terrace as it is now.
- `corner` is the terrace's south-east corner. The rest of the file is in metres east of the east wall and north of that corner,
  but for `moved`, `end`, `vent` and `door`, which are places in the drawing. After moving the corner, measure the planters,
  `gap` and the hill again. Do not carry them along: the planters were right before the walls were.
- The louvres, the vent and the door stand on the walls as before.
- The hill's shape is from the ground points of the survey (LidarBC, credited on the map), a metre apart. Beside the block
  wall, where the survey has few, it is as it is a metre further in.
- The terrace is 3.60 m over Floor 1 and the plaza 4.40. The survey has 3.76 and 4.57, so 0.81 m between them. Everything
  here is drawn 0.17 m under the survey, as the plaza is, and so is the hill at the terrace (`LIFT`), by less further out.
- Five risers of 0.16 m go down from the plaza, 8.5 m wide, with two handrails. Beside Building 03 a ramp goes down the same
  0.80 m in about 12 m. It is up to about 10 % steep at its top by the survey, so it is not routed as step-free.
- The beds' walls, the wall tops and the railings (1 m high) are from the survey, and their looks from photographs.
- The low roof over the north-east doors is 3.03 m, with a railing of its own.
- The outside doors of the Dining Hall are drawn at the terrace, 0.80 m under the floor inside (the north-east one at the low
  roof, 1.37 m under). The drawings have one level inside, 4.40 m. How the inside gets down is not known, so the floor plan
  is unchanged.
- `level` is where the deck is brought down. The group cuts the same areas out of the open floors' own copy, and a test
  holds the two together. `loweredTerrace` makes new triangles, so it goes after what counts them (`hideWalls`).
- `groundGradeBuild.ts` keeps the ground 5 cm under the terrace and 1 m round it (`underTerrace`).
- A test walks down the steps and the ramp, to the bench and to a door, with the same footing as the eye-level walk.
- Not drawn: the shrubs, the two low lights on the low roof, the well round the ribbed box.

#### The lawn west of the Teaching Laboratory

The building's model goes on with the paving of Floor 2 over the lawn, the walk and the steps west of 08: about 323 m², flat, at
4.4 m over Floor 1, with walls down to Floor 1 at its edge. Nothing of it stands there. The survey of July 2024 has open ground at 4.95 m to
6.0 m, and the aerial photos of 2023 and 2026 and street-level photographs of July 2024 show lawn, walks and the steps.
`prepare-exterior.py` means to leave this lawn out, but this part stayed. The ground was also pushed down to 5 cm under it.

`labLawn.ts` takes the paving and its edge off when the exterior is read, and closes the building's walls beside it down to Floor 1.
The ground covers the foot of those walls. The survey has the walk to the door of 08-267 level, about
0.6 m over the drawing's sill, and it is drawn so.

- The walk's paving on Floor 2 south of there, by the walk between 04 and 08, is real and stays at 4.4 m. The survey has it at about 4.9 m.
- The court between 04 and 08 has nothing of the model over it. The glazed walk between the two stands in front of it from the south.

#### Ground shaped to the buildings

The map's 3D ground is a smooth surface that knows nothing of the buildings. It ran up to 0.8 m over or under the
sills, over parts of the terraces, and up to 4 m over the doors under the upper walk, where the survey saw the walk
instead of the ground. `campus-grade.bin` holds the lowest and highest the ground may be in each half
metre round the buildings. `groundGrade.ts` serves the ground tiles (`CAMPUS_DEM`) and moves each height within
those limits, up to zoom 17 so that the edges stay sharp. The paths, the lights and everything else that stands on
the map's ground follow it. If the file does not load, the plain ground is drawn.

`groundGradeBuild.ts` works the limits out from the exterior, the entrances, the outdoor flights and
`campus-ground.bin`:

- the roads and walks as they were measured (see below);
- level with each door's sill for 1.5 m, and with the foot and head of each outdoor flight;
- 5 cm under the terraces, the steps and the windows;
- over the foot of the outside walls;
- under a walk or a roof, the height of the open ground in front, and the same in the loading bay (`yard` in
  `loading-bay.json`). That ground is cleared straight out from each wall, so the wedge at an outer corner, up to the paving beside
  it (`WEDGE`), is cleared too: the roof's edge in the smooth survey stood there as a lump of earth, by the west doors of 08;
- from there a slope of 1:4 up or 1:2.5 down until it meets the survey. Beside a real bank that is steeper, as west of 10, it climbs with it.

The model's other ground-floor doors (the dark green ones) get the same level pad, but not those that open on a
terrace. The court between 04, 05, 08 and 09 is levelled right up to its walls, where the survey has a bank. The corner
of 10 by the terrace is left as surveyed, because the ground really climbs there.

A drop of more than 1.7 m is taken for a retaining wall or another storey and left alone. The yard of Building
03's loading bay is level from the car park to its docks, which stay over it with their steps and ramp.

**Roads and walks.** The survey's ground points of July 2024 show the paving as even: half of them are within 0.8 cm of a smooth
surface, 90 % within 3.3 cm. The map's own ground has steps of 6 cm in it, and the limits for doors, terraces and walls used to
pull walks up and down by 0.6 m and more. So `scripts/indoor-maps/prepare-paving.py` fits one smooth surface to the points on
all roads, parking, walks, plazas, crossings and gravel (`campus-paved.bin`, for the build and the tests only, not for the page). It keeps
real slopes and smooths away what is shorter than about 8 m, on gravel about 5 m. The ground there is exactly that, and the lawn beside
it joins over 1.5 m. A curb's step is spread over a metre or two, as before. Points under a roof or a bridge are missing, so there the
surface goes on from beside them: under the walks round the Agora, and at University Way's bridge, which keeps the map's own ground.
Walks that were traced with a small zigzag of up to 12 cm along a straight edge have that edge straight (39 edges, 552 m); points shared with
a road, a curb or another walk stayed.
The lawn along the porch of Facilities Management is measured the same way (`lawn` in the script): the map's own ground is up to a metre
too low there, which left the porch standing on a plinth above the steps.

**Doors at the ground's height.** The model has Floor 1 about 0.5 m over the measured ground at its doors, and Floor 2 on the
west side about 0.6 m under it. The walk is right, so the closed buildings' doors are drawn on it: `door-heights.json`
has how far each is moved (`lift` in `exteriorDoors.ts`), and the model's own dark green doors that reach down to the ground
(`groundDoors.ts`). A door moves by at most 0.8 m, but for two that are level with the ground in street photos: 09-260 is
2.5 m under the model's sill and 10-B500 1.5 m. A third is a green door of the model itself, at the corner of McCaffray Hall by the bike
shelter (`LOWER_LEAF`): two photos have it on the flat lawn, 1.07 m under the model's sill, where the ground used to rise to it as a
mound. Its head comes down as well (`whole` in `door-heights.json`); the others keep theirs in line with the glass beside it. A door on a terrace of the model stays with the terrace. The floors, the routes and the step-free answers keep
the drawing's heights. 09-270 is also moved along its wall, by 0.9 m, to where street photos show it. 06-215 is the east one of two double doors; the west one is only drawn (`06-round-front`).

The closed buildings' windows, decks and roofs are drawn over the ground, because the map's ground can run through them. Their walls and
the rooms' slabs are not (`rootedWalls` in `exteriorShell.ts`): where the ground is higher than a storey's floor, as at the doors of Floor 2 and
3 on the west side, it hides the wall under the door. While a floor is open, the walls are drawn over the ground too. The slabs
never are: with Floor 1 open, one of 04 lay on the car park as a blue plate.

This is for looks only: slopes, climbs and step-free answers still come from
`campus-ground.bin`. Write the files again after changing the exterior, `labLawn.ts`, an entrance, an outdoor flight or `dining-terrace.json`.
Run it twice if a door moved. After changing `campus-roads.json`, run `prepare-paving.py` first:

```bash
GRADE=write npx vitest run src/pages/dev-indoor-maps/groundGrade.test.ts --update
```

**Under an open floor.** That ground reaches up to the terraces, which is up to 4 m over Floor 1, so with Floor 1 open it stood as green
mounds behind the walls. `campus-floor-ground.bin` holds the highest the ground may be while Floor 1 is open
(`floorGroundBuild.ts`): 0.4 m under the floor, and as high as outside within a metre of the open air, so that nothing changes
there. Ramps count as floor too, and a hole in the floor smaller than 40 m² takes the lowest floor beside it: the ground stood
through the ramps of Buildings 08 and 09 when only level slabs did. The tiles have another address while it is open
(`unbc-ground://open`), and lamps, signs and trees keep the ground of the closed campus. A test checks every room, level floor
and ramp of Floor 1. Write it again after `campus-grade.bin` or Floor 1 change:

```bash
GRADE=write npx vitest run src/pages/dev-indoor-maps/floorGround.test.ts
```

The change of address waits for the end of a zoom or a pan (`openGround` in `groundGrade.ts`), because every tile in view is then
worked out and uploaded again. If the floor closes again within the same move, nothing changes. The camera then keeps its height
until the next move, so that nothing on the screen jumps. A link or a quick zoom can open Floor 1 before any ground is
there: the address then changes at once, and the camera is left to find the ground when it comes. The tiles are worked out in a
worker (`groundTiles.ts`, `groundTiles.worker.ts`), or on the page where a worker has no canvas or stops. The worker sends
the page `campus-floor-ground.bin` before the first tile that needs it, because `standingHeight` can't wait for it.

#### Doors on the closed buildings

The closed buildings have a door at each of the 29 entrances that directions use. `exteriorDoors.ts` finds the
outside wall nearest the entrance's sill and takes the model's own door opening where there is one. The sill of 08-267 is at a stair behind the outside wall, so `outerDoors`
has the place of its door: the model's own, at the end of the walk from the steps. An entrance added to the network gets its door without another step;
`exteriorDoors.test.ts` fails if there is no wall for it. The colour campus map marks the same entrances with green
arrows, and "Campus, with its entrances" names them, the Sport Centre's and the Forestry Laboratory's too.

`facilityDoors.ts` has the other outside doors of those two buildings. Their places are from the campus drawing. What
they look like is from the street and campus photos; the buildings' web pages name no door but the main one. Directions
still use one door of each: 14-200, and the glass front door of the laboratory at the head of the steps from Ring Road.
Someone walking can go in by the doors that look public, and only leave by an exit (`exit`). Whether each is open to the
public has not been checked on site.

| Door                                    | Seen in photos                                                  | In the walk |
| --------------------------------------- | --------------------------------------------------------------- | ----------- |
| Sport Centre, south end of the lobby    | Partly: the twin of the main entrance, two pairs of glass doors | In and out  |
| Sport Centre, offices                   | A glass leaf with glass at both sides, under the canopy         | In and out  |
| Sport Centre, clinic, south-east corner | Only its roof and walk; a pair in the drawing                   | In and out  |
| Sport Centre, clinic, south-west corner | A glass door, level with the forecourt                          | In and out  |
| Sport Centre, training room             | A plain pair                                                    | Out         |
| Sport Centre, terrace, two              | A narrow glass leaf with a pane beside it                       | Out         |
| Sport Centre, west stair                | A glass pair with tall glass over it                            | Out         |
| Sport Centre, field house stair         | Partly                                                          | Out         |
| Sport Centre, gymnasium                 | Two plain pairs side by side                                    | Out         |
| Sport Centre, gymnasium stair           | A plain leaf at the turn of the stair, on higher ground         | Out         |
| Forestry Laboratory, front              | A glass leaf in white with glass round it                       | In and out  |
| Forestry Laboratory, west               | A tan steel leaf with a window, under a ribbed canopy           | In and out  |
| Forestry Laboratory, yard               | No                                                              | Out         |

The field house's north wall has four more pairs, seen from inside, and the rear wing five doors that are only in the
drawing. They are left out. The Lower level is probably some 0.35 m higher than here (763.25 m rather than 762.92 m): the
ground at its doors is 0.38 m over their sills, and at Main's within 0.13 m.

`prepare-sport.py` gives every outside wall one line (`straight` in `facility_mesh.py`): the drawing's steps of up to
30 cm at posts and doors joined the outer line, and cut corners became corners. The windows, canopies and roof rooms in
`outside/research-sport.json` are on those lines, so move them when the outline changes.

`doorShapes.ts` draws each door as a group of `outside.ts`, so it is cut, coloured and faded with its building. It
takes the model's own door out and puts leaves, a frame and handles there, with the glass beside and over them. In
the drawing's colours they lie flat on the wall, in the same colours as the model's other doors. In real materials
they stand 16 cm in the wall, with a thin sill. 09-260 and 10-B500 lie flat there too, as the drawing has no real wall
that far down. There is no roof, step or sign: canopies, porches and steps that are really there are in `outside/`.
Directions mark their own end, and the colour campus map has its arrows.

`door-looks.json` has one line for each entrance:

- `leaves` and `wide`: how many leaves, and the width of one.
- `shift`: how far the middle of the leaves is to the right of where directions go in, as seen from outside.
- `sides` and `over`: glass to the left, to the right and above that the model has not got.
- `meets`: the height over the model's floor where the glass above starts. The door stands on the real ground
  (`door-heights.json`), and glass fills what is between.
- `out`: how far in front of the drawing's wall the door is, where `outside/` puts another wall there. It lies flat on
  that wall.
- `solid`: the material of leaves that are not glass. They get a window in the upper half.
- `frame` and `glass`: their materials, if not the pale frame and the green glass.
- `handle`: the side of a single leaf's handle, if not the right.
- `seen`: whether a photograph shows the door.

An entrance without a line gets plain glass doors, and `exteriorDoors.test.ts` asks for its line. What the
photographs show:

- **Seen** (`yes`): 03-1052, 04-201, 04-260, 04-S202, 05-165, 05-180, 05-200, 08-260, 06-215, 06-388, 07-100, 07-201, both doors of 07-217, 07-276 (the north one of two alike), 07-302, 08-156, 10-1300,
  10-1314, 10-B500 and 11-1. All are glass in a pale frame, most with a rail across the middle, but for two: 10-B500 has two
  white doors with a small window each, and 11-1 one tan door with a window. 06-215, 06-388 and 10-B500 were seen
  from one place only, far away, and 07-100 in an older photograph from above.
- **Seen in part** (`partly`): 03-1101 (a dark, narrow door between the windows, far away: its frame's colour is a
  guess), 06-201 (the canopy, hardly the door), 09-260 (glass under a
  small porch, half behind a tree), 09-270 (dark glass with a band over it) and 14-2 (pale-framed glass behind a
  pillar). The number of leaves is a guess at each.
- **Not seen** (`no`): 04-238, 05-185, 08-217, 08-267 and 09-201. They have plain glass doors
  as wide as the model's opening, or up to 1.9 m where it has none, in the frame of their building.
- 03-1052 is in the porch's glass wall, 1.9 m in front of the drawing's door (`out`). 04-S202 has its sill 0.465 m over the
  drawing's floor (`up`), as the drawing has no steps there. 04-260 and 08-260 stand 0.43 m and 0.5 m up in the same way,
  on the upper plaza.

#### Buildings from outside

The map opens to the floors from zoom 16.8. **Buildings from outside** in the floor menu keeps the walls and roofs on however
close the map is, and a building's number then flies to that building instead of going in. A room, a floor or
directions end it. `?view=outside` opens it, and `&building=10` at one building. It is the `outside` aim in `CityMap.tsx`.

#### Labels on the map

**Labels on the map** in the panel has a switch for each kind of label: buildings, rooms, washrooms, parking with the bus
and bikes, and other places. `labelGroupOf` in `campusMarks.ts` says which kind an outdoor place or a mark on a floor belongs
to. A room's own label goes by its rank. The browser remembers what is off (`state/mapLabels.ts`). A place that is chosen, or
safety points that were asked for, show whatever is off, and so do lifts. The editors show every label.

Labels outdoors never cover each other. Buildings come first: `placeNumbers` puts a number at its building and the name
to a side with room for it, and `numberBoxes` tells the marks what the two cover (`LabelRoom`). `layMarks` in `markLayout.ts`
then places the chosen mark, and after it the others by `markOrder`:

- A pin that a building's label would cover stands up to 16 px aside, the chosen one up to 48 px. With no room there it
  waits until the map comes closer. The chosen one always shows.
- Names come after all the pins. A name goes to the other side of its pin, or hides.
- A place that is new needs 4 px more room than one already shown, so nothing blinks while the map moves.
- On an open floor the chosen room's label counts as a building's, and the names of the other rooms hide under a pin outdoors.

#### The outside of the buildings, part by part

The prepared drawings have the walls, floors and surveyed roofs. What they lack is in the files of `outside/`: buildings
that no drawing has, upper parts, roof edges, canopies, frames, columns, big windows and rails. `outside.ts` says what a file can hold and
turns it into triangles, and `outsideGroups.ts` lists the files. Nobody has to prepare a drawing again to change one.

- A **group** is a building or one part of it, with axes of its own on the plan: `t` along it, `u` to the left of that and `h` metres above
  Floor 1. `on` names the drawing it belongs to, or `site` for a building with none. Those get a layer of their own, and
  `footprints` hides the basemap's flat shapes under them.
- A **part** is a beam, box, block, wall, flat face, row of panes, turned shape or rail. Each has a `look` for the Simple map and a
  `material` for Real materials.
- A **cut** takes out what the drawing has inside a volume, so that a truer shape can stand there.
- `only` puts a part or a cut in one of the two looks. **Simple stays simple:** it gets the right masses, heights, roofs, big canopies and
  main windows. Bars, brackets, pipes and small rails are `"only": "real"`.
- `ground` marks what stands on the ground: the ground covers its foot, so it starts below. Everything else shows even where the map's smooth
  ground is a little higher.
- `source` and `sure` say what a part rests on. Street photos and the survey were measured from, and nothing of them is in the files.
- Only the closed buildings have these parts. The floors and their cutaways keep the drawing as it is.

**What is only out for part of the year** (`outside/seasons.json`): a group with `months`, the first and the last one. The flower baskets along
the Library front hang from June to October: they are in a photograph of October 2024 and gone in those of December. The photo map shows them by the
photo's own date (`monthOf`), and not at all beside a photo without one; the walk by the date of its light, the map by today's. They have
no cuts and stand on `site`. `outsideOf` leaves them out, so nothing is measured on them.

**The residences and the childcare centre** (`outside/residences.json`) have no drawing. Their roofs were measured in the survey of July 2024
and their windows, siding and porches in street photos. In metres above Floor 1 (760.9 m), Residence 1 has its ridge at 26.0 and its eaves at
22.25, Residence 2 at 33.15 and 29.4, and the childcare centre at 18.4 and 16.0. The survey has nothing on the walls, so they stand 0.7 m
inside the roof's edge. No photo shows the uphill side of Residence 2: its bays are from the survey and its windows are taken to be like the
other side's. Most end walls are behind trees and are plain. The outlines of 16, 17 and 18 in `campus-site.json` were set on the same survey in
December 2026; those of 16 and 18 had been about 7 m off.

**The Agora, Winter Garden, Dining Hall and the Library's south side** (`outside/student-services.json`) were measured in the same survey and
in street photos. The heights are in metres above Floor 1.

- The two pyramids have a square foot of 3.64 m and rise to a level ridge 1.64 m long at 9.95, 0.52 m off their middle, under a folded metal
  cap from 9.46. The glass starts at 4.95 on a sloped stone plinth. Five photographs solved together give that. The drawing's low tents are cut out.
  The red pipes beside them are drawn as in photographs of 2026, bent over. An older photograph has them another way.
- Dining Hall tower: roof 15.4, vent 16.8, radius 3.0. Its balcony is at 12.3, set by eye in the photos; the survey says about 13.2. The four
  stepped roofs are at about 12.1, 9.6, 7.7 and 5.9 beside the tower.
- Winter Garden: ridge 11.2, eave 8.4, skylight 11.6, flues 14.2. Glazed walk to the Library: 6.95 at its west eave, rising to about 9.5.
- Library: east wing's eave 2.95 and ridge 5.65; the arch over the court entrance 20.6.
- The court's deck is really at 4.6. It stays at the drawing's 4.4 so that the two meet.
- Only the survey shows the west side of the glazed walk and of the Winter Garden. Still missing: two of the patio's eight or so small trees, the baskets under the Winter Garden's canopy, the lights in the stairs' risers, and loose tables and chairs.

**The lower court and the north court** (`outside/courts.json`), from the same survey and photographs:

- The deck round the lower court ends in a kerb, and the railing stands on it. Outside the kerb are sloping slats and an outer
  concrete beam, about 1.4 m in all. The deck is drawn at 4.40 m and the survey has it at 4.57, so a height over the deck is
  the survey's less 0.17.
- The north stair, the stair by the Library, the walls of the round steps and the stair beside the low building by the north
  court replace the drawing's own. Floor 1 still shows the drawing's stairs.
- The stairs outside have the colour `wall-pale` in Simple, as the deck's colour hid the steps.
- The railing on the south side goes on under the slatted frame to the tower of the Dining Hall. Few survey points show it there.
- The drawing's railings round the north court followed room walls. Only three sides have one; the rest is roof.
- Not sure: the handrails on the north stair and the round steps, the planter on the terrace, the wall materials of the low
  building by the north court, and the stair beside it.

**What photographs of July 2024 and later added**

- Round stair of the Agora (`07-great-stair`): 34 risers up to the deck, each a `round` with an `arc` (`[from, to]`, part of a turn). The arcades' bays, the west doors and the terrace front follow photographs.
- `05-deck-lawns`: the lawn and two grass mounds on the upper court. The mounds' outlines come from the survey; the model's deck is about 0.17 m lower than the survey's, so they are as high over the deck as measured.
- `05-north-garden`: 94 paving stones, cobbles, a stone bench and a drain in the north court. Its beds and patio are `north-court-beds` and `north-court-patio` in `campus-roads.json`. The far sides of the beds are under trees in every photograph and are closed plainly.
- `04-south-east-entrance`: landing, three risers, ramp, rails and planting bed at 04-S202. The drawing has no steps there, so `door-looks.json` has `up` (metres over the drawing's floor) for that door.
- `07-lawn-beds`: three round beds on the lawn, 2.04 m across, placed and sized from the aerial photo and 0.28 m over the grass. Photos taken near them
  show them up to 0.9 m to one side: the cameras follow the buildings, which are drawn north-east of the survey. `05-patio`: square concrete planters and a litter bin; its trees are in `campus-trees.json` only.
- South tip of the glazed walk: an open timber lattice, finer in Real materials.
- `07-north-stair`: 17 boulders on the steps and 45 on the walls beside them, each as wide and as high as in a photograph of the stair
  ([Rocks](rocks.md)). The blocks they lie on follow it too.
- Only in Real materials: baskets, lamps on the piers, bollard lights, litter bins, paving stones, cobbles, the boulders on the walls of the north stair, the strips of block and the letters on the Library's front.
- Three sign shapes: `wall-map`, `wall-board`, `rail-board`.
- `groundGradeBuild.ts` lowers the ground under the round stair and under the Library's low roofs (`lower`), where it stood through them.
- A walk up to 0.4 m and a lawn up to 0.8 m over a deck come down under it within one cell of its edge (`FLUSH`), and all ground within three cells
  inside the walls beside it (`WALL_CELLS`). Drawn evenly from cell to cell, it hid the deck's edge and the wall feet in teeth of grass.
- `noSpikes` in `groundGradeBuild.ts` takes away ground that stands up as a thin spike under the edge of a raised walk.
- Under a raised walk the survey saw the walk. The build lowers the ground there, and `layPaving` starts from that lowered ground too, and the
  decks drawn in `outside/` count as cover like the model's own. Without these, grass stood 1 m up by the doors at the Winter Garden's terrace and
  2 m up in the bike shelter at the Library's corner.
- The court's paving in `campus-roads.json` ends short of the wall of that terrace and of the shelter's walls. `courts.json` has the rest
  ("Paving up to the wall", "Paving in the bike shelter"), a little over the measured paving beside it.
- The bike shelter at the Library's corner: windows beside the doors, block behind, and split stone on a concrete beam over the opening. The place
  of the windows is good to about 0.3 m.
- Where paving ends at a wall, the ground inside the wall and under a deck over it is no higher than the paving for the first 1.5 m
  (the last step of `buildGrade`). A terrace over the rooms had put 5 m of ground right behind the Winter Garden's doors.
- The survey saw no ground under the canopy of the loading docks, so `campus-paved.bin` only guesses there. The yard's own level is used.

**Weller Library.** The west front has its own group (`05-west`): block end walls, the recessed glass between them, the
porch roof and the round roof edge. The long roof strips follow the curve (`05-vault`).
The north end has a recess with glass from the ground to the curved roof, 7.9 m wide (`05-north-glass`), measured in photographs of the north court.
Its group cuts the drawing's three rows of windows there.
The library's hall had glass doors on Floor 1. Photographs of December 2026 show an open front with a carpet, so none are drawn.
`05-walls` has the outside walls: it cuts the drawing's stepped pieces and puts straight walls in their place. The pink
panels are only on the top floor's east front and its corners, and the edges from 5 to 16.9 m are block.

A cut whose border lies on a drawn wall or window leaves a strip of it standing, so let it go a few centimetres past.
Where one opens the side of a terrace over a low roof, close it with a face from the roof up to the deck.
A cut without `of` also cuts walls and windows: to take away old floor plates, name `roof`, `deck`, `edge` and `slope`.
Where a lower roof meets a hipped roof, carry it on to where the hip's ridge starts, or its open end shows.

**Dining Hall.** `dining-glass` is the glass hall: white posts, panes and bars, stone piers and the stepped roofs. Only the
outer face of a pier leans. The tall roof north of the tower reaches as far as the province's survey from the air (2024) has it, good to 0.03 m:
it hung too far out before. Three photos from two sides fit it within 9 cm. The corners of the four roofs come from four to six photographs each and agree to 0.1 m; the east
corners of the lowest roof are partly assumed. Their edge is dark metal over dark timber. `dining-tower` is the round tower
with its glass room, a thin balcony on brackets and its rail. It stands where the
floor plan has it, which the sides of the shaft in photos from four places confirm. `dining-hall-wall` is the low
wing: a white-framed window wall with few piers on the north and east. The blue door beside the glass is a plain door
without a label.

**Building 04, court side.** Each pier south of the stair tower is in two depths (`04-east-court`): the whole pier 0.3 m out
from the wall, and before it a lower half 1 m wide, to 8.4 m, with a sloping concrete cap up to 10.2 m, a concrete foot and a
lamp. The drawing has the whole pier as far out as its lower half. The wide windows have two posts near the middle and one level bar.
South of the stair tower they reach from pier to pier; north of it no photo shows their ends, so 0.2 m of wall is left there.

**Building 03.** The upright glass of the atrium starts at 13.0 m and stands between two plain block walls. The porch
at 03-1052 has a glass wall with two pairs of doors; the way in is the pair nearest the plaza, 1.9 m in front of the
drawing's wall. The north end of the low west wing stands 1.8 m further west than on the floor plan. Two louvres and two
wall lamps are by the loading bay.

**Building 04.** On the court side the round tower has tall windows and windows above them. North of it is one
straight, high concrete wall from end to end, with a long glass roof on its south side. The glass over the door is level
with the wall under it. Two bent red pipes stand in front of 04-260, beside a landing with steps and a curved ramp. (What was drawn as two columns
with a timber cap was these pipes, misread.) The rails there and at the south-east entrance are dark bronze. The south end is a sharp glass corner over the full height.

Its east side, along the walk to the glass link (`04-east-court`), was drawn again in December 2026 from ten photographs of the walk laid flat on the wall.
There is one wide window between each two piers on the lower and the middle floor, and one band of glass on the top floor that runs over the
piers, which end under it. It was drawn with separate narrow windows, with four piers up to the roof, and with a plain front over the two bays by
the light well. The windows' ends are good to 0.3 m. Assumed: how many bars a window has, and the band's in the bays that no photograph
shows from near by.

**Building 09.** The upper corner windows of the north wing run right to the corner, as four photos show. The north wing (`health-north`) has, on each floor, a narrow strip of windows over the windows, with
thin ledges between, and a plain band of boards between the floors. The foot is concrete, with timber slats on the east.
The tile block on the north ends under the upper windows. The tall east window has bars and two thin shades.

The east front, on the car park side (`health-porch`, `health-seat-steps`, `health-north`), was measured in December 2026 from six photographs,
solved together on 60 corners of the building that the model already had, to 3 to 6 pixels in 1,000. Two lamp posts seen in five of them, which
were left free, came out within about 1.3 m of the map's. What was drawn before came from street pictures taken far off.

- The porch is a bent roof, 3.8 m wide, timber underneath, on two bent beams that reach through it to almost 8 m before the door. They stand on
  steel tubes on two pairs of leaning posts on concrete feet, 2.62 m apart, with the door in the middle. It was a flat slab, 1.4 m too far south.
- Below the tall glass are five tiers of concrete seats, about 0.4 m each and turned some 26° to the front, and a stair of 14 risers between
  them and the north wing. The glass starts at -0.75; it was drawn from -1.78 with grass against it. The sills of the tower's north window step up
  with the seats.
- The timber slats are the front of a block that stands 1.8 m out from the wall, between two concrete end walls.
- Good to 0.3 m, and to 0.7 m at the north end of the slats. Assumed: that the block is closed on top, the number of risers, the kerb beside
  the stair, and the inner end of the porch roof.
- Not changed: the waved roof's east edge, which the photographs put about 0.8 m further out than LiDAR did, and the two lamps and the walk, which
  lie about a metre off in them. Still missing: the stepped block walls at the north-east corner of Building 10.
- A corner of a part at exactly 0 is taken for the foot of a wall and drawn down into the ground: use 0.01.

**Upper court by the Library** (`outside/courts.json`, `outside/student-services.json`, photos 9439–9600). The upper flight has a grey block wall with a concrete cap on its south side, not a railing (the survey's "railing" was the top of that wall): 1.1 m over the court, from the stone pier to 1.7 m past the top step. Its treads are 0.29 m. Both flights have a steel handrail on brackets on the wall, and lights set in the wall (Real materials only); a level steel guard fills the gap between the pier and the lower wall. Entrance 05-200 stands in a recess: door wall 2.18 m wide between two angled block walls with three-pane windows, a dark timber beam over them, a sloping timber soffit and a band of upright timber slats (`timber-slats`) with a metal cap, which carries the UNBC letters. The glazed walk is 46.0 m long (`t` 8.85 to 54.85 in its group): the sloping glass has laser points from 8.8 to 54.95. Its east side was measured by fitting four photographs (9572, 9573, 9574, 9577) together with the survey's roof edge, to about 3 pixels. It has 18 triangles of dark ribbed metal, one every 2.50 m, that stand on the kerb with their point 0.44 of the way north, so both sides lean; the glass hangs between them. The wall leans in more towards the ends. White boards lie between the glass and the dark roof edge. The lawn, the cobbles and the concrete band lie on the deck in `05-deck-lawns`. The lawn's north and east edges are not seen in the photos. The court's deck has `grey-pavers`: 10 by 20 cm in herringbone, like the other decks and the ground beside them. `05-east-foot` has the cobble strip along the east wing and the kerbs of the steps to 05-180.

**Entrance 05-165.** One glazed door with a narrow light on its left; the wall round it is block.

Bars, slats, lamps and shades are drawn in _Real materials_ only.

**The upper plaza between Buildings 04, 08 and 07 (`outside/north-plaza.json`)**

North of the four steps the plaza is 0.5 m over the main deck: 4.90 over Floor 1 against 4.40 (LiDAR 5.03-5.10 against
4.52-4.58, less the 0.15 that the whole deck is under the survey). The raised part takes in the court of the link, the walk
along the front of Building 08 as far as the wall of Building 09, and the head of the stair beside the low building.

- `08-upper-plaza` (`whole`, so an open Floor 2 keeps it): the paving, its concrete edges, the four rises right across, the
  step-free ramp round the half-moon planter, the two long beds of the court, the grass beside Building 04, the landing at
  04-260 (4.83) with its steps and curved ramp, the red pipes, and the low light at the north end of the lawn.
- `08-plaza-fronts`: the glass of the link's south face and of the glazed stair of Building 08, with a gap at each door.
- `07-north-terrace` (`whole`): the split stone wall with a smooth metal cap, the lower wall with a concrete cap along the
  walk, and the grass behind both, up the bank west of the roofs.
- `07-planted-roofs`: three near-black walls with grass on top of each and the stepped wall of blue-grey battens at their
  east end. They took the place of the green bank in `07-winter-garden`. Its south twin stays.

`upperPlaza.ts` says how far any place on the deck is raised, for the lines drawn on it: `deckWalk.ts` follows it up the
steps and ramps, so L11 is no longer level from end to end. `groundGradeBuild.ts` keeps the ground under all four groups and
leaves out the paving that was surveyed where the raised plaza is. Change the levels in all three places together.

The door of the link (08-260) and the one at the landing (04-260) get their height from `up` in `door-looks.json`, not from
`door-heights.json`.

**The west side of Building 07**

- **The west entrance of the Winter Garden** (07-276) is in `outside/west-front.json`: the glass between metal-clad posts with
  slanting braces, two single doors, the timber braces and boards under the roof, its grey metal edge, the block sills, two low
  lights, the concrete landing, the block terrace to the north and the boulders and gravel to the south. Sizes come from the
  user's photos of December 2026, fitted together as one measured set; the ridge and eaves keep the height of LiDAR 2024, so the
  photos' 11.08 m is 11.2 m. The hall is 0.4 m wider on each side than before and has blue-grey ribbed metal, not block. Five windows
  under its south eaves are measured. An open floor shows this group (`whole`) but not the hall's walls, so the windows under the eaves, their
  sills and posts are in `07-winter-garden` with those walls: on Floor 2 they hung in the air beside the stairs. Put a window in the group of
  its wall. Assumed: the north side as its mirror, two older windows further east, the west edge of
  the landing (under snow), the last leg of the terrace and where each boulder lies. The survey's ground is up to 0.3 m over the
  terrace's foot and hides part of its wall.
- **The two stair pavilions and the mound** are in `07-winter-garden` (`student-services.json`). Each pavilion has two glass doors at
  its outer corner at deck level (4.40), under one small hipped roof. The north one is measured from two photos, the south one is
  its mirror, which photos agree with. Block walls 1.95 m high with a metal cap stand beside the glazed gable. The mound south
  of the hall now ends at its low block wall (top 5.1, one course lower at the west end), so the walk beside it is clear; the
  wall is good to about 1 m, its first leg to the pavilion is likely. Two hooded pipes stand on the mound, about 4 m high.
  They and the flues are dark red (`maroon-steel`; at dusk they look black), the flues on ribbed metal bases. One more red flue stands in the block
  planter in front of the gable and ends at 9.5, under the canopy. Nothing stands over the ridge. The gable's glass has the words "The 16,000" and rows of plain strokes for the names, in Real materials.

**Building 06, north side** (`outside/building-06.json`). The drawing has plain walls here with small windows in other places. The file takes those walls out and builds them anew. The north-east block has two strips of tall glass, 5.35 to 12.0 m above Floor 1, in nine rows under a metal panel. Its north-west side has two red-framed ground floor windows set 0.3 m into the wall, two metal bays that stand out 0.38 m, and a roof edge that reaches 1.35 m. Beside it a metal wall with one window hangs over a recess 2.3 m deep. In the recess is a red double door, 1.78 m wide, its sill at 4.42. The round theatre has ten round columns on square feet under a concrete band (8.17 to 8.92), louvres in four of the bays, and a metal parapet up to 15.3. The west wing has a pale single door in the corner by the theatre, three metal bays with tall narrow windows between them, one large window and a louvre. The sloping canopy with slanted red posts at the north-west door is in `teaching.json`.

The measures come from photographs taken on the ground: the places they were taken from and the corners seen in several of them were solved together on the drawing's own walls, to one or two pixels. LiDAR 2024 agrees on the roof edges, the parapet and the canopy. Assumed: the columns past the fifth stand at the same spacing, and the louvres are alike (only one was measured). The four narrow windows of the upper floor, between and beside the two bays, are where the building plan has them; photographs from inside give their heights. The canopy's posts and beams are placed to about 0.3 m. The railing on the west wing's roof and the small lights under the concrete band are left out. In the simple look the walls are paler from 9.1 m up, as the drawing's own are; joints, window bars, slats and the larger blocks at the foot show only in Real materials.

**Residence 1 "Neyoh" and its two entrances.** Buildings 16, 17 and 18 stood 1.25 m too far east and 0.6 m too far south: their roofs were laid against the laser survey of 2024, and all seven groups of `outside/residences.json` came out the same way, while the roofs of eight other buildings did not. The groups, the outlines in `campus-site.json` and the corners of the walks that lie on their walls were moved together. The north end of the middle part now turns with the wing beside it, as its eaves do in the survey. On the court side 14 steps in three flights (5, 5 and 4 from the top) go down 2.58 m between concrete walls to a pair of glass doors, and beside them a nearly level walk leads to the office door one storey up, under the canopy. The steps are `neyoh-passage` in `outdoor-pieces.json`; what they stand between is in the group `residence-1-middle`. The survey sees only the top half of the steps, the walk, the fences and the canopies, which are placed by it; the rest is measured in photographs, to about 0.3 m. On the road side the doors stand in a green bay under the lower canopy with its one post, on a planter; north of it the wall is grey to the ground, with brown doors beside a concrete wall. The low doors at the steps are drawn 0.3 m narrower than measured, as the wing's corner leaves no more room. Assumed: the depth of the gravel bed beside the steps, the foot of the turned wall, and the brown rail along the walk to the road, whose two measurements lie up to 1.5 m apart; it is drawn between them, where the bank begins. The room between the two pairs of glass doors is not drawn: the glass of the outside view is not clear.

**Steps below the ground.** A flight in `outdoor-pieces.json` can have several landings (`landing` as a list) and a height of its own: `low` is its foot in metres over Floor 1 and needs a `rise`. `groundGradeBuild.ts` then lowers the ground under its steps, under the parts of `residence-1-middle` whose name begins with "Sunken", and under the upper walk. `"rail": "black", "loops": true` is a rail of one round bar that turns back under itself at both ends, as on the steps of Building 20. The letters on Building 20 (UNBC on the timber band, its name by the door) are strokes in the group `facilities-management`, like Neyoh's name plates; their letter shapes are a drawing, their places and sizes are from photographs.

**Buildings 03, 04 and 06** (`outside/teaching.json`), from the survey of 2023 and street photos, in metres above Floor 1:

- 03: ledge 12.0, set-back floor under a roof edge at 15.55 to 16.7, skylight 21.5, plant room 22.0, boxes 24.1. No clear photo of its south
  wall was found, so that keeps the drawing's windows.
- 04: the drum on the tower is half a ring, open to the north-east, 8.9 across and 25.0 high, with sloped glass inside it.
  The high wall north of the tower ends at 22.5 and its glass roof runs from 21.4 to 22.1. The north glass bay is where the
  drawing has a solid block.
- 04, court side: the drawing has a bay of four storeys (`04-north-court`, cut). The survey shows an open light well with a
  low wall and a rail there, and a straight wall behind it. No photo shows that wall's windows, so it has none. Its floor is
  at Floor 1's level, so the ground is dug out there too.
- 04, north end: a second light well, 3.3 by 3.9 m and 4.6 m deep, against the wall of 04-215 (`04-north-pit`). The survey
  of 2023 has its floor at Floor 1's level. A street photo shows its concrete edge and the brown rail with four bars.
  The two yellow posts in front are placed by eye from the same photo.
  `groundGradeBuild.ts` digs the ground out under the parts named "Sunken". What is in the wall below the ground is not
  known, so that is plain.
- 04, south wing: the roof lies 1.3 m below its edges, at 17.95. West: the glass of the atrium ends 3 m before the tower,
  with a flat roof (16.7) between.
- 04, rest: the west glass runs from 19.7 down to 16.35 beside a block of 20.1, the canopy
  is at 14.0, the stacks at about 25.5 and two aerials at about 33. A third aerial, 35.4, shows only in the survey and is left out. The
  windows on the west side of its south wing may be wider than drawn.
- 06: roof edge 14.25, canopies 8.4. The tall glass strips on its north face, and most of 04's north-west entrance, rest on one photo.
- The survey lies 0.4 m west and 0.5 m south of the whole model. With that taken off, 04 is within 0.6 m of it. 03's drawing
  stands about 1.2 m too far east, rooms and all, so its walls stay where the drawing has them. Only its roof was made as
  wide as measured (37.3 m, it was 38.3), and its edges are within 0.5 m of the survey but for the south-west corner (1.2 m).

**Buildings 08, 11 and 14** (`outside/research-sport.json`), from the survey and street photos. Heights are above Floor 1 for 08 (760.9 m), 762.92 m
for 14 and 775.45 m for 11:

- 14: lobby roof 9.7 behind a fascia to 10.0, canopies 7.4, the roof between the halls 16.1 to 16.5 and 14.4 at its west end, raised roofs on the wing 9.7 and 11.3.
- 08: piers 19.7, cross ducts 24.7, edge ducts 20.4, north stair glass 9.4 to 18.0, north-west strip 4.6 to 16.1, the links' glass to 8.5
  (Building 10) and 12.45 (Building 04). Its buff bays have pink panels between their windows that are not drawn.
- 11: the greenhouses' gables are glass from 0.55 to the slope, which ends at 7.4 and 8.4.
- Seen in the survey only: 14's raised roofs and rear plant, 08's south ducts. Seen from one place only: 11's office front and coolers.

**Buildings 02, 12, 19, 20, the sheds and the dome** (`outside/north-east.json`), above 760.9 m:

- 02 Power Plant: north roof 13.05, south roof 15.22, chimney tower 14.65 to 28.3. Its yard wall steps up from 13.1 to 13.7.
- 20 Facilities Management: roof 14.2, parapet 14.8. Its long side is the east one, 22.4 m: the box also covers the link to 02, whose roof is
  lower (13.66) behind the same edge, so the link belongs to 20's group. The box hangs 2.9 m over a porch along that whole side, from a ledge
  at 9.7 over a timber band down to 8.9. The porch floor is 6.4. The south side has two openings over each other, 6.66 to 8.65 and 10.05 to
  12.03, and the east side a strip window from 10.88 to 11.97.
  - The south and east sides come from five photos from the user, not in the project, solved together with the roof edge and two lengths from
    LiDAR. They fit to about 4 pixels in 1,000. Widths on the two sides are good to 0.2 m and heights to 0.1 m.
  - The walk from the head of the steps runs level up to the porch, by LiDAR and the photos. In the air photos the overhang hides where it ends,
    so it is drawn to the porch's south edge.
  - The walls are blue-grey metal with ribs about 7 cm apart (counted along a window sill of known length). They look pale in sunlight and nearly
    black at night. Only the sills, the ledge, the porch's ceiling and the cap along the roof are near black, and the glass is dark.
  - Still a guess: what is behind the porch between the two buildings (drawn as a dark wall), where the
    glass doors open and the size of the sign. All glass is drawn on the wall, and is set back about 0.3 m in reality.
  - The photos also show a second bank of pale rocks north of the steps and two thin posts on round bases before the porch. The
    air photo of 2023 has them and the one of 2026 does not, so they are not drawn. The rocks south of the steps are in both.
- 19 Bioenergy: board box 32.3 by 9.5 m from 21.8 to 28.1, boiler hall 32.1, chimneys 35.7 and 35.1, silo to 30.8. The chip shed is an arched
  fabric shed, 18.4 by 11 m, with its ridge at 29.9.
- 12 Maintenance: roof 5.1 to 6.4, and the retaining wall behind it with its top at -0.8.
- The Lab Parking shed has its ridge at 19.45.
- The **Dome Greenhouse** by Lot C is geodesic, 6.7 m wide, its top at 1.86 and the top of its red foot wall at -0.93. Its
  middle is at plan (16.1, -331.6), good to 0.4 m. It comes from seven photos of December 2026 solved together with four
  lamps of Lot C, and from lidar for the height. The photos are not in the project. Its door on the east side is from
  street photos of July 2024 only, so its size is rough. Students for a Green University built it and it opened on
  12 September 2014, by the student paper and an air photo of 2014 that shows the bare frame. Two UNBC pages say 2012, which is
  when it was funded. `campus-history.json` names its group, `dome`, among the `pieces`, so it is not there before 2014.
- No corner in `outside/*.json` may lie at exactly h 0: the map draws such a corner down into the ground. Move it 1 cm.
- No photo shows the east and north walls of 02 or the east and south walls of 20, so they are plain. Less sure: the windows in the foot of 19,
  the south-west end of the chip shed and the fence east of 02's yard. Containers and small garden sheds are left out.
- Against the model the 1 m survey lies 1.5 m too far east and 0.5 m too far south; these pieces are moved for it.

**Buildings 09 and 10** (`outside/health-learning.json`), from the survey, photographs and street photos, in metres above Floor 1:

- 09's waved roof is 43.3 long and 8.6 to 12.2 wide, 10.1 to 12.1 high along its south edge and 7.9 to 8.1 along its north. It has 74 rafters
  0.589 apart; 56 were counted and the last 18 go on at the same step. Only their ends are built, as the middle is inside. The wall
  under its low side was not seen, and the ducts on the roof are roughly right.
- 10's wings have curved roofs of height 22.23 - 0.0165u², with beams about 6 apart. The V roof's valley is at 20.31 and its edges at 22.04.
- 10's north entrance has a white-framed glass tower up to a white band at 16.57 to 17.6, and a pergola of four cross beams before it. One
  photograph gives its posts and bars to about 0.2 m.
- 10's steel shows outside as inside, in the same dark red (`oxide-steel`): seven tall columns and a braced frame at 17.3 before the big
  glass front, crossed beams under the V roof, curved beams and bars that run on past the roofs. The white frame round the front glass and
  the pale posts up the long walls are steel too. Simple has the main columns and beams only. The outer columns stand about 5 m before the glass
  and those of the atrium 0.8 m behind it, so they do not meet. One back column of the south entrance is left out, and a dark
  column that street photos show behind the glass, right of the door, is not in the atrium.
- 10's south-east stair tower has one tall glass corner, 3.07 to 17.2, over its whole south side and 1.55 round both corners, with nine level
  bars that repeat every 4.2 m. The drawing had single windows there. Its two long sides have three small windows each, and the wall beside them
  has none. The box on its roof is white and solid: LiDAR gave its size, and street photos of July 2024 show what it is. An older evening photo
  does not have it. The heights were measured on that photo from the tower's raised edge, to about 0.2 m.
- 10's red-brown boards look brown at dusk and orange-red in street photos by day. The colour stays between the two.

**Roofs against the laser survey of 2024.** In the prepared exterior the tops of Buildings 04 and 08 are the heights of the raised edges. The roof inside lies lower: 17.85 m on Building 08, 18.8 m on Building 04, over Floor 1. The files in `outside/` cut the flat top away and draw the lower roof, the inner side of the edge and the foot of the block above. The same way, the south-east stair tower of Building 10 has its roof at 20.4 m, and the office roof of the Forestry Laboratory slopes with the laboratory's. The west end of Building 09 (`health-west`) is one storey, with a round glass-banded corner, a slatted screen and a fenced yard. The outlines of Buildings 12, 16 and 19, the shed by the Forestry Laboratory and the wood chip shed follow the edges of their roofs in the survey.

The lower roofs of the Library (Building 05) lie inside their raised edges, as in the survey: the gravel roof of the low storey at 8.95 m with a paved hollow at 8.4 m, and the roof of the middle storey at 13.0 m (`05-low-roofs`). The hip roof of the east wing falls from 5.15 m to 2.8 m at the eave. Its edge is 0.6 m deep: a seamed strip down to 2.45 m and a plain band down to 2.2 m. The timber under it rises to 2.5 m at the wall, where a timber band goes down to the window heads at 2.27 m. Two photographs of the east side, each fitted by the feet of the piers alone, gave these within about 0.05 m; the other sides are drawn the same. The roof goes up under a narrow white edge at 5.78 m that runs round the roof terrace (`05-east-wing`). The hollow is placed to the building as drawn, which stands about 1 m further north than the survey has it (`sure: medium`).

Not measured (`sure: low`): the heights of the windows in the low west wall of Building 09, the upper east windows of the Forestry Laboratory. Buildings 04 and 09 stand about 0.5 to 0.9 m north-east of where the survey has them, walls and roofs together. That is the placement of the plans, so single walls were not moved to the survey there.

**Ground, walls and lamps checked against the survey of July 2024.** The raised ground beside a building now also follows a bank that falls away from it, and it no longer comes out on the other side of a narrow building. The corner of 03 is left as surveyed, like the one of 10. The grade is within a few centimetres of the survey at the west bridge, west of Building 10 and at the other spots checked. Only the steepest part of the bank west of 10 is still about 1 m low, on 14 m². New walls are in `outside/teaching.json`: `04-west-bed`, a low block wall round a strip of pebbles (shape high, wall look medium), and `03-north-wall`, the retaining wall between the walk and the lawn. The wall's height is measured, its rail is `sure: low`: only its shadow and its posts, about 1.25 m apart, are seen from the air. `LAWN_WALL` in `groundGradeBuild.ts` holds the ground at the wall's foot and head. `campus-gardens.json` also has the 27 raised beds of the Rotary Community Garden (all 0.5 m, the usual height in the survey, which goes from 0.35 to 0.85 with plants; their colour is by eye from the air) and `screens`: the dark slatted timber screen behind the bins at Residence Court, 1.85 m tall by the survey, look from a photo. Its year, 2018, is that of the pad under it.

Not drawn, as nothing shows what they are: the three curved terraces north-east of Building 10 (they are in the ground only), a curved thing 1.7 m tall south of Building 04 that is gone from the photo of 2026, and three sloping wedges on the bed west of 04. The "wall" north-west of Building 10 is a stony bank, which the ground already follows. The round steps of the lower court, their walls, the court's edge and the Dining Hall all stand about 1 m north-east of the survey together, because the floor drawing does. Moving one alone would open gaps, so none is moved.

A face seen along its own side can come out nearer than it is, and speckled the roof over it. `slopeBias` in `sceneLayers.ts` puts each face of
the exteriors back by its change of depth over a pixel.

#### Shapes checked against the photos of December 2026

Cameras were solved from corners of the building first, then the shape's own numbers with them.

- **Glazed walk by the Library** (`05-glazed-walk`): the glass body is 46.0 m long, with 34 west mullions 1.3 m apart. The north canopy is half
  solid, half slats; the south one is slats all through.
- **Library, east and south corner** (`05-east-wing`): split-face block foot, concrete band under the windows, stone piers on concrete feet, a deep roof edge, and
  at the clinic door pink panels with three rows of windows between block pilasters.
- **Library, court entrance** (`05-court-entrance`): the glass under the arch stands back at 2.45 m, good to about 0.3 m. The stair tower's strip
  is one pane wide with level bars at uneven heights, from one photo; the lowest bars are the least sure and the south face is taken as the same.
- **Library, west front** (`05-west`): the south end of the hung out top floor is open below, so the struts show. The corner's south face has its
  ledge, concrete foot, pilaster and roof edge. The north end has no close photo.
- **Building 04, south-east entrance** (`04-south-east-entrance`): ramp, landing, beds, canopy, rails and lower windows as measured.
- **Facilities Management**: the porch is open at its north end. The timber band on that side is assumed to be as on the south.
- **Residence 1 (Neyoh)**: the entrance doors stand 1.25 m further back than before. The canopy's edges
  are the survey's, to 0.1 m, but for its south end: that stood 0.6 m too far out. The aerial photo shows the white cap as an outline 5.6 m long, and
  four photos from two days give 5.2 to 5.8 m. The entrance hall beside it has four windows of three lights above and two below; its
  upper wall is pale to the road and dark to the court. A small porch left of the hall, with a half gable, a post and a white railing, is not drawn. An earlier check found them 0.3-0.45 m off, which was mostly the cameras: held to the surveyed planter, two photos
  put them within 0.15 m. The canopy has a wooden recess in its ceiling; that a pane of glass closes it at the top is a guess from the raised light
  on the roof. The lower level's space between the two pairs of glass doors is modelled (Real materials) with its bench, notice board, heaters and pay
  station. Glass is solid paint on this map, so the outer doors are frames only there, and you see in.
- **Library, lower stair** (`05-court-stair`): the planter and the ledge in front of it have the survey's south and east edges, 1.5 m further
  south than before, and reach the wall under the roof. The landing and its four low steps run on to the corner of that wall, as in the photos. The
  smooth ground lay over all of these, so `groundGradeBuild.ts` lowers it there (`lowerCourt`). The tower beside the planter stands about 1.4 m
  north of the survey, as the floor drawing does.
- **Railings of the court** (`07-railings`): nine level bars, and four round the north court. The rails beside the walk to the Teaching
  Laboratory and on the north court's stair are in no photo and keep five.
- **Winter Garden gable**: posts, bands and the words "The 16,000" were measured in six photos. The small print is rows of plain strokes, one
  column repeated, and none of the names on the glass is copied.
- **Winter Garden pavilions**: thin wires hold the small roofs from the corner post; the roof stands about 0.25 m past the glass. The south
  pavilion is the mirror of the north one.
- **Fuel pump by the Power Plant** (`power-plant-pump` in `outside/north-east.json`): three dark ribbed screens in a row between black posts 3.1 m
  apart, 2.4 m high, a side screen at their east end, and in front of the middle one a pump 2 m high and 0.8 m wide with a post on each side. It is a fuel pump, with
  a hose and nozzle on each side, not a car charger; the charger of Lot B is another thing, 180 m away. Four photos place it to about 0.3 m
  from the edges of Buildings 02 and 20, and their ground agrees with the survey to 5 cm. Assumed: how deep the pump is
  (0.5 m) and how its hoses hang. The side screen's length (5.2 m) is good to 0.8 m. What the grey pedestal west of the screens is for is not known.
  The pipes and tank behind the screens and the fire extinguishers are not modelled.
- **Dining Hall tower** (`dining-tower`): its middle and radius (3.17 m) are the floor plan's, 1.2 m from where they were. The sides of the
  shaft in photos from four places meet within 0.15 m of that middle.
- **Power Plant** (`power-plant` in `outside/north-east.json`): the south-west front has two bays of curved glass, a recessed roll-up door under the
  flue tower and crossed ties in every bay of the flue's frame. Measured in one photo whose camera comes from the building's own corners, good to 0.1 m.
- **Building 06, south side** (`06-round-front`, `06-south`, `06-south-east`): the outer faces, windows and panels are the floor plan's. Cameras solved
  from the plan's corners fit three photos to 2-3 px, where the shapes before were up to 1.2 m out. Two double doors stand between the columns. The
  west corner of the canopy is the least sure, to 0.3 m. The rooms of Floor 3 behind the curve (06-340 to 06-346)
  reach it: they ended 0.3 to 1.3 m short, on the wall of the older model, with a closed block in the gap. The front is now a wall with its
  roof edge, so the walk looks out through its windows. By the bend to the south side our window front and the building are up to 0.2 m apart in
  one photo; ours is on the plan's line, so it stays.
- **Residence 1, bay in the court**: 3.1 m wide and 0.3 m deep, from three photos. The other bays are not measured and keep the older size.
- **Terrace shed** (`07-north-court`) and the **long glass under the round pavilion** (`health-west`): one older photo each, with the plan or the survey.
- **Lounge 07-217** (`07-terrace`): its south window stands on the plan's line, under the edge of the terrace.
- **Reflections**: nothing seen in or through glass places a camera or a part here. The end glass of the walk was measured again from its posts, boards
  and roof edge, and the crossed ties on the pavilions' lower glass were taken out, since they pass behind the mullion.

#### Trees

**Trees** under the basemaps is off until it is turned on, like Signs and Fences. `campus-trees.json` has a place, height and crown
radius for each tree, from the LiDAR survey, and whether it is a conifer where its shape tells. `treePieces.ts` draws a simple tree of that
size. The list loads when it is asked for. The years before the survey have no trees, and a floor on show paints over them.

There are 2,442 crowns from LidarBC tile 093G086 4.4.4, flown 13 July 2024 (open data of the Province of British Columbia). They are those within
48 m of a building, road, walk or lot, or 12 m of a path, and the outer row of the closed forest. Anything under 2.5 m is left out, and so
are wires, posts and walls. Beside single trees counted in an aerial photo the list agreed (9 of 9 in the oval at the main entrance, 7 of 7
along Lot A). In a dense clump one crown can be two trees. The other way round, the three trees in the round beds by the Agora
had come out as eight; the aerial photo has one in each bed. What a tree is comes from its crown's shape only: against its colour in the photo a
conifer was right about 2 times in 3, so nothing on the page names a kind.

The map reads its ground from other tiles at each zoom, so every height shifts a little with each. A piece is drawn
again only when the ground under it moved by more than a quarter of a pixel, and never for less than 2 cm
(`groundSlack` in `standing.ts`). `thingDrawer` keeps the drawing of each sign, fence, tree and curb whose own ground
stayed. The copy for an open floor (`standingPieces`) is only made once a floor reads it. Before that, one height that
moved by 2 cm had all of them drawn again, twice, each time the map settled.

#### Signs and fences in 3D

The campus model builds the signs and fences from what the editor holds, so moving, turning or adding one shows at once. They
are a layer of their own (`useThings` in `CampusModel.tsx`), each standing on the map's own ground. They are off
until somebody turns on **Signs** or **Fences** under the basemaps, and the browser remembers both (`state/standing.ts`).
The campus editor starts with both on, with its own switches under **Layers**. The campus of a year before 2024
has neither: nobody wrote down when each was put up, and the photos are from then.

This goes for signs, fences, flagpoles and trees alike: while the map loads, its ground can read many metres off (746 m in place of 764 m at the bus loop). Until the map is first
idle, a height more than 3 m from the survey's under the closest light is not believed and that one is used (`standingGround.ts`).

- **Signs** (`signPieces.ts`) come from the marks that have a `shape` and a `faces`. Sizes are per shape: the green panels
  are 0.9 m wide and 2.45 m high on a concrete foot, the two orange entrance signs 5 m long, the map boards 2.2 m high. They
  were measured in the street photos and checked against the lidar, whose highest points on the signs are 2.1 to 2.5 m up.
  Words that could not be read are plain lines. The splats are too coarse to measure a sign's face from, and
  nothing of them or of the photos is in the repo.
  `slim` is the tall narrow green panel on a foot of pebbled concrete that stands by a building or a road. Only this shape
  can have `says`: its words, one line of the sign to a line. What is painted on each shape is a drawing that can be changed:
  see [The signs](#the-signs).
- **Road signs** are marks of the kind `road-sign`, 113 of them: 23 stop signs, 3 yield signs, 14 pedestrian crossing signs, 5 speed
  limits of 30 km/h, the board that shows a driver's speed, and the parking, notice and direction signs on lamp posts and
  posts of their own. Stop, yield, crossing, speed limit, keep right, no parking, charging and accessible parking are
  the province's own drawings at their smallest size (a stop sign is 60 cm), from SignForge. They hang at the usual heights, not measured ones. One on a
  lamp post is `at` the middle of the lamp post, so its own post is inside it, and every panel is 10 cm out from the middle.
  The paint is drawn before the metal and the post, as the model is a little see-through and what is drawn later behind
  something is hidden.
- **Curbs** (`curbPieces.ts`, `curbGround.ts`, `useCurbs.ts`) come from `campus-curbs.json`. Each is the line where its face
  meets the road, with the same points as the edge of the asphalt in `campus-roads.json`, and the curb is always on the right.
  A test checks this: when an edge of the asphalt changes, the curb must change with it.
  The **bus loop** was drawn again in December 2026, from the aerial photo and street photos of July 2024. The photo was
  first moved onto the curbs that are sure (0.20 m east, 0.19 m north), then the inside curb was read off it and one curve laid through that, whose bend
  changes evenly, half within 6 cm. The old line stepped up to 0.77 m into the island on the west, where there is no step. Its points are 0.7 m apart, and the
  rest of the loop has one more between every two, so that it is round from close by.
  The path from the curb to the table is as wide to the left of its middle as to the right: 3.4 m at the walk, 3.0 m at its
  shoulders and 0.8 m at the curb. The crushed stone lies on it and in two strips, between the concrete under the flagpoles. The ground under
  the 0.77 m that turned from road to lawn was not measured again (`prepare-paving.py` needs the survey's files). The lines are from the aerial photo
  of 2026, checked with lidar and street photos: half are within 6 cm of the lidar and 90 % within 17 cm. Edges in deep shade
  beside buildings and under trees are less sure.
  In December 2026 each curb was fitted again as straight runs and arcs that go over into one another without a kink, within
  0.44 m of the points before and mostly within 8 cm. Some fifteen corners and island ends that the photos show square or
  round otherwise than drawn were put right first. A test holds
  that no curb goes there and back within two steps.
  The yellow paint at the south end of the second island of Lot B is on its outer edge, as at the other three ends of the
  two islands: the photos of 2020, 2023 and 2026 show it there.
  The kinds are raised, wall and block, and heights are good to about 5 cm.
  - `dips` are the places where a curb goes down: start, lip, end of the lip, end, height there, depth of the slope behind, and
    whether the lip is painted. They are from lidar of July 2024, street photos and the photo of 2026, good to about 2 cm in
    height. A slope whose depth was not measured is drawn 1.2 m deep or less, and nine have none, as it did not fit on the walk.
  - Ends that go into the ground take 0.45 m, which is drawn, not measured. `gutter` is the strip of concrete at the curb's
    foot, 0.3 m, in Real materials only. It goes on from one curb to the next, and narrows to nothing over 1.2 m where no
    other goes on. That end is drawn, not measured: the aerial photos do not tell a gutter from the asphalt. The loose
    barrier blocks were placed one by one from the aerial photo; one south of Lot A is in shade and less sure.
  - Curbs show from zoom 16.7, not over satellite images, and in a past year only where the ground beside them was there,
    without the slopes and the gutter. Simple has them in one pale colour; the painted ones have their paint in Real materials.
  - Neither end of the crosswalk to Lot B (`health-crossing`) has a dip, nor has the north end of `west-crossing`. The blue
    accessible stalls at Residence Court have no ramp. The crosswalks, 30 in all, are traced from the photos of 2023 and 2026.
- **Fire hydrants** (`hydrantPieces.ts`) are marks of the kind `hydrant`, 23 of them, always shown in 3D. Twenty were measured from
  street photos and aerial photos. `hydrant-bioenergy-plant` and `hydrant-keyoh` are seen only from above, at the City's
  position, and `hydrant-forestry-road` is from the City's list alone, as bushes cover the place: the colours and height of
  these three are assumed. Where the front could not be seen (`hydrant-agora` and those three) it is turned to the road. `hydrant-neyoh` was
  seen from one place only. Contains information licensed under the Open Government Licence - City of Prince George (Water
  Hydrant layer).
- **Help Line phones** (`phonePieces.ts`) are the marks of the kind `emergency-phone` outdoors, seven of them, always
  shown in 3D; their symbols stay off until **Show safety points and reserved parking** is on. `markThings.ts` turns flagpoles,
  hydrants and phones into solids in one place, for the map, the walk and the engine.
  - A mark's `at` is the middle of the **post**; the hood's middle is 0.29 m ahead of it, the way the open front `faces`.
  - Sizes fitted from photos: 2.14 m high, the hood 0.67 m wide and 0.68 m deep, its walls from 0.81 to 1.93 m. The foot plate
    and the grey box on the back are estimates.
  - The simple look is the hood, its roof band and the post. Real materials adds the glazed gaps in the sides, steel
    inside, the call box, the rods, the bolts and HELP LINE on all four sides.
  - `paint` is `yellow` (as without one), `bare` (no band or lamp: `help-phone-lot-b-south`, as of July 2024) or `olive`
    (worn: `help-phone-neyoh-pathway`). `booth` is the number on the sticker inside; only the pathway one's (8) could be read.
    Both can be set in the editor.
  - In the walk each has a small lamp under its roof, on when the street lights are (`walk/lamps.ts`, `LOW_LAMP`); not the bare
    one. The band itself does not glow: signs have no light of their own.
  - Positions: six to about 0.5 m from street photos of July 2024, the pathway one to about 0.6 m from ten close
    photographs of December 2026. Three names are from UNBC's list (Residence Court, Residence Parking Lot, Winter Garden to
    Neyoh pathway); for the other four the match was not sure, so they are plain "Help Line phone".
  - Past years: when they were put up is not known. Each shows from the year of the nearest road, path or lot
    (`ownGroundSince`), so none stands in a lot that is not there: 1997 for the pathway one, 2003 for the rest.
    Hydrants and flagpoles keep the older rule, the oldest ground within reach.
- **Mailboxes** (`mailboxPieces.ts`) are marks of the kind `mailbox`: the one by Neyoh's lower walk so far, from photographs of December 2026. The box is 0.60 m wide, 0.54 m deep, 1.46 m high in front and 1.26 m behind, with a 0.48 m foot: the sizes come from a SketchUp drawing of the standard Canada Post street box, and its slope and foot agree with the photographs. The post office's mark and words are left out.
- **Signs of December 2026:**
  - New shapes: `wall-plaque` (the Library's memorial plaque, `sign-plaque-library`; its words are lines, and are in its card's note)
    and `idling` (`road-notice-17`).
  - Read from photographs of December 2026: `road-notice-2` (Northern Medical Program physicians), `road-notice-3` (parents with small
    children), `road-notice-15` and `-16` (courtesy parking, 20 minutes), `sign-kerb-plaza` (accessible parking). `road-notice-4`
    and `-5` could not be read for certain and are still white notice signs.
  - `office-hung` and `office-wall`: the two green OFFICE signs at Neyoh's lower entrance. The one on the wall was placed along the
    wall from one photo; two others put it within 0.1 m of that and make it 0.84 by 0.32 m. `charging`: the blue sign under a crossing sign (`road-charging-1`). `sign-stand-plaza` is a dark
    slanted board on the plaza; its text could not be read, so it is blank.
- **Speed bumps** (`bumpPieces.ts`) are marks of the kind `speed-bump`, six on Campus Ring Road, from the lidar survey of 13 July
  2024 and street photos. All are drawn 1.5 m long and 4 cm high; measured heights are 2.4 to 4.3 cm. `faces` is the way along
  the road and `width` is metres across it.
- **Plain scenery** (`sceneryPieces.ts`, `campus-scenery.json`): a row of tall wooden poles west of the campus and four metal
  boxes, there only to look right. They have no names, the search and the editors do not have them, and they stay that way.
  Positions and heights are from the lidar survey of 13 July 2024 and the aerial photo of 2026, to about half a metre. The
  poles are in the 2006 aerial photo and not in the one of 2003.
  The same file has `rails` (posts and two pipes that follow the ground), `stones` (longitude, latitude, metres across and
  high), `bollards` (longitude, latitude, height) and `hedges` (an outline and a height). They show from the year in
  `restSince`. The rails, stones and hedges were placed by the lidar survey of 2024, the bollards by a photograph.
  `bushes` (longitude, latitude, metres across and high) are the roses on the bus loop's island. Their places are from four
  street photos of July 2024, solved together on the flagpoles and lamps, and good to about half a metre. Their sizes are by eye.
  `redPosts` (longitude, latitude, height, width of the black foot) are the three red marker posts at Neyoh's crosswalk, from
  `redSince`. They may be there for the winter only.
- **Fences** (`fencePieces.ts`) come from the areas in `closed-areas.json` that have a `fence`: a `kind` (`mesh`, `rails` or
  `boards`), a `height` in metres, and `gates`, each with the place `at` its middle and its `width`. A gate stays on the
  closest side when a corner moves, and goes along when the whole area does. The wires of a mesh are drawn 45 cm apart,
  as real ones would be a grey wall from any distance.
- A fenced area is not drawn in red or amber, also while the fences are off. Its `mode` still says what directions do:
  `closed` and `avoid` as for any area, or `open`, which only a fenced area can be, where people walk in.
- `open: true` on a fence leaves out the side from the last corner to the first, for a fence that does not go all the way
  round. An area has one fence of one height, so a place with a tall and a low fence is more than one area.
- **Where the fences are from.** Their lines are fitted to the lidar of July 2024, good to about 0.2 m unless it says
  otherwise below, and checked on the aerial photos of 2018 to 2026. Heights are the top of the lidar's points.
  - Parking Lot C's yard: its line was up to 1.5 m off and was fitted again. The gate is from two street photos. The
    "second, fainter line" north of it is a real fence, about 1.7 m high, round a smaller yard. Street photos show thin
    posts. That it is mesh is a guess, and its north side is from aerial photos only.
  - The Residence Parking Lot has a mesh fence on all sides, which street photos show: 2.4 m high on the west, south and
    east, and 1.15 m along the sidewalk in the north, with openings for the walk and the driveway. Trees hide most of the
    south side from the lidar, so it is good to about 1 m there. In the north-east corner the last 3 m really slope up
    from the low fence to the tall one. Drawn, they stay low.
  - The Rotary Community Garden and the compost garden each have a mesh fence 2.4 m high, with gates where the paths go in.
    The lidar has only parts of them, and the rest is from the aerial photo of 2026, good to about 0.3 m. The 2 m at the
    compost garden's north tip are left out, as no fence can be seen there.
  - The yard between Lots B and C, the garden society's shed yard and the Forestry Laboratory's yard did not change.
    Whether the laboratory's is mesh is a guess. The maintenance yard needs none here: its board fence and its railed
    wall are in `outside/north-east.json`. The boards beside Building 09 and the railing west of
    Building 03 are in `outside/` too, and the screen round the bins behind Keyoh in `campus-gardens.json`.
- **Looked at in the lidar and not a fence**: the blocks of the storage bays, dry walls and hedges in the botanical
  gardens, the concrete barriers by the solar panels, the posts at the west edge of Lot B, trailers that stood in Lot A,
  the greenhouse south of Building 11, and the steel barriers along University Way. A line 1.6 m high beside the path at
  (-44, -64) is in the lidar only, on feet like a building site's fence, and is on no aerial photo. A straight line in the
  woods at (217..226, -394..-392), metres from the map's origin, may be a fallen tree or an old fence. It is not drawn.
- **The Childcare Centre's two yards** have a grey wire mesh 1.2 m high, with a fence between them. The south yard, that
  fence and the bends round the garden beds are from the lidar of July 2024 and the aerial photos of 2023 and 2026, which agree
  to about 0.5 m. The east side of the north yard and its gate by the steps are from street photos. Trees hide the corner by
  the front steps, so that part is good to about 1 m. Where a yard ends at the building, its ring runs just inside the
  wall, so no fence shows there. Beside the shed at the south end, drawn as a
  roof on posts, the fence stands where the shed's wall is. The fence west
  of the building is from the lidar and the aerial photos: 1.9 m high in the north, and lower to the south, where it really
  goes down from 1.5 to 0.4 m and is drawn at 1 m. That it is boards is a guess from its solid shadow. No path goes into either yard, and `open` keeps them out of directions.

#### Real materials

**Buildings and floors** in the Basemap menu has two choices. **Simple** is the drawing's own colours and the one that
the map starts with. **Real materials** gives each closed building what it is built of, and the floors inside too: see
"Real materials inside" below. The same choice is first in the **Developer** panel. The browser remembers the choice (`state/buildingLook.ts`). The rest of this section's
code and data load with the second choice only.

A wall belongs to the building that its middle is in, so both of its halves are cut alike.

Fieldstone and grey-buff block were made lighter in December 2026, after daylight photographs: the stone is a neutral grey and, like sunlit
block, lighter than the concrete beside it. The shop windows under the deck of the lower court are `shaded-glass`, as they look dark by day.

`building-materials.json` is the one file to edit:

- `materials` is the palette. Each has a `name`, a `light` and a `dark` colour, and a `pattern`: `plain`, `block`,
  `ribs`, `corrugated`, `panels`, `boards`, `boards-up`, `seams`, `stone`, `gravel`, `concrete`, `stucco`, `tiles`,
  `planted`, `herringbone` or `glazing`.
  `size` is one block, board or sheet in metres, across and up. `strength` is 1 unless it says otherwise.
  `glazing` paints its own bars. Glass whose bars are modelled in `outside/` takes the `-pane` colour of the same glass,
  or there are two sets of bars that do not meet. A beam on glass has to lie on the glass too: divide a bent sheet at
  its beams (the glazed walk is six triangles round the middle of each bay).
- `buildings` says what goes where. `outline` is a rough shape round the building in the drawing's metres; the first
  building that holds a face takes it, and the last one, without an outline, takes the rest. The outline's first side
  is the way the sheets of a flat roof run. `faces` gives a material to each kind of face: `wall`, `edge` (the rim of a
  roof or a slab), `roof`, `slope`, `deck`, `glass`, `skylight`, `frame`, `rail`, `stair` and `inside`.
- `parts` are the exceptions, and the first that fits wins. `on` lists the kinds of face, `from` and `to` are metres
  above Floor 1, `sides` are the ways a wall may look by the plan's north, and `area` is a shape without a hollow. A
  face that crosses the edge of a part is cut there.

```json
{ "on": ["wall"], "material": "ribbed-concrete", "to": 4.1 }
```

`buildingMaterials.ts` tells the kinds apart by the drawing's own colours and by how a face lies, never by its number,
so the exterior can be prepared again without touching the materials. A new colour in `prepare-exterior.py` counts as
a wall or a roof until it is listed there. `materialPatterns.ts` draws the patterns on the graphics card from each
face's metres. No photograph or picture is used, and each pattern fades out before it is as fine as the screen's
pixels, so nothing shimmers from far away. PGMaps Field keeps its plain blocks and gives each roof the flat colour of
its material (`roofMaterial`).

An indoor surface can use the same palette. Nothing in the patterns assumes daylight or the ground: `pattern(tint,
place, look)` takes a colour, a place on the face in metres and a row of the table. Add the material to `materials`
(it may be one that no building names). For the exterior's own indoor walls, name it under a building's `inside`. For
new shapes, give each vertex `materialColour(name, dark)` times whatever light it should have, and three numbers in
`SurfacePattern.values`: metres across, metres up and `materialRow(name)`. Pass them to `sceneLayer` as `surface`
with `materialTable` and `patternShader`. A new kind of pattern needs a code in `materialPatterns` and a branch in
the shader. The floors' own layer takes a `look` instead, below.

Where the materials come from. Colours were judged by eye from hazy street-level pictures, so all of them are
approximate. The web had few facts about materials: open photographs of 04 and the Agora, and articles about wood in
09 and 10.

| Building                         | Materials                                                                                                            | From                                                                    | Guesses                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 03 McCaffray Hall                | Ribbed concrete foot, buff block, dark timber under a smooth teal metal eave, green skylight, teal loading canopy    | Street-level pictures from all sides, aerial, two photographs           | Height of the timber band. The green panels between the windows are left out                                         |
| 04 Research Laboratory           | Grey-buff block foot, pinkish-beige metal panels, green frames                                                       | Street-level pictures, an open photograph                               | The block piers between the panels are left out; the round top's pale metal                                          |
| 05 Weller Library                | Grey-buff block, pale pinkish panels at the top, standing-seam roofs, stucco and dark timber round the low wing      | Street-level and courtyard photographs, aerial                          | Height where the panels start. On the court side they also run down between the block piers, which is not drawn      |
| 06 Conference and Student Centre | Grey-buff block, pale metal panels on the round part, red frames                                                     | Street-level pictures                                                   | Where the panels start and end                                                                                       |
| 07 Agora                         | Stone foot, stucco, timber edges, grey standing-seam roofs, one charcoal metal block                                 | Courtyard photographs, an open photograph, aerial                       | Stucco on the upper walls                                                                                            |
| Dining Hall                      | Fieldstone piers and tower, dark seamed roof, timber edges                                                           | Courtyard photographs, aerial                                           | Pale panels above the windows                                                                                        |
| 08 Teaching Laboratory           | Buff block foot with a brown-pink band, pinkish-beige panels, block at the north end                                 | Street-level pictures                                                   | Roof gravel                                                                                                          |
| 09 Health Sciences Centre        | Peach panels, ribbed concrete foot, grey stone tile at the east end, white roof                                      | Street-level pictures, aerial                                           | Heights of the bands; the drum's pale panels                                                                         |
| 10 Teaching and Learning Centre  | Buff block foot and stair towers, silver corrugated metal, red-brown boards, white corners, glass atrium, white roof | Street-level pictures of both ends, a photograph from the south, aerial | The boards look rust-red in sunlit pictures and brown at dusk, so their colour is between. The outer corners' widths |
| 11 Forestry Laboratory           | Off-white ribbed metal with blue-grey over it, glass on the greenhouse                                               | Street-level pictures                                                   |                                                                                                                      |
| 14 Northern Sport Centre         | Grey-buff block foot, pale metal panels, dark green edges, silver metal roof                                         | Street-level pictures; the roof's maker on the web                      | Height where the block ends                                                                                          |
| Courtyard and decks              | Stone piers under a concrete edge, pavers, brown railings                                                            | Courtyard photographs                                                   | Pavers on every deck                                                                                                 |

#### Real materials inside

With **Real materials**, every floor but Floor 5 is drawn in floor and wall materials, and the tall halls that we
could measure stand up in it. `indoorMaterials.ts` and what it imports load only then.

`dressFloor` takes the scene of the simple drawing, reads each face's material from its colour, and returns another
scene with a `look` (`FloorLook` in `floorMesh.ts`): shaders, a material for each vertex and the halls. A scene without
a `look` draws exactly as before, which is what the simple choice does. PGMaps Field draws both from the same scene. The simple drawing raises a room
as a block of its use's colour. Here the block's sides go, and its top, name and outline come down to 2.5 cm over the
slab, so a room is a floor between its walls. The legend takes the same colours from `legendColour`.

`indoor-materials.json` has:

- `materials`, as for the outside. An indoor surface can also use anything in `building-materials.json`.
- `surfaces`, which colours of the simple drawing become which material. A new drawing colour keeps its own until it
  is listed. A room's floor goes by its use, so the legend still works.
- `roomFloors`, the materials of rooms that are raised in the simple drawing, and `blockSides`, the blocks' sides.

Photographs show only the public halls. A material whose `source` names no photo is a guess by the kind of room.

`indoor-halls.json` has the halls. Lengths are metres in a hall's own axes: `t` along it, `u` across it and `h` above
Floor 1. Each part has a `shape`:

| Shape    | What it is                                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `beam`   | A straight piece from one point to another, with a width and a depth. Columns, struts and rails too                                                                                                               |
| `box`    | From and to along, across and up                                                                                                                                                                                  |
| `wall`   | A line on the plan between two heights, seen from inside the hall only                                                                                                                                            |
| `face`   | A flat shape by its corners                                                                                                                                                                                       |
| `floor`  | A covering over the drawing's floor                                                                                                                                                                               |
| `raise`  | The drawing's own cut walls round an area, carried up to a height, openings and all                                                                                                                               |
| `figure` | A simple figure on its own axes: metres ahead, to its left and up from `place`, with `facing` the way it looks. A limb is a line of points, each with its width and depth. `pairs` are repeated on its right side |

`clear`, from 0 to 1, makes a wall or a face see-through and says how much it covers. `mirror` repeats a part on the other side of the hall and `at` along it, `floors` names the floors that show it, and
`source` and `sure` say what it rests on. `swaps` gives a material of the drawing another one inside an area, such as
the Winter Garden's stair. `hallFrames.ts` makes the faces and `hallMesh.ts` draws them in the floor's own depth.
`steps` moves steps of the drawing to the heights they were measured at: inside `area`, what the drawing has at the first
height goes to the second. `flights` moves the steps of a whole stair along the hall and up: `along` and `up` are
pairs of where the drawing has a place and where it is, in proportion between two pairs, for each of the `floors` that
draw the stair. Drawn steps that come to one place are gone. Only corners in the drawing's stair colours move.
`glassRails` lists railings of the drawing that are glass between posts. Along each `line` the drawing's top rail
stays, and its pickets only at `posts`. Without `posts` the whole railing goes, because the hall has its own. Only
Real materials does either. `mapTop` cuts a hall at one height over Floor 1, from near and from far, for one that would hide the
rooms behind it. A hall can stand on a floor of Building 14 too: its floor is then `14-1`.

`skirting` gives a hall a board at the foot of every drawn wall along its floor, up to the doorways (the walk only).

**A hall in the walk.** On the map a hall leaves out what would hide the open floor. Someone inside sees all of its storeys
from each of them, so the first-person view has its own list of floors for a part, `walk` (`walk/halls.ts`). Without it, `floors`
counts for both. `"walk": []` is for a part that another one has all of, and `"floors": []` for a part of the walk only. Before
this, the roof, gable and doors over the Winter Garden's stairs showed from Floor 2 alone, and sky from Floor 1.

- `clears` takes the closed building out of a hall. Building 03's own block walls stood all along its atrium, 0.4 m before the
  columns, and hid every storey but the open one.
- `ends` of a `raise` (an area and a height) is where the drawing's walls end. Where the storey over them stands back, they went
  up to the skylight.
- The drawings of Floors 2 to 4 have the first exterior's skylight over the Student Street, and Floor 2 is seen through the hall.
  `underRoofs` leaves out what a floor seen through a hall has right under that hall's own roof. It hung there as two sheets of
  glass, which made the whole street look washed out.
- **West end of the Winter Garden**, from the photograph of the stepped seats and those of December 2026: a fourth pair of
  columns at 12 m, boards past the skylight, a gable that is glass all round, two doors in white frames and a concrete shaft
  beside the upper stair. The columns are good to about 0.6 m. The roof's ridge is at 11.8 m here, but the survey has it at
  11.2 m outside, and the photographs show the gable's top lower too. That has not been changed and should be measured.
- **Building 03 atrium**: the flat white top of the ground storey where the upper ones stand back is assumed. The skylight of the
  closed building has its ridge about 1.7 m west of the hall's. That has not been changed.

A hall must not hide the floor. Its near side is cut as low as the drawing's walls, and so is all of it below zoom 19, in
Plan, and when the middle of the map is more than 4 m outside it. It rises between zoom 18.9 and 19.35; a room that is
chosen is shown at 19.4 or closer. The atrium's upper fronts are see-through while they stand over the floor on show.
Only the solid parts of the far side, such as the ground storey's wood panels, cover what is right behind them. Names, routes and closed areas are drawn over everything, as before.

| Hall                                                                                                                | From                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Guesses                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canfor Winter Garden (07-216)                                                                                       | One photograph with a camera good to about 5 cm, for the columns, struts, galleries, beams, windows and stair; two more for the board ceiling, fans, bar counter, stair railings and the glass over the east end. The outlines are the floor drawing's; the roof's slope is the prepared exterior's. Those of December 2026: the field of slate, five-bar railings, east beam, boards and café front                                                                                                                                                                                             | Thickness of the upper posts, the number of rafters. The strut ends at the roof are read to about 0.5 m. The lamps by the skylight, and which beams carry the fans. The café's counter is good to 0.4 m; the round columns are the plan's   |
| Canfor Theatre (06-213; `canfor-theatre` and the halls named after it)                                              | Three photographs: one from the stage with its camera worked out from the rows of the plan, one from the back row good to about 0.3 m, and an older one of the seats. The rows, walls and doors are the building plan's                                                                                                                                                                                                                                                                                                                                                                          | The roof's webs and purlins, the lamps, the arms of the tables, and the wall west of the projection room are assumed                                                                                                                        |
| Building 03 atrium                                                                                                  | Five photographs good to a few tenths of a metre, for the columns, their bases, beams, wood panels, footbridges, end wall, banners, skylight and colours. The storeys are `wall-storeys.json`'s                                                                                                                                                                                                                                                                                                                                                                                                  | Distance between the trusses, heights of the wood and glass bands on the upper fronts, rods of the banners                                                                                                                                  |
| Building 09 Student Commons                                                                                         | One photograph with a camera good to about 0.1 m, for the struts, seats, concrete wall, timber wall, windows, railing and glass end. The roof is the measured one                                                                                                                                                                                                                                                                                                                                                                                                                                | Thickness of the posts, the last third of the windows in the timber wall, the high windows of the south side, how far the carpet goes                                                                                                       |
| Building 07, Floor 1 (`courtyard-hall-07`, `courtyard-walk-07`)                                                     | 70 photographs with solved cameras, laid on the building plan: slate bands, stone piers, round columns, the window seat, the bell wall and its counter, the slats over the study bay, the Enrolment hatch, coolers, direction boards, the counters at the windows, the pay machine and the green plaques. Good to 0.1 to 0.2 m                                                                                                                                                                                                                                                                   | Number of slats and of counter legs; the far end of the counter in the east wing. Photographs have the stone piers 0.5 m further along the hall than the plan; the plan is kept                                                             |
| 07-217 (`lounge-07-217`)                                                                                            | Eight photographs: carpet, three piers, lower tile ceiling and its beams, lamps, the map of the trails, the fireplace, and the seat and bar before the windows. The end window has the bays of the plan                                                                                                                                                                                                                                                                                                                                                                                          | Heights are read to 0.2 to 0.3 m only. Depth and legs of the bar                                                                                                                                                                            |
| Bentley Centre (`room-07-172`, `ceiling-room-07-172`)                                                               | 30 photographs of the room laid on the building plan: carpet, columns and their counters, stone piers, timber beams and arches, the vaulted bays and their lamps, screen, and the windows to the hallway with their bars. Mostly good to 0.1 m                                                                                                                                                                                                                                                                                                                                                   | The two southern bays repeat the northern ones, as one photograph from further off shows. The colour and height of the south doors, which are on the plan only. The fourth column has no counter, because a path crosses there              |
| Multi Purpose Hall 05-123 (`room-05-123`, `ceiling-room-05-123`)                                                    | Three photographs of January 2026, solved together on the plan's walls and the grid of ceiling tiles: orange-brown boards, warm walls with a wood strip and rail, pier, round column, white boards, screen, door, two frames, the carved panels (plain here), ceiling at 3.19 m with its lamps. Good to about 0.05 m                                                                                                                                                                                                                                                                             | Everything south of the doors to the hall, one lamp, the exact height of the rail. The hatch to 05-124 is cut by the photo's edge and left out. One photo has the wall end by the hall doors 0.2 m shorter than the plan; the plan is kept  |
| Building 06, Floors 2 and 3 (`hallways-06`)                                                                         | Photographs laid on the drawing: carpets, linoleum of the lobbies, blue wall                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The border and far end of the lobby by the outer doors; the strip where the carpets of Floor 3 meet                                                                                                                                         |
| Building 10 atrium                                                                                                  | Seven photographs, and three more fitted to them in January 2027, for the columns, beams, braces, gallery railings, all four sides, lift towers, coffee shop, lamps and the animals                                                                                                                                                                                                                                                                                                                                                                                                              | Braces by the south glass. The moose calf and the tops of the upper frames are read to about 0.3 m                                                                                                                                          |
| Library atrium, Floors 2 to 4 (`library-atrium`), only in the walk                                                  | Photographs fitted together in January 2027 (1 pixel in 600), for the white bands, glazed galleries, round columns, wooden cross braces at both ends, curved beams, struts, glass roof, stair and the name                                                                                                                                                                                                                                                                                                                                                                                       | The rods of the lamps, and the braces' steel ends. The gallery at the north-west is less exact                                                                                                                                              |
| Building 08, link hall at the north end (`link-hall-08`)                                                            | One photograph, good to about 0.7 m along the hall, for the columns, struts, glass wall and curb; two from the head of the stair for its solid sides, the glass railing with a wooden handrail and the board ceiling                                                                                                                                                                                                                                                                                                                                                                             | Upper ends of the struts (0.5 m), the beams under the roof, the white casing, the slope of the boards                                                                                                                                       |
| Sport Centre field house (`field-house`)                                                                            | Two photographs, good to about 0.3 m, for the birch wall, its windows and bays, the north wall and its pads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Height of the mats on the north wall                                                                                                                                                                                                        |
| Student Street (07-141)                                                                                             | Six photographs with cameras fitted to the drawing, for the stone piers, arches, high windows, struts, board roof, skylight strip, fronts, band wall, lamps and slate bands                                                                                                                                                                                                                                                                                                                                                                                                                      | The west side stands 0.36 m further west than the photographs say, on the drawing's own piers. The shape of the plywood between the skylights, the number and spacing of the cloths, two posts of the west fronts, both ends to about 0.8 m |
| Ceilings of the Building 07 hallways (07-203)                                                                       | 60 photographs of December 2026 with solved cameras, laid flat on the ceiling: the edges, wide and thin joints and round lamps                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Height 3.3 m. The strips run parallel to the walls, and the photos lean up to 0.2 m to either side of them. Two stretches that no photo looks up at follow the piers                                                                        |
| Their ends, and the lounge by 7-239 (`ceiling-hall-07-east`, `-west`, `ceiling-walk-07-south`, `ceiling-lounge-07`) | The same photographs: the bend, the wing to the courtyard, the slanted joint, the lamps and the lounge's height                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The wing past 4 m from its bend, to 1 m along it. The west end, past the Cashier, to 1 or 2 m                                                                                                                                               |
| The recess beside the Cashier (`recess-07-cashier`)                                                                 | Photos 271 and 272: a wall over it from 2.35 m, and a flat underside. The places are the building plan's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | How the underside goes back to the door                                                                                                                                                                                                     |
| Building 07, from the lounge to the lift (`ceiling-corridor-07`)                                                    | 27 of the same photographs, laid flat on the ceiling: white tiles at 3.2 m, their edges and eight strip lights                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Building 07, round the lounge and the lift (`b7-lounge`, `b7-corridor-wall`, `b7-lift-wall`, `b7-stair-236`)        | Photographs of December 2026, most places from two or more of them to 0.1 m: the steel frame of the shutter, round columns, slate, mats, the hanging sign, notice boards, the lift's doors, the door under the stair and its wall lights                                                                                                                                                                                                                                                                                                                                                         | The shutter is only its frame; the pilaster in the corridor to 0.3 m                                                                                                                                                                        |
| Building 06, Floors 2 and 3, and over the stair 07-236 (`ceiling-06-2`, `ceiling-06-3`)                             | The same photographs, laid flat on the ceilings: heights to 5 cm, each wood panel, the lamps, beams and trim to 0.15 m. Between the two doors of Floor 2's hallway the order of the panels is a guess. On Floor 3 the panels lie on a grid of 0.61 m that meets the plan at the end window, the corner by the lift and the doors; one more light in photos 134 to 147 is a reflection in the glass over the doors. Floor 3's ceiling is 2.98 m over its floor: 14 later photographs in four places give 2.91 to 3.02. `clears` takes out the flat roof plate of the closed building just over it |
| The bench under the lounge windows, Building 07 (`window-bench-07`)                                                 | Photographs 4, 48 and 337 to 339 of December 2026 for its height, the plan of the building for its place; its depth is good to 0.1 m                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

The animals in Building 10 are plain figures of our own with few faces. The wall picture there is a panel of four plain
colours in its place, the banners in Building 03 are plain white cloths, and the cloths in Student Street, in
plain colours too, are switched off: none copies the artwork. Sign boards are blank.

In photographs the upper storeys of Building 03 stand 0.4 to 0.9 m lower than `wall-storeys.json` puts them. That has not
been changed and should be measured.

The atrium's floors are 4.233 m apart but their drawings stand 3 m apart. `floors` moves the hall down to the drawing
on show, so what is over that floor has its true height above it. Fronts are left out where that floor's own drawing
has the walls.

In Buildings 09 and 10, `h` starts at the hall's own Floor 1. The photographs put the floors of both 4.05 m apart
(Building 10: 4.04 with an error of 0.07; Building 09: from the walkway to the ground floor). The drawings stand 5.4 m
and 3.4 m or 3 m apart, so `floors` puts the hall on the drawing on show, as in Building 03. `wall-storeys.json` has
4.4 m for Building 10's outside walls. That has not been changed and should be checked.

- **Student Commons.** The camera stands on the walkway of Floor 2 at the west end and looks east. Most points of the
  floor drawing fall within 2 pixels of the photograph. The far gable, which the fit did not use, meets the measured
  roof to 0.1 m. The four seats are 6.6 m apart and each carries three struts. Seven of the twelve strut heads are in
  sight. A fifth fan could stand behind the camera. The west bridge and the wall behind it were not seen. The roof
  beams stand 0.56 m apart all along the hall; only the twelve over the struts are drawn, so that the roof does not
  hide the floor.
- **Student Commons, Floor 2.** Three slots along the concrete wall, with glass guards and dark handrails. The photograph
  does not show the openings themselves; the far slot's ends are good to about 1.5 m.
- **Building 10 atrium.** The first photograph looks from the north gallery of Floor 2 to the south-west, the second
  from the ground floor to the north. Both are from UNBC's page on the opening
  (<https://www2.unbc.ca/node/6801>). Windows on three floors of the west wall come out the same size to 0.05 m, which
  supports the height of the floors. The columns of the two rows were placed by both. Later photographs have the east wall and the lamps. The
  raised glass roof in the middle was seen but not measured, so the steel stops at the roof beams.

Solid parts over the floor on show are thin. Walls, windows and railings over it are see-through. The floors of the
upper galleries are left out for the same reason. `hallFrames.test.ts` checks this.

Two stairs are in `indoor-halls.json` with their steps (`swaps`) and railings: 07-236 (dark grey steps) and 06-309
(carpet and timber steps). Photographs show both from bottom to top, and were laid flat on the sides of the stairs to
measure them. Both have railings on both sides: four red bars, flat posts that stand square to the slope and upright at
the landing, and a round wood handrail 1.02 m up on 06-309 and 1.06 m on 07-236. The bars, landings and slopes hold to 0.1 m, the posts between to one
step. The steps and landing of 06-309 are where the drawing has them. In the walk it also has its beam of boards, laminated post, birch panels,
metal step edges, globe lamps and wall lights, each measured in two or more photographs; the cords of the lamps are assumed. The drawing gives 07-236 four steps too many and
its landing 0.6 m too high, so `flights` moves its steps: 10 up to a landing at 1.70 m, then 19. The edges of the lower steps
were fitted in two photographs from the foot, and three from the side have the landing; the 19 are what is left of the 29.

A third, the stair by 06-318 (`stair-06-318`), is the mirror of 06-309 about the middle of the theatre. The drawing has both, 0.1
to 0.25 m from a mirror image, with 06-318 0.24 m wider and one step less. It has the steps, railings and wall of 06-309,
fitted to its own edges, and `flights` moves its landing down 0.18 m to the other's. Photographs show it only through its glass, from
the end by the lockers: four of them measure its globe lamps and the wood head of that screen, 2.82 m over the floor with a
plain band above it. The raised ceiling over the stair, the lamp cords and the head of the other screen are taken from
06-309 and from this screen. In the walk both screens have their timber posts and the wood rail outside them, 0.95 m up. The map
shows them whole too: there they are parts of `hallways-06`, because a hall stands at its full height only while the
middle of the map is in it, and one looks at the screens from the hallway.

The window by the table at the north end of Floor 3 of 06 looks into the space over stair 07-236. The drawing had floor there. The
fix `open` in `plan-fixes.json` takes it away, so the walk shows the stair under it, and `stair-07-236` has the steps, railings and walls
that the map shows through the opening. The rail across that window is one board, 0.15 m high, 0.8 m over the floor and 0.1 m
longer than the frame at both ends: six photographs laid flat on the window agree within 0.05 m.

The lounge on Floor 3 of 06 has its sofa, three armchairs, tables, whiteboard and the strip of wood along its wall where
three or four photographs from two sides put them. Heights of seats and arms are assumed.

Places where photographs and the indoor drawings differ, not corrected here:

| Place                     | In the photographs                                                                  | On the map                                  |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| Stair 07-236              | 29 steps, give or take one                                                          | 33 in the simple look, 29 in Real materials |
| Stair 06-309              | 26 steps: 13 to the landing and 13 over it                                          | 27 in the simple look, 26 in Real materials |
| Building 07, Floor 1 hall | Timber and glass shop fronts; two or three more round columns by Enrolment Services | Plain walls; those columns are missing      |
| Winter Garden seats       | 6 rises of 0.5 m                                                                    | 7 in the simple look, 6 in Real materials   |

Not drawn, because no photograph lets us measure them: the inside of the Agora, the lounge 07-178
and furniture. The Winter Garden, Student Street and the hallways 07-203 have their ceilings, which show only from below.
The other halls leave theirs out. The map draws a hall only when something of it is within 1.7 m of the floor (`stands` in
`hallMesh.ts`). A ceiling, or a wall over an opening, hangs from walls that the map cuts, so it would float over the rooms.
What comes with a theatre's steps (`shows`) stands on those, however high.
The walk has them. A test lists them.

`room-names.json` calls 07-141 "Student Services Street", from the letters over its south counter. "Student Street"
still finds it.

**Ground that stops short.** The walk west of the Teaching Laboratory (`teaching-lab-path`) runs on under the edge of
the upper plaza, so nothing shows between them, and the gravel behind the Power Plant opens on to it. A surface that
meets a deck or a door goes a little under or up to it. `campusRoads.test.ts` lists the few ends that may lie inside a
building's outline (`ends`), because the outline is larger than the building there.

**Places nobody looks for.** The packaged directory also lists the ends of the ramps, passages and plant.
`hiddenPlaces.ts` is the one list of them. Its `points` are no place at all: no search, tap, label or count has them,
and an old link opens the listed place beside them. The lobby 06-214
is one of them, because it has no edge of its own to show. Its `byNumber` words (corridor, vestibule, "Comm", "Mech"...) are
found only by the room's number. `between` keeps stretches of outdoor path, such as "south approach", out of the
search until the whole name is typed. Directions still use all of them. `hiddenPlaces.test.ts` reads the whole
directory and fails when a new place has a name that is no room number, or a word such as "landing" or "node".

**Parts of a hall that are switched off.** In `indoor-halls.json`, `"shown": false` keeps a part's measurements and
takes it out of the map, the walk and the 3D engine. The flags in Student Street have it; take it away to hang them
again.

#### What stands and what opens

The main buildings are one model with several floors, and most buildings have only some of them. One rule says what an
open floor shows: a part of the buildings that has the floor is opened, and a part without it stays whole, roof and all.
The ground, paths, decks and other outdoor pieces stay where they are. This holds for the basement as well, where only
Buildings 05, 09 and 10 open.

- `buildingParts.ts` has the parts: each one's floors, and its area on the plan. The first area that holds a place wins.
  When a building gets a storey, or a storey gets its first room, change the part there. A test fails for a room whose
  part does not have its floor. `06-north` is the end of Building 06 over the stair and lift that come up from Floor 1:
  while it was part of `06`, it stood whole over them and the stair went through its wall.
- The graphics card has 32 numbers for the parts and the sides between them. Sides that open and close on the same floors
  share one. A test fails when there are too many, as the 33rd would open and close with the first.
- `inParts` gives every triangle of the closed exterior its part once, when the model is made. A roof over two parts is
  cut at the border, and gets a side down from it for when only one of the two is standing. The exterior layer then
  picks the parts by number on the graphics card (`groups` in `sceneLayers.ts` and `coloredVertexLayer.ts`). Nothing is
  copied for a floor, and the look, the year view and the doors work as they do on the closed campus.
- The floor is drawn over the map with a depth of its own. `standingWhole` gives it the buildings that stand, so it
  stays behind them. The site's separate buildings are in that list too.
- `floorOutside.ts` takes what the floor's own drawing has at a standing building out of it, so there are never two.
  The phone app has no closed exterior and keeps the drawing's pieces.
- `basement-slab.json` is Floor 1 of the three buildings with a basement, as a plain slab round its rooms. The map's
  grass is higher than the basement and showed there without it. `lab-slab.json` is the same for Level 1 of Building 11,
  under a Level 2 that is much smaller: it follows the outline of Level 1 in `facility-cells.json`.
- The ground is up to a storey above some floors, and a floor is drawn over it. `floorSurround.ts` gives an open floor its
  sides: walls of earth from the floor up to the ground outside, read from the map's own terrain. From inside they are
  what you see beside the rooms. From outside, half a metre out, they only hold their depth, so the ground hides the rooms behind it and the
  floor no longer slides over the grass as the map turns. It also closes the shafts and wells that a floor's drawing
  leaves open, where the grass showed inside the building. The lines and gaps are in `floor-outlines.json`, made from the
  rooms and slabs of each floor less the parts that stand whole. Make it again when a floor's outline changes.
  Beside 08 and 10, whose Floor 1 is a metre higher, the sides are measured from that floor (`up`). Its
  `wells` are dug places beside a floor, where the ground's height is taken from past them.
- Seen from the side, there was also grass under what stands higher than the floor beside it, like a ramp or the Floor 1
  of 08. So the `gaps` of Floor 1 run on under those, and up to 0.9 m under the lower floor. They lie 0.35 m under the
  floor beside them, whose height over the storey's lowest slab is the seventh number, in decimetres. Any lower and they
  show past the walls outside. A seventh number below zero is the floor of a hall that the closed exterior has no slab for, like
  the Agora's entrance seen from Floor 2. Where a higher gap ends beside a lower one, `freeEdges` finds the edge and a side
  goes down from it, except by the outline, where the outside walls close it and it would show from outside. `drops` are
  the sides of such a hall, `x, z, x, z` and how far down they go, all in decimetres. `floorGround.test.ts` names the cells that nothing closes. The `gaps` go up to 10 cm past
  the walls, so they are drawn 0.3 m behind their place (`GAPS_BEHIND`). None may lie outdoors, as some did
  round the First Nations gallery and on the outdoor stairs beside 07.
- From outside, nothing under an open floor may show. `floorSurround.ts` hangs a strip from the floor along its whole outline that
  only holds its depth (`hides`), and `underFloors.test.ts` looks under every floor from outside, at two angles, for what no wall
  hides. It has a limit for each floor, for the few lines of sight that slip in between a cut wall and the outside
  wall. The same file looks down through every hole in an open floor and asks that something of the building is behind it,
  not the grass (`OPEN` has its limits). Look at the place before you change a limit.
- The ground hides the slabs of rooms that lie lower than it only with Floor 1 or the basement open. From a higher floor one
  looks down into those rooms, and the ground covered their floors. `rootedWalls` gives the three sets: with the
  campus closed, with the lowest floors open and with a higher one.
- What stands outdoors is drawn once more over the floor, which knows nothing of the hill or the roof in front of it. So
  the wall that holds up a hill showed through the hill, and the dock's steps through its canopy. `hides` in `floorMesh.ts`
  is what is on the map already, for its depth only: the ground round the pieces that go down into it (`dugIn` in
  `outdoorPieces.ts`, `groundOver.ts`), and the roofs, decks and walls below the cut of the buildings that are open
  (`shellUnder`). `groundOver.test.ts` fails for a piece more than 0.6 m in the ground that is not in `dugIn`.
- `exteriorWalls` has the strips of `raised-walls.json` on Floor 1, down to the lowest slab. Without them, what stands in the
  rooms of 08 and 10 and the fill under them showed through the outside glass.
- The seats on a terrace of the buildings are left out while Floor 1 or the basement is open, as the terrace is gone.
- `behindBuildings.ts` leaves out the names, lifts and marks of an open floor that are behind a standing building, and
  a click on that building does not reach the room behind it.
- On the basement, the upper walks and the outdoor paths on them stay on show (`pathsShown`).

#### Faces in one place

Two faces of different materials in one plane flicker as the camera moves, because the graphics card finds neither nearer.
`facesTogether.test.ts` looks for them on the outside of the main buildings, 11, 14 and the site's buildings, and keeps those that a camera
can see: less than 3 mm apart and at least 0.03 m² in common. The ones known are in `faces-together.json`. A new one fails the test. To put one right,
move or cut one of the two faces. Then write the list again, which should only get shorter:

```bash
FACES=write npx vitest run src/pages/dev-indoor-maps/facesTogether.test.ts
```

It looks at shapes, not at pictures: it does not see a texture that changes with the zoom, an open floor's own drawing, or
ground that comes through a wall (the test of `campus-floor-ground.bin` looks for that under Floor 1).

#### Exterior and cutaway geometry

The default reader is `../reviter/lib/reviter/convert.ts`. Pass `--reader`
with the path to the same module in another checkout if needed. Regenerate
after changing the model, pinned visitor, original alignment or City outline.
Review the origin, rotation, levels, stair runs, railings and openings before
updating the file digest in `revit-reference.mjs`. Run the campus ground
tests and check **Campus → Agora steps** and the campus zoom journey.

1. The local reader checks the RVT digest and selects native model faces.
   Category bounding boxes can cover entire courts, so they never define
   the shell. The reader converts project feet to visitor millimetres with
   the same origin and rotation as the indoor drawings. It pipes selected
   faces and opening positions to the compiler in memory. Only the
   exterior goes into `campus-exterior.bin`.
2. Preserve the slab tops at 4.4, 7.4, 10.4, 12.3, 13.4 and 17 m above
   Floor 1. Add the sloping roofs, including the curved theatre roof on
   06 and the glazed roofs on 03 and 05. The theatre roof reaches 13.85 m
   above Floor 1. It shares the surrounding 12.3 m slab's map colour with
   light shading on the slope. Vertical walls and supports are simplified.
   Where the model has no roof, use the occupied visitor floor
   below it. The storeys in the model are 3 m apart. `photo_roofs.py` sets the
   roofs of 03, 04, 05 and 08 and the sloping Dining Hall at the heights
   measured below. Close door seams at 30 cm and remove narrow drafting strokes
   so frames and mullions do not become full-height walls.

   The long glazed walk beside 04 uses the native faces of Revit roof
   1848155, the curtain panels and their mullions. Its rectangular roof
   reaches 7.96 m above Floor 1. Remove the visitor's drafting strokes
   around the glazing before extruding the walls.

   Reviter finds no native surface for the glass at the low corner of each
   end of that walk, panels 1849136 and 1850389. `walk_panes.py` adds it to
   the exterior and to Floors 2, 3 and 4.
   [The indoor map's corrections and the Revit model](indoor-maps-revit.md)
   compares this and the other corrections with the model.

   A selected floor looks down into the hollow exterior through its halls and
   stairwells. `open_halls.py` clears the scraps of slab there and draws the
   nearest floor below, with the sides of the opening. `0xa9c3ce` marks what
   it drew, so a second run changes nothing. A full rebuild runs both scripts.
   `wall_posts.py` leaves out a window pier under 260 mm wide that stands
   alone over such an opening, because no floor or glass is drawn round it.
   Run alone, neither needs the model. Then run `wall_posts.py` and
   `photo_edges.pin_shell`, because both of their files name the exterior
   they were made from.

   In `prepare-exterior.py`, `VISIBLE_FROM` maps each retained structure
   to the first visitor floor that shows it whole. The 04 walk and the
   two Agora skylights start on Floor 2. The 06 Conference Centre roof
   starts on Floor 4, above its occupied floors. Add a named span of
   exterior faces and an entry in this table to keep another structure.
   The compiler copies those faces, at their original heights, into the
   shared pass of each applicable floor. This avoids a separate request
   and keeps the roof visible in either theatre mode.
   Those copies are the drawing's own shapes. Where `outside/` has a
   newer one, `floorOutside.ts` takes the copy out as the floor loads and
   puts the newer one in, so the two never stand in one place. A group
   says so with `whole`, which also keeps it whole above an open floor.
   `feet` is an area where the floor's own walls and plates of Floor 2 or
   higher go too. Give both to any new group that redraws such a copy.

   A building that does not have the open floor is not cut. See "What
   stands and what opens" below.

3. The Revit Floor 2 slab includes outdoor paving. Use the occupied plan
   below it and the slab returns around the Agora stairs to keep the
   Bookstore and the rooms in 04 covered. The link between 04 and 08
   has passages on Floors 2 and 3. Leave the ground beside it open.
   At the courtyard edges, recover missing pieces under 20 m² where the
   native slab meets a terrace guard. This includes the notch beside 08.
   Keep the 60 mm clearance around the 09 flights outside the slab so the
   top landing touches the walk. Cut the actual stair footprints as before.
   Close enclosed shaft holes smaller than 40 m² and holes at least
   80% covered by modelled roof faces with 10 cm edge tolerance. Keep
   the native openings in the internal floor slabs for the cutaway.
4. The 04 stair has 13 treads, a 3 m landing and seven more treads around
   the turn to the 4.4 m walk. The curved Agora stair has 34 horizontal
   surfaces including the 13.84 m² central landing. Select the Revit tread
   tops at the riser intervals and cut their footprints out of the shell.
   The twin skylights use the glazing footprints and 7.2 m ridge elevation.
   Beside Building 05, run 1821222 climbs 32 risers of 137.5 mm to the walk.
   Its 17th surface is the 9.43 m² landing. Keep the turn at the top
   and select the whole-millimetre tread nearest each rise. The two
   exposed flights on the curved 07 terrace (1728666 and 1727073) link
   the 3 m landing and the 4.4 m deck. At 09, runs 1523100 and 1523104
   climb from −1 m to the deck via landings 1523106 and 1523152.
   Sixteen exterior railing assemblies supply the posts and rails around
   the walk and stairs, including assembly 1824743 on the
   courtyard side of 05. The curved stair has guards on
   either side of the upper opening and no centre rail in this model.
   Three more assemblies (1856525, 2487911 and 2487297) follow the
   courtyard perimeter and walkway between 08 and 09. Assembly 1896481
   guards the terrace at 05. Draw them in both the exterior and Floor 2,
   keeping the native gaps beside the stairs.
   See the [Research Laboratory photograph](https://commons.wikimedia.org/wiki/File:UNBC_Research_Laboratory.JPG)
   for context. The rail positions come from the registered Revit model.
5. Around Agora, follow the walk slab and the low projecting bay. Project
   the oriented bounds of Revit curtain panels, windows and doors onto
   nearby parallel exterior walls. Clip each opening at the wall ends and
   keep its sill and head heights. Glass colours, pane divisions, frames
   and handles are illustrative. These details have no effect on indoor
   routing, slope or access information.
6. On the parking side of 03, fit glazing to each upper storey and keep
   Revit door 293248 and the opening below lintel 2486787 on the ground
   floor. The small projecting roof is absent from the Revit slabs.
   Use the projecting edge of City outline 187676 and the lintel to
   draw an open canopy at the 4.4 m slab elevation. Its 20 cm thickness
   follows the surrounding slab. The main exterior rebuild uses no
   LiDAR footprints or height grids. The two roof heights of 10 are the
   only LiDAR numbers in the model step (**Roof heights from photographs**).
   `lidar_roofs.py` then draws the surveyed roof shapes (**Roof shapes from LiDAR**).

   Every other window and door on an outside wall gets one plain pane at
   its Revit span. `plan-windows.json` then moves the windows to where the
   floor plan drawing has them. On 03, 04, 05 and 08 it moves up with its storey. The
   panes are added after the parts retained for the cutaways.

7. Keep the internal Revit slab surfaces at 4.4, 7.4 and 10.4 m for the
   3D cutaway. The atrium in 03 looks down to the 4.4 m slab. Courtyard
   ground and the actual stair openings stay clear at every level.
8. The smoothed terrain can hide steps, walls and low roofs. The drawing
   places exposed surfaces between `common` and `solidEnd`. The renderer
   replaces terrain depth at those pixels and then draws the complete
   model. Buried wall bases remain outside that range.
9. `floor_details.py` writes a compressed `floor-details-*.bin` per
   public drawing, including the SHA-256 of that drawing. These files
   contain room outlines in millimetres, stair geometry below the cut,
   guardrails at the landing and the glass between the Building 10
   bridge mullions. The glazing follows the 610 mm cut wall. Where an
   upper return hides a descending flight, the floor renderer omits the
   overlapping upper triangles after the landing. The selected floor
   and its details load together. Changing floors retains the previous
   drawing until its replacement is ready.

   At 07-301 the spiral crosses the arriving stairs midway through the
   curve. Keep all 23 treads of run 1717004 on Floor 2. The risers join
   the two shared endpoints of successive treads. Floors 3 and 4 show
   only the portion of that same run above their cuts. The drawn risers
   do not imply an additional stop.

   `stair_walls.py` restores 39 stair enclosures from the low wall
   sections on Floors 1–4. The Plaza recess is closed to the ends of
   the two curved returns. Exclude thresholds, treads and existing
   walls from new faces. Check the registered walking lines for
   intersections on each slab. Some turns near the Plaza and 07-S205
   pass close to a jamb. A clear line alone cannot establish accessible
   width.

   The 10 atrium links use the visitor projection for their continuous
   glass cuts. Retire opaque wall triangles wholly inside the glass and
   frame band. Preserve the ground-floor returns and doorways. At
   10-1572 three native basement walls reach the split-level slab. The
   ascending stair by 05-126 uses landing 1305763 and a closing riser.

   On Floor 1 the unnamed finish north of 07-751 shares the staff tint.
   `EMBEDDED_COLUMNS` lists the four reviewed partitions in that wing.
   Replace only the adjoining room blocks, retaining jambs and updating
   the picking rings. Preserve the route graph and structural model. The renderer skips retired triangles when assembling each
   index range, including the flat and stepped variants.

   The display build also checks for corresponding round recesses on
   opposing room faces. It requires a supporting plate, a 90–205 mm
   partition and a clear footprint. For a single recess the registered
   low cut must show one column covering the indentation with walls
   meeting both ends and no nearby door. The room mesh must separate
   cleanly from its neighbours. An adjoining room, stair, corridor or
   incomplete slab keeps the recess in review. Only the display finish
   and matching pick outline change. The column remains in the model.
   Reviewed exceptions live in `room_partitions.py`, `room_corners.py`
   and `wall_joins.py`. The 15 joins from review `dac2af1e4331978b`
   live in `reviewed_joins.py` (11 on Floor 1, two on Floor 2 and two
   on Floor 4). Rebuilds check the original recess shape and room keys.
   The Printing Office and 09-330/340 keep one surface each and all
   selection keys. The 05-484 finish spans the existing glazing post.
   These display changes leave the structural model, floor support,
   openings and navigation graph intact.

   Blue and red circulation finishes extend across exposed slab to an
   opposing room or wall. The ordinary limit is 220 mm. Deeper reveals
   up to 700 mm require a parallel overlap at least as long as the gap
   within 5 mm. One final pass closes narrow returns between a new strip
   and the original walk. Slab holes, stairs, walls, rooms and the opposite
   circulation colour are excluded. On Floor 1, `room_fronts.py` aligns
   the reviewed 07, 08 and 10 room fronts and picking outlines. Across
   the floors, extend the adjacent walking finish over confirmed column
   footprints on the slab. Boxed posts require a matching neutral inset
   on the measured grid or a centred column on the level below. Where a
   round support interrupts a straight slab edge, tint only the solid
   section inside the line of the adjoining floor. A room hole must match
   a native column to 15 mm on the same slab, with no overlapping barrier.
   The sole reviewed exception is the 750 mm hole in 10-B512. The DWG
   shows a 700 mm square against the wall return. The model sections at
   −1000 and 0 mm both match the full cutout to 2 mm. Preserve the return.
   Use the exact top triangles for its cap and retire the corresponding
   pick hole. Keep the actual obstacles in the routing data.
   At the Building 10 atrium, separate the glass cap from the top of
   the wall by 12 mm so the two surfaces draw consistently at an angle.
   The web campus map starts with **Floor → Show room doors** and
   **Frame passage doors** on. The first switch controls the small blue
   room sills. The second switches hallway, stair and entrance panels
   between wall height and flat sills. Both are display choices. The
   same doors remain available to the route solver and room picker.

   In `door_display.py` match a sill to its registered opening on the
   same split level. Check both room records for a destination and retain
   stair and shared circulation doors. For deep reveals match the full
   door footprint and width before shifting the panel to the model axis.
   Keep the geometric threshold test as the fallback. At each passage
   use the native low wall sections within 1.4 m on each side, with short
   110 mm display jambs for glass. Clip to the slab and exclude other
   openings, raised rooms, stairs and existing walls. If a solid covers
   more than a fifth of the panel, retain the flat sill. Alternate
   indices share the cutaway vertex table with the vestibule choices.
   At 09-200 both entrances have two doors. In `circulation_surfaces.py`
   match all five model openings to the visitor sills. Keep 09-205 on
   the room switch. Append the two inner doors and their short partitions
   after `passageDoors.joinedEnd` so joining the vestibules removes only
   those dividers. In `entrance_surfaces.py` use the verified shared
   thresholds for the other six entrances to 09-235, 09-292, 07-212
   and 07-238. Keep the projection booth off 09-235-2 on the room switch.
   Field uses the same entrance sills at floor level.

   On Floor 2 the visitor lacks the two thresholds at 04-238 and the
   one between 08-216 and 08-217. Replace the continuous outer wall at
   04-238 with the measured returns. Draw each sill in the common pass
   and its raised panel in the optional pass. The outer double door has
   only one confirmed indoor side. Keep the existing access rules.
   At the library bridge to 05-306, the two thin slots in the wall
   describe a single door. Use its full width between the jambs.
   For the lines of the older plans of the Sport Centre and Forestry Lab, test both sides of each CAD
   opening for a room and supported floor before hiding its marker.
   Keep exterior and stair openings visible. The six separate building
   plans use the existing interpreted spans between labelled regions.

   **Floor → Vestibules** defaults to **As drawn**. **Separate rooms**
   raises the 36 bounded, floor-level vestibules on Floors 1–4.
   **Join adjoining rooms** groups eight with their rooms and three with
   adjoining corridors or a lobby. The three passages stay at walking
   height. The other 25 remain open. Every join in `vestibules.py`
   needs a shared door on the same level and a matching connection
   in the native model. Each entrance
   retains its own search and route key. The optional indices reuse the
   cutaway vertex table and leave the original floor and theatre passes intact.

   The shared cutaway follows the reviewed shaft walls at all 32 stops.
   Lift 03's car is the walled box beside the lunch room, and its door
   opens onto the lift hall. The small return across that hall, by the
   railing, is not part of the lift. For the other eight shafts, choose
   the low cut at the physical lobby elevation. Building 04 starts at
   +1 m and the conference lift changes facing. Preserve the opening
   toward the route node.

   For the cutaway, show the posts within 150 mm of doorways as simple
   blocks. Keep rectangular faces on their own axes and align round
   posts to the nearest door. If a new corner falls within 10 mm of
   a walking line, try 85% of the measured width and depth. Keep the
   original profile if the smaller block still conflicts. Join split
   pieces only where a wall fills the gap. The cap sits 10 mm above
   the room tops, clear of doorways and treads. Room selection and
   routing retain their measured geometry.

   Keep the three raised sections beside 07-203A. At 07-116, replace the top
   and the matching selection ring together. The thin strip along the
   partition belongs outside the office. Keep the two office corners
   separate and leave the physical column in the routing model.
   For stairs, extend the blue finish only across supported slab next
   to the flights or around the rim of a stairwell. The 09-S301 turn
   is a separate slab at 3 m. Project it into the visitor drawing on
   Floor 1 and use the native flight coordinates on Floor 2. No drawing
   addition creates a walkable edge or grants access to another storey.

   The visitor puts coloured floor paint 25 mm above each slab, below
   the raised room tops. After the display corrections, `selection_surfaces`
   records the covered cell indices and clips partly exposed floor shapes.
   The indices stay stable for reviewed joins. At an angle the pointer
   intersects both the top and the vertical sides, so a tap on the front
   of 06-397 selects the same meeting room as a tap on its label. Real
   shared suites still resolve to the closest numbered destination.
   Web and Field exclude stair identifiers such as 04-S102 from room
   surfaces, point targets and place search. Keep their directory keys
   for routing and shared links. A room containing stairs such as the
   Plaza or the Lower Dining Hall remains selectable.

   The Floor 1 Rotunda (04-124) keeps its name on the map and its
   hallway connections. Web and Field omit the room target, label hit
   area and search result. Other floors keep their own room identifiers.

   In `facade_details.py`, replace the short wall fragments around the
   Rotunda on Floors 1 to 4 and the two McCaffray curves with arcs
   sampled at most two degrees apart. Join the straight partitions to
   the arcs. Keep the end of 03-015 at its transverse partition in both
   the room and the paint below. The taper behind 03-021 is enclosed
   construction. Match each exterior panel to its host and floor before
   cutting the wall. Test the path endpoint against the combined visitor
   and detail geometry, including doors already present in the visitor.

   The low wall sections close two small bays between 03-011 and the
   facade. The diagonal return at 07-100 meets the vestibule post. On
   Floors 2 and 3 the two radial faces across the Rotunda stair are slab
   ends. Leave the landings open between the curved guards and keep the
   well closed on Floor 4. At the rear terrace the outward door swing
   conflicts with a continuous model wall. The corridor trace stays
   inside and there is no confirmed walk to the outdoor network there.

   For deep passage recesses such as 04-245, `door_display.py` checks
   the clear span perpendicular to the model door normal against the
   tile corners. The raised panel goes across that span. Keep the two
   jambs clear of the path and the flat sill available when panels are off.
   The visitor also projected the deep 04-245 panel onto the outside
   wall on either side of a post. Remove the same false panels on
   Floors 2 to 4, keep the actual exterior double door and draw both
   stepped returns on Floor 2 as solid wall. At 04-S202 the centre
   guard follows the gap between the two runs. Keep both stair mouths
   open beside 04-246. The earlier inferred 1.42 m crossbar intersected
   the first rising tread.

   The wall cavity at 07-100 is closed and its display anchor moves
   inside the vestibule. Both 07-100 and 08-156 can be found by searching
   for outdoor access. Their indoor routing keys are unchanged. A new
   exterior route would still need a checked link to the trail network.

   `room_walls.py` checks all five floors against the same RVT and
   registered native regions used for number recovery. It finds numbered
   areas where more than half of the matched footprint is flat. It uses
   the wall and column material 0.1 ft above each local slab and retains
   pieces reaching the 610 mm cut. Existing blocks, thresholds, measured
   door openings and stairs stay clear. The optional local report lists
   1, 34, 37, 18 and 13 nearby areas respectively on B and Floors 1–4.
   Shared walls can appear in more than one row. Some regions also
   contain corridors or stairs and remain open.

   At the outer edge a few projecting walls had a detached front face.
   Reconnect both sides at the visitor's 190 mm width only where a
   continuous Revit section follows each side to the facing wall.
   For straight runs, require two opposing end faces within 225 mm
   along the same axis and one continuous Revit section through both.
   The standard repair covered 41 projections and 95 straight joins.
   Four joins need a different treatment because the nominal stroke
   would cross a stair or a room.
   - At the curved Agora steps, place the front of the cut wall at
     Revit wall 309254. Take the display thickness towards the hall
     and allow 2 mm for the independent rounding of the wall and stair
     run 1460781. Retire the original front in both theatre modes.
     Where the original front stood, intersect the first two Revit
     tread tops with the space left clear by the wall and visitor steps.
   - Along 09-334 and 09-354 on Floor 2, replace the fragmented inner
     wall at all three joins. Check the full span between panels 1523075
     and 1522949 against the low Revit section, including the intervening
     piers. Finish at the adjoining pier of wall 1521704. Keep the outer
     wall and clip the sill to the edges of the coloured rooms.

   Only whole triangles of the replaced wall components on the matching
   storey are omitted. Check continuity along the resulting wall and
   verify that the adjacent room tops and stair treads remain visible.

   On Floor 1, 07-252, 07-249 and 07-253 share one connected native
   region. The Printing Office uses that region as a 600 mm display
   block. Each number can select it. Preserve the partial walls, both
   door openings and the passages between the numbers. The web search
   uses the existing 07-252 entrance. This changes no routing data.

   The visitor draws the six side ramps of 07-150, 07-152 and 07-158
   in both theatre modes. Move those faces to **Steps** under **Lecture theatres**.
   In flat mode extend each room top across the aisles to its upper
   entrance. Both parts select the same numbered room. Keep the original
   cell indices for the reviewed partitions and skip the three redundant
   landing cells when picking.

   On Floor 1, `library_bays.py` restores the enclosed bays beside the
   Library lift and 05-155 / 05-152, and four boxed projections along
   05-156. The bays have no room targets. The shared slab beside the
   Library stair carries separate neutral room tops for the L-shaped
   project room 05-135C and support room 05-116. Their selection areas
   stop at the columns and the four door thresholds on the drawing.
   `agora_lounge.py` restores the two 07-217 doors, posts and middle
   divider. At First Nations Gallery (09-214), `facade_details.py`
   replaces the broken inner segments and outer strip with the single
   250 mm curved wall from the registered section.

   On Floor 2, `agora_gallery.py` restores the upper entrances to
   07-212 (07-277 and 07-279) and 07-238 (07-272 and 07-274) on the
   3 m gallery, the projection booth and side doors, columns and the
   adjoining 4.4 m entry. The gallery captions are for orientation.
   On the Agora level 0 and 2 drawing, the side stairs 07-S203 at
   07-212 and 07-S202 at 07-238 connect the gallery and upper landings.
   Keep these short flights separate from the descent into the hall.
   The lift at 07-224 has openings on opposite sides. Both floor
   markers say **Check service**. Access to the theatre through the
   upper doors and lift service still need confirmation.

   On both hall drawings keep the six seating tiers between the two
   17-tread walking flights of 07-S201. Use the registered 5.1 m run,
   shared edges and model rises. The drawings show three walking treads
   per tier and two at the top. The stair stays visible when theatre
   rows are off. A search for 07-220 points to its door under the bank.

   Above lobby 06-202 the local Floor 3 landing is at 9.1 m, while the
   campus floor starts at 7.4 m. Keep both flights and the landing from
   Floor 2 inside the registered opening on Floor 3. The depth pass
   closes the exterior below the split level so only the opening reveals
   the stair.

   On Floor 2, `lecture_lobby.py` supports the 06-S203 landing, lines
   the 06-S201 opening and lift recess, and trims the projecting tops
   of walls from the storey below. The teal lines south of the lobby
   follow the outdoor walk on the deck. At 03-S102, `mccaffray_entry.py`
   uses the intermediate slab, four piers and glazing around the split
   stair. The lower rail and closed risers follow the measured run edges.
   The triangular enclosure has no room number. The adjacent 03-1051E
   storage bay has its own room top and selection outline.

   `door_alignment.py` matches both caps of each threshold to the
   model door on its own level. Fourteen recesses on Floors 2–4 are
   deeper than the distance between jambs. For example, 08-247 has
   a 950 mm opening in a 1,000 mm recess. Store the triangle offsets
   in `deepThresholds` so both web and Field preserve the width when
   drawing the thin sill. Check the raised and flat door settings.

   For the Teaching Laboratory, `teaching_lab.py` restores the
   08-216 opening to corridor 08-202 and the corresponding deep cuts
   at 08-310, 08-340 and 08-360. It includes three double doors to
   stairwells and two doors between labs. Passage frames and room
   sills follow their respective display controls. The crossed bays
   and lift recesses do not accept room selections. The enclosed
   room 08-219 has its own selectable top. No route uses an opening
   solely on the evidence of a DWG door swing.

   `wall_returns.py` checks the remaining seams on each physical slab,
   including the basement. A partition can be missing even when both
   rooms already have raised tops. Use the registered low wall sections
   and the posts that meet them. Clip to the slab, keep the reviewed
   room joins and reserve both door variants, treads, paths and all
   27 outdoor approaches. At 10-3076 the walking line follows the wall
   face to within a millimetre. Keep that wall and trim the contact.

   Compare Building 10's two wings and atrium separately. On 4000W
   check the three sides of 10-S401 and its open door beside 10-4060.
   On 4500E follow the corridor from 10-4506 past 10-4588 to the
   washroom partitions and double doors at 10-4592. The lift backs
   use the glazing sections, which span the opening beyond the slab.
   Leave the lobby sides clear. Field preserves holes in closed wall
   outlines and simplifies only the main walkway paint within 1 cm.
   Neither operation changes room boundaries or the walking network.

   In Building 08 the crossed bay between 08-425 (janitor) and
   08-426 (communications) is an unassigned region of the floor
   plate. On Floor 4 it has no native door or room key. The X alone
   cannot establish a shaft. Use the native outlines on Floors 3
   and 4 and keep 08-427 (storage) separate.

   In Building 10, `centre_washrooms.py` joins 40 cubicle openings
   to 16 numbered washrooms across Floors 1–4. Use the unassigned
   native polygon touching each internal door, excluding disconnected
   pieces. For example, door 2282782 opens into 10-4076. The four
   adjoining stalls belong to 10-4078. The raised tops and selection
   outlines include those bays. Keep the partitions, entrance
   vestibules and routing keys separate.

   The upper floor of a stairwell shows the entire arrival. On the
   lower floor the ascent stops at the turn where the overhead return
   would hide the descent. Check the shared tread positions in both
   views. An inferred flight is a display aid and adds no route.
   - `teaching_stairs.py` fills the missing Floor 3 to 4 flights at
     08-S401 and 08-S404. The DWGs show both runs and their turn.
     The native model ends one storey lower. Repeat its 26 rises over
     3 m, close the landing ends and keep the separate shaft beside
     08-S401 clear. Continue the wall returns up to the door jambs.
   - `centre_stairs.py` registers the returns at the two northern
     Building 10 stairs to the slab edges and restores the 1.4 m
     width on the west side. At 10-S201, 10-S301 and 10-S401 line
     the three closed sides and keep the rail along the open edge.
     Check both directions in a tilted view and the full turn from
     above. At 10-S404 the 3000W and 4000W plans
     share the lower stair's opening. The repeated run includes the
     turn, the sloping guard and the wall behind the tread ends.
   - `campus_stairs.py` repeats the adjacent 3 m profiles at 04-S302
     and 05-S401. At 07-S106 the drawing shows eleven nosings. The
     rise there is schematic and the upper stop is unconfirmed.

   `finish_cutaway` runs the measured repairs before resolving overlapping
   faces. On Floor 3, `lecture_hall.py` also carries 06-S204, 06-S205
   and 06-S306 down to their Floor 2 landings. Keep the sound vestibule
   06-313 and its two doorways separate from the open approaches at
   06-308 and 06-318. The two recesses in the visitor finish of 06-352
   correspond to equipment inside the continuous DWG room boundary.
   The repaired cell serves both the drawing and room selection.

   A door or seat added at display time can share a face with a
   permanent wall or floor. `floorPaint` assigns a depth priority from
   the original drawing colours before applying the night palette.
   `floorMesh` uses that priority in the depth buffer on both web and
   Field, leaving the outline and room picking coordinates unchanged.
   Check the main floors, lab and Sport Centre with doors and seating
   both shown and hidden when changing the material colours.

   In McCaffray Hall, keep the bridge guards clear of the stair mouths.
   The Floor 4 openings and guard returns support two additional runs.
   The DWG shows treads at 03-S304. The continuation at 03-S303 is
   inferred. Both use the profile directly below and remain outside
   directions. `stair_guards.py` also repairs open edges in Buildings
   05, 08 and 10. Guard placement follows the modeled openings and
   has not been surveyed on site.

   McCaffray drawings 0–3 correspond to map Floors 1–4.
   `mccaffray_atrium.py` closes the gallery returns, including the
   glazing at 03-3046B. `mccaffray_rooms.py` keeps the open work area
   at 03-2039 connected while restoring the office and service room
   walls. `mccaffray_doors.py` adds 20 room sills, two inner passages
   and the second exterior pair at 03-1052 where door swings agree
   with registered openings. These do not add public routes.

   In the Research Laboratory, the fourth-floor north drawing cuts
   04-S401 at the turn. Keep the incoming flight and the eight treads
   heading up to that turn. The rest of the return belongs overhead.
   The opening changes at each landing. Line the separate slab cuts
   on Floors 2–4 so the rail stays behind the exterior at an angle.
   Beside 04-411 the glazing and end pier of the lower link belong on
   Floor 3. Follow the Floor 4 wall around the recess to the first jamb.

   On Floor 1, W11 meets the east lobby walk in 09-201 through the
   centre of the double doors. The spur to the theatre crosses a
   separate pair of interior doors, behind a partition.
   The east passage from 09-260 meets the outer double doors beside
   09-267. The plan indicates steps between doors. Check the change of
   level and permission to re-enter before relying on this approach.

   On Floor 2, Revit classifies the tiered seating as stair runs.
   Omit runs fully covered by a slab. After clearing terrain depth,
   restore the deck depth just below the floor tint without painting
   over the walking path. The opening above 07-212 and 07-238 exposes
   the lower floor, the 3 m gallery and its guards. The cut sides are
   simplified along the slab edge. The two auditoriums use the Floor 1
   teaching colour up to the inside face of the vestibule walls.
   The flat view meets the rear aisles at 3 m. Carry the warm finish
   round the vertical sides to the edge of the deck. Keep the
   public lounge in the walkway colour and the stairwell separate.
   **Steps** under **Lecture theatres** replaces the flat tops with the curved rows
   shaded by height. The connecting stairs stay visible.

10. The same script rebuilds the facility rooms with `facility_rooms.py`.
    Each reviewed interior point must fall inside exactly one piece of
    floor after accounting for walls, openings and stairs. A revised
    floor drawing requires a new review before the placement pin changes.

`campusGround.test.ts` casts rays from above to check heights, exposed
steps, sloping glazing and coverage of all labelled positions across the
five visitor floors. Horizontal rays from Agora check visible door and
window panels and gaps between posts.

### Verify missing room numbers

After rebuilding the cutaways, set `UNBC_MASTER_ZIP` to the authorized
local `UNBC.master.reviter.zip` outside the web root and run

```sh
python3 scripts/indoor-maps/prepare-room-numbers.py "$UNBC_MASTER_ZIP" --report /tmp/room-number-audit.csv
```

The script checks the master, RVT and visitor digests. It compares the
drawing labels on B and Floors 1–4 with the active annotations registered
to Revit. The master attributes 370 matches to CAD drawings and one
(10-1046) to a manual entry. Each automatic match requires a native region by
room key and physical elevation on the same campus floor. The anchor
must be inside both footprints and visible on the visitor drawing.
For example, 04-108B is on an offset slab on Floor 1. Keep the master
and local review report out of the deployed files.

Two reviewed points on the shared 10-1040 surface follow the separate
drawing tags for 10-1042 and 10-1046. The latter replaces the manual
point. The generator checks the original manual record and verifies
both points against the visible surface. Both numbers are searchable
and selectable. Only 10-1040 has a public routing key in the suite.

`model-numbers.json` holds the visitor digest, floor, number, display
point in millimetres and any reviewed alias. The five floors gain 65,
165, 117, 53 and 35 numbers respectively. Of the 431 room numbers, 395
lie on room surfaces and 36 have point targets on shared floor tints. The visitor
recognises 21 of the added numbers and PGMaps routes to 46 lower-floor
stops. Four of those stops are stair connections with no room target.
The remaining 368 are searchable map locations only.

The report also identifies 43 stair or circulation records, two aliases,
one retired label, two conflicting records for 07-400 and 13 records
without a verified visible match. Review those against the next master
before adding labels. The web map never infers a number from a neighbour.

### Floor 1 lockers

Choose **Lockers** in the web map or search for `lockers` in **Find a
place** or Field. Try `locker 270` for the angled bank beside 05-177,
or `697-754` for the bank along 07-152. A number without the locker
prefix still searches rooms. The map label and selected marker both
say **Lockers**. Search results and the details for a tapped row show
the full range. Locations are approximate. On the web and in Field, directions
end in the hallway in front of the bank (`hall-spots.json`).

`locker-banks.json` records the 27 orange rows in the 2020 NUGSS Locker
Map. Page 1 covers 1–696 in the Library (05), page 2 covers 697–848
by the Agora lecture theatres (07). Each row retains the inclusive
printed range, building, floor, centre line endpoints in visitor metres
and local slab height above the floor origin. The endpoints describe
geometry only. The sheets do not establish individual locker order.

Register each sheet separately by scale, rotation and translation. The
19 Library and 10 theatre room corners gave root mean square residuals
of 69 and 7 mm respectively. The map uses a schematic 300 mm depth and
the surrounding cutaway height. Keep the rows clear of wall faces,
door panels and published walking paths. Check 617–636 on site before
moving it. The 2020 sheet shows a wall where 05-140B now appears open.
Both clients use the same footprint for drawing and selection. Field
bundles the same file through Metro. The first-person view draws the banks with doors
([lockers.md](lockers.md)). Two doors over each other are assumed. In the walk those of Building 05 are teal, as photographs
show them (`teal-locker`); those of Building 07 keep the map's orange because no photograph shows their colour.

### Library and Building 09 lower floors

Choose **Basement** or search for **Library lower** or **09 lower**.
The Library Level 0 and Building 09 Level 1 drawings share the campus
B view with Building 10. Building 09 Level 2 stays on campus Floor 1.
Keep the drawing numbers, including the offsets between buildings.

These two levels are absent from the pinned visitor. The PGMaps web and
Field cutaways use the local grids in `lower_levels.py`, registered to
the storey above by the shafts and repeated structural walls. The 17 and
46 labels have matching outlines. The map omits the two stair targets
on each plan. The basement datum of 758.7 m
is a display estimate for these two levels. The steps use the same
compressed height as the cutaway. No vertical survey is implied.

The normal floor and number builds append the geometry and numbers.
`place-floors.py` adds three check-service markers. Keep the sources
and room uses private. The door control switches supplemental room
thresholds using `roomSills` in the detail mesh. Passage doors and
landings remain visible with room thresholds hidden.

`lowerFloors.ts` uses the same local axes. The Library lobbies connect
through Floor 1. In Building 09 the lower lift opens on the opposite
side, through 09-117. The four stairs and three lifts each join an
upper route endpoint. Routes to rooms end on the corridor side of a
door. Only the upper leg uses the visitor worker. Keep the step lines
on their respective floors and preserve the worker's entrance exclusions.
Access and lift service need on-site confirmation. Avoid-stairs journeys
use lifts and the strict profile refuses these unverified routes.
Walking distances exclude vertical travel.

The packaged network marks the Agora Conference and Library East lifts as having a floor conflict.
Both have been checked on Floors 1 to 3 (`confirmed-lifts.json`): the reference drawing has the shaft
on every floor, and each landing is at the height of the floor in front of it. Floor 3 of Building 06
is 1.7 m above the other buildings' Floor 3, which is what looked like a conflict. Their warning is
left out of directions and they have the ordinary badge. The packaged directions still take them only
where nothing else joins two places, and the walking distances follow that. Whether a lift is running
has not been checked on site.

#### What directions are unsure of

The packaged directions, our own joins and the outdoor paths all add notes to a trip. `tripNotes.ts` sorts them, on
the web page and in PGMaps Field. A visitor sees only the notes listed there, in plain words: vehicles, outdoor stairs,
reception, permission, the cafeteria shutter and open areas. Every other note, a new one too, goes to `checks` on the
trip. The editor shows those beside a trial walk, and **Check the map** lists the places from `route-checks.json`.
Hiding a note changes no route. "Step and clearance checks" still avoids every raised sill.

**Settled from the drawings.** The curved and side steps between Buildings 07 and 08, and the west steps of Building 09.
Each has six steps of 167 mm for a rise of 1 m and joins a hallway at its top and foot.

**Still to check on site.**

- **46 door sills.** The model has 50 mm at 43 of them, so it is probably the door's stock part and not a measurement.
  Look first at the three that differ: 06-362 (168 mm), 08-156 and 05-S304 (100 mm). The busiest are by 08-S101 (door
  2018182), the west entrance of Building 09 (1951047), 08-216 (2463762, 2311764) and 03-S303 (1069898).
- **Seven ways through.** 03-1101, 03-2007A, 03-2078A, 03-3007B, 03-3073B, 03-3087A and the 05-306 bridge.
- **Four ramps the model makes steeper than 1 in 12 (8.3%).** 04-123 (10.2%), the 07–08 switchback (9.5%), 04-126
  (8.9%) and Building 09 west (8.4%, 770 mm between the rails).
- **Outdoors.** The 35.7 m gap in the trace through Building 4, how the Building 8 bus loop path reaches Floor 2, and
  the entrances listed under Developer, Review entrances.
- **Lifts.** Whether the lift serves the lower floors, and whether Building 11 has one. No drawing settles either.

**How a trip's line is drawn.** The network runs along the middle of each hallway, so its line jogs to the side and
back wherever halls meet, narrow or widen. `tautLine.ts` pulls each floor's stretch straight for drawing only:

- It stays on the same side of every wall and thing on the floor, so it takes the same doorways. It keeps 0.6 m from
  walls, or four fifths of what the network's own line keeps there.
- Steps, ramps, lifts, both ends, and any part where no open floor is drawn keep the network's line.
- A new piece never enters a closed area or one to avoid.
- The metres, the rules and the reasons for a longer trip still go by the network's line (`walked` on a planned trip).
- A plain "Bear left" or "Bear right" is left out where the drawn line turns less than 20 degrees there.

It needs `campus-stats.bin` and `route-obstacles.json`, which load with the first directions. Without them, and in the
phone app, the line is the network's own.

**What stands on the open floor.** The open floor in `campus-stats.bin` is read from the drawing's paint, which runs on
under stairs, rails, thin columns, lockers and walls that stand free. `route-obstacles.json` lists those by storey, for
lines drawn straight across a hall. A flight with 2.2 m of headroom is left out from there on. Furniture is not in any
drawing. Run this after the floor details, the lockers or `campus-stats.bin` change (under a minute, no model needed):

```bash
python3 scripts/indoor-maps/route_obstacles.py
npx vitest run src/pages/dev-indoor-maps/routeObstacles.test.ts
```

Check a lift with `?from=05-003&to=07-240&profile=nosteps` and a stair
with `?from=09-S202&to=09-S102`. The room-area tests sample both
corridors and passage sills every 5 cm. Field tests check the seven
transfers in both directions and the route between Library lobbies.

### Ground samples and path grades

The 3D ground is Mapterhorn (`src/lib/geo/mapterhorn.ts`, shared with the ski
hills). Against the LidarBC ground here it differs by a median 0.03 m or less
and 0.3 m for nine cells in ten, so a building cut from one stands on the other.
Round the buildings the map shapes it to their doors and terraces (**Ground shaped to the buildings**).

The classes break at 5% (1:20, where accessible design treats a walk as a
ramp) and 8.3% (1:12, the steepest ramp built). A grade is fitted over 8 m.
Over 12% is usually not a slope at all: the ground drops one or two metres
within a few metres, which is a stair, a wall or the bank beside a trace that
is slightly off its path. The page says "stairs or bank" there and quotes no
figure past 20%. A stair, curb or ramp narrower than the grid can also be
missed entirely. On a footbridge `overBridges` (`bridgeDecks.ts`) reads the deck and not the hollow
under it, from the bridge's two ends and its rise. The slopes therefore never make a route step-free, and the
stricter profiles still refuse outdoor trips. About 299 m of the 5.87 km network
has no reading.

## Inspect the outdoor data

Open **Paths and slopes** under **Explore**, or `/dev/indoor-maps?view=trails`.

- **Walk** shows 57 paths covering 5.87 km including short links.
  Select two points, listed stops or table rows. **Use in campus directions**
  carries the selection into the room search. Taps split only the selected
  edge for that trip. Purple branches are new, teal lines follow the
  edited drawing, short links included. While **Path
  slope** is on, the paths take the slope colours instead.
- **Original** keeps the 19 lines (4.41 km) and one shelter in the KML.
  The table and original length figures use the supplied data.
- **Review** shows the decisions on all 35 original proposals. Nearby P1–P4
  codes indicate coloured areas within 3 m of the original review point.
  A band can touch a point without covering the whole path.

### The campus editor

Paths, doors, offices, places, access, the campus plan, logos and a trial walk are eight steps of one workspace
(`editor/`), on the interfaces that road design uses
([workspace-interfaces.md](workspace-interfaces.md)): Ribbon, Guided map, Guided
mode and Dashboard, which adds a list of everything changed. The layouts are in
`public/campus-editor-layouts.json`. Undo, Save, Import and Download act on the
file of the open step: one for paths and doors, one for offices, one for places,
one for the campus plan, the logos together, and the four of access together.

The page keeps one map. It is drawn into its own element (`stage` in
`DevIndoorMaps.tsx`), which moves between the page and the workspace, so the
camera, floors and loaded drawings stay. Nothing of the editor loads before
someone opens it.

What serves every step:

- **Find on the map** (`/`) searches rooms, offices, people, paths, doors, lifts
  and stairs. Choosing one goes to its step, selects it and shows it.
- **Check the map** (`C`) lists what may need fixing, with a count, why it matters,
  **Show on map** and **Open**. The checks run in slices of about 8 ms, so the page
  stays usable, and run again after a change.
- **Whole buildings.** Every step opens on the full 3D buildings, seen from above or tilted, and zooming in never cuts
  them open. A floor opens only when somebody picks one: in the floor menu, by choosing a room, or with **Open floor**
  under **Layers**. **Whole buildings** in the floor menu closes it. The campus plan is the exception: it is a flat
  drawing with the buildings in its own colours.
- **Layers** (`L`) shows or hides the buildings, marks, safety points and reserved parking, signs, fences, trees,
  outdoor paths, doors and blocked areas, then the open floor, labels and indoor walking lines, and
  has the photo and makes the floor or the outside of the buildings see-through. What visitors have to ask for starts on, except the trees,
  which cover the paths and doors. With the buildings off their outlines stay. A step's own things stay on. The browser
  remembers it; a visitor's map does not read it, and the editor does not change the visitor's switches.
- A tap on several things at once gives a list to choose from.
- The position of what is chosen is above its form: latitude and longitude, and the
  drawing's metres on a floor. Right-click or long-press the map for any other spot.
- **Keyboard shortcuts** (`?`) lists every key. They do nothing while someone types, or
  while a window is open.

A step joins in through one `StepPart` (`editor/registry.ts`), collected in
`editor/parts.ts`: `search` gives items, `checks` gives problems, and `selection`
says what is chosen and how to show, nudge, remove or let go of it. The keys, the
position and the lists work from those. `editor/layers.ts` says which layers a step
needs. A new list for a tap goes in `pickListAtom` (`state/editorView.ts`).

### Floor plans to print

**Floor plans** in the campus editor makes a PDF, or an SVG for each page, on Letter or Tabloid paper. The first
page is the campus with its entrances. Then each floor has a page, lowest first, with its rooms, doors, stairs,
lifts, a scale, north and a legend. Entrances and exits are green and say EXIT, so they read in black and white.
Choose the pages to include. The drawing comes from the map as it is saved, not from edits in the browser.

**Places** adds the [campus marks](#campus-marks), with a switch for safety, services and features. They are the ones in
the editor, unsaved changes too, and those outdoors go on the campus page. Every emergency exit says EMERGENCY EXIT in
red. Where symbols would cover each other, one moves aside with a line to a dot at its place. The foot of the page grows
with the legend.

Every page says that it is a map from PGMaps and not an official evacuation plan. It has only the exits that the map
has entrances for. A room too small for its number has none; Tabloid has more of them than Letter.

`floorPlan.ts` draws a page, `floorPlanSource.ts` gives it the campus and `floorPlanFile.ts` writes the files. A floor
page also takes `symbols`, a list of `{ kind, label, icon, position, floor }` in the floor's own metres, for things such
as first aid kits. `icon` is one of the shared map symbols or one or two letters. An `outline` (lines in a box of 24) on
a `colour` replaces it, and a `caption` is written beside it. `planSymbols.ts` makes them from the marks.

### A link or a QR code for a room

A room's card has **Copy link** and **QR code**. `?room=07-150&floor=1` opens the room's card. **You are here** in the QR
dialog gives `?from=07-150&floor=1` instead, which starts directions there, for a sign on a wall. The code saves as PNG or
SVG. `qr.ts` makes it on the device.

### Edit the places

The **Places** step adds, moves, changes and removes the [campus marks](#campus-marks). The map shows every change at once.

- **Find** one by name, kind, room or floor, or tap it on the map. Choosing one shows it on its floor.
- **Add a place:** choose where it is and its kind, then tap the map. **Use the middle of the map** does the same by
  keyboard. Only add what somebody has seen there.
- **Move** it by dragging, with **Tap a new spot**, by typing its position, or with the arrow keys: 10 cm a press, 1 m
  with Shift, the way the screen shows. Another floor of the same building keeps it straight above or below.
- **Its front faces** is for a sign or a board outdoors: one of eight ways, then the degrees when they are known. An arrow
  on the map shows it, and a second one when **It can be read from both sides** is ticked. What the sign says goes in **Note**.
- **Last checked on site** is a day, not a guess. Leave it empty when nobody has written it down.
- **To check** lists two places at the same spot, a place outside its floor's drawing, a room that does not exist and a
  check more than a year old. Those marked to fix first hold up **Save to project**.
- **Import** puts the places in a file over those here, by `id`, and leaves the rest. If any is wrong, nothing comes in
  until you choose to bring in the others. **Download** gives the whole file.

Changes stay in this browser (`pgmaps-indoor-places`) until **Save to project** writes `campus-marks.json` through
`/__dev_indoor_marks` (`scripts/indoor-marks-plugin.ts`), which runs with the development server only. It refuses a file
with a problem, and one that changed since it was read. `marksDraft.ts` holds the changes and checks, `markPlace.ts` the
positions, `state/places.ts` the draft, `PlacesEditor.tsx` and `PlaceForm.tsx` the panel and `PlaceEditLayers.tsx` the map.

### Edit the paths

**Developer → Edit paths** (`?edit=paths`) opens the campus editor. **Paths** and
**Doors** (`?edit=doors`) change the outdoor paths and the doors they lead to.
Choose one in the list or on the map.

- Drag a point to move it, or a **+** to add one. Several paths can meet at a
  point, and they move together. Square points are fixed.
- **Draw a path**, or **Carry on from here** at the end of one. Tap each
  point, then **Finish** or Enter. Esc takes back the last point.
- Hold Shift and tap paths, or hold Shift and drag a box, to choose several. On a
  phone, use **Choose several**. Kind, open or closed, note and removal then apply
  to all of them as one step of Undo. Paths that a door needs stay open.
- Choose a floor in the floor menu to see the rooms under the paths. **Campus
  outdoors** goes back.
- With **Snap** on, a point let go near another path joins
  it, and a point let go on a door connects the path there. If the door already
  met another path, that path is carried on to the same point, so both keep it.
- **Connect to a door** on a chosen point lists the doors within 15 m, then the
  rooms and stairs. Search to find another. A connected room becomes an
  entrance, and directions go in and out there. Drag its mark to the doorway.
- **Disconnect** takes a door out of directions. A reviewed door stays in the
  **Doors** list to put back.
- **Snow clearing** on a chosen path gives all of it a priority from 1 to 4, or none. **Set a section** does a part:
  tap the point where it starts, then where it ends, and choose the priority. **From** and **To** list the same
  points for the keyboard. **Snow clearing** above the list of paths also has the roads and the other cleared walks.
  Sections go by the points of the path, so they move with it. When a point at an end is removed, the section runs to
  the next point. A road goes by the points of its line in `unbc-roads.geojson`.
- **Try a walk** (`?edit=walk`) gives directions with the changes before they are
  saved, outdoors and to any room. The walk is still there after a change in another step.

The corridors indoors come from OpenIndoorMaps and are not edited here. The two
networks meet at the doors. The bus loop door at 06-201 meets the middle of a
measured stretch, so points do not snap to it.

Changes stay in that browser. On the local server, **Save to project** writes
`path-edits.json`. On the website, **Download** gives the same file, to put in
its place and rebuild. **Import** reads that file, or lines from GeoJSON, KML, KMZ or a
zipped shapefile. **Export GeoJSON** is for other map programs. The file holds only what
differs from the trail map and names the trail version it belongs to, so changes
made to another version are refused.

Doors are saved by room number, with the path point each meets. `null` is a door
that was disconnected. `snow` holds the snow clearing (**Optional reference layers**). A file without it leaves the
snow clearing as it is.

### Edit access

**Developer → Edit access** (`?edit=access`) says when doors lock, what is blocked off and which lifts are out of
service. It has four parts:

- **Doors.** Choose one in the list or on the map, or a room for its own door. **Several doors at once** gives them
  all the same times, and **Copy to other doors** takes the times of the chosen one.
- **Areas.** A rectangle, an outline by its corners, or a room or a piece of a hallway with one tap. A rectangle
  lies along the nearest wall, not along the drawing's own axes, which are turned from it. Shift keeps a side to
  steps of 45° from that wall, and corners go to walls that are near. Enter or the first corner closes an outline,
  Backspace takes a corner back and Esc drops it. An outline that crosses itself is refused. Zoom in and tap beside
  the buildings to draw outdoors. **Draw a fence** does the same outdoors and stands a fence on the outline. Any area
  outdoors can have one under **Fence**: its kind, height and gates. Drag a gate along the fence, or move it with the
  left and right arrow keys. **Open** is for a fenced place that people may walk into.
- **Lifts.** Lifts and stairs, with a reason and dates.
- **Links.** The added links above. Tap two points of the hallways on one floor to add one. All links work both
  ways.

**Try a walk** uses the changes before they are saved, at the day and time in **Leaving**, and says which door, area
or lift made it go another way. The panel also warns when a change cuts rooms off. It works that out in small slices
(`cutOffRooms.ts`), and leaves out doors that open again by their hours.

Changes stay in that browser. **Save to project** writes `door-hours.json`, `closed-areas.json`,
`out-of-service.json` and `link-edits.json`. **Download** gives all four in one file, `campus-access.json`, and
**Import** reads it, or any one of the four. Nothing is imported from a file with an error. `accessDraft.ts` has the
edits, `areaDraw.ts` the drawing and `accessFiles.ts` the files. The Sport Centre and the forestry lab can have
areas and lifts out of service, but not door times.

### Edit the campus plan

The step **Campus plan** (`?edit=plan`) shows one of the [maps of the campus plan](#maps-of-the-campus-plan) at a time, in
its own colours, in place of the campus model. What is proposed is paler, dashed or hollow. A row of the legend
switches its layer off and on. Only this step and **Floor plans** read `campus-plan.json`.

- **Change.** Tap something, or choose it in the list. Its kind, status, name, number, sort, text, circle, direction,
  arrows and maps are in the panel. Drag a corner, or a **+** to add one; the handle with four arrows moves all of it.
  With more than 160 corners in view, zoom in to see them. The panel also goes from corner to corner without the map.
- **Add.** **Add to the plan** (D) lists the layers of the open map first. Tap the corners, then **Finish** (Enter).
  Backspace takes a corner back and Esc ends it. **Snap** puts corners on the sides of what is on show and of the
  buildings.
- **Buildings** sets what each one is for and how it is heated.
- **Files.** **Download** gives every layer (`campus-plan.json`), **Export changes** only what was changed, with the ids
  of what was removed. **Import** reads either. What a file leaves out stays, so a whole file never removes anything.
  With a fault in it, nothing is brought in until the person asks for the rest.

Changes stay in that browser (`pgmaps-indoor-plan`, only what differs from the file) and are in the exported maps before
they are saved. **Save to project** writes the file through `scripts/indoor-plan-plugin.ts`. `planDraft.ts` has the
edits, `planOutline.ts` the corners, `planFile.ts` the files, `planOnMap.ts` what the map draws and `state/plan.ts` the
draft.

### Edit the logos

**Logos** lists every logo with the two small sizes it is shown at, and how each is made. A logo opens to its picture,
where it comes from (which has to be filled in), and:

| Size                          | Where                                            | File                                    |
| ----------------------------- | ------------------------------------------------ | --------------------------------------- |
| Whole logo                    | An office's own page                             | `logos/<name>`                          |
| Lists, 32 px                  | Search, room cards and the directory             | `<name>-mark`, or else the whole        |
| Map, 36 px and round outdoors | The badge outdoors, and the picture above a room | `<name>-map`, or else the one for lists |

A logo that is an oval itself was small and lost in a round badge. `logo-pins.json` lists those by name, with the logo's own
width and height, and `logoPins.ts` gives each an oval badge of the same area as a round one. The map, the lists, the pictures
above rooms and the editor all take it from there, and so do the ring, the tap target and `layMarks`. The file is edited by hand.
PGMaps Field draws an icon and no logo for a mark outdoors.

- **Automatic** (lists) finds the symbol beside or above a logo's words and shows only that. A logo without one is shown
  whole. It is where a new logo starts, so nobody has to choose.
- **As in lists** (map) is the other start.
- **Part of it** shows an area of the whole logo. Drag the box or its corners, or use the arrow keys, plus and minus.
- **Own picture** takes another file for that size.
- **Beside the others** shows every logo at that size, to see that they go together. A tap opens one.

**Add a logo** and **Import** take an SVG, PNG, JPEG or WebP. A photo is made smaller and becomes WebP. An SVG loses
programs, links to other files and a drawing program's notes; `svgProblem` in `logoSizes.ts` refuses one that still has
any, in the page and again when it is saved. **Sizes** beside a logo in Offices and Places comes here.

Changes show on the map at once and stay in that browser (`pgmaps-indoor-logos`). **Save to project** writes the files
through `scripts/indoor-logos-plugin.ts`. **Download** gives a zip of the same files and of the changes, which Import
reads. A crop is saved as a picture of its own, so the map only ever loads files; `logos/sizes.json` keeps the box, to go
on from. A logo that is not in that file has a picture of its own where there is a file for it, and is automatic where
there is none. Save a new logo before the office that uses it.

`logoSizes.ts` has the sizes, the checks and the search for a symbol, `logoDraft.ts` the changes, `logoPictures.ts` what
needs a browser, and `state/logos.ts` the draft.

### Drawing decisions

The revision in [campus-paths.json](../src/pages/dev-indoor-maps/campus-paths.json)
is tied to the SHA-256 of the trail source. Applying it preserves the
original packet. The revised graph has 93 added paths. Interior bends were
straightened on 14 of the existing traces. Road crossings and the deck
keep their original placement.
The 924 routing segments form 262 continuous lines before splitting
by floor. The web map, Field and the slope overlay use the
same curves through the revised vertices.

West of Building 06, X03 is a single five-way junction. Its position
comes from extending the L05 approach across L17. J09 and J10 are
point contacts on the revised paths. Near 06-260, the short J26
connector continues into L19. Both branches of the fork remain
selectable and L19 ends at X04 where it rejoins L07. The original
trace extended about 3 m past the junction in the previous revision.
The `joins` entries in the revision identify the seven retired points.
Saved links to them or to taps along the seven collapsed segments open
at the corresponding surviving points.

Each cubic uses 12 subdivisions with a 2 cm simplification tolerance.
Each control handle spans at most one third of the shorter adjoining
segment and extends at most 80 cm sideways. That keeps the line within
60 cm of its original segment in the campus projection. Turns over 120
degrees stay sharp. Preserve the road intersections as straight
segments (`roadEdges`), and the paths that run on a road (W33 and W94). Two of them (e0166 and e0167) only touch the line
of University Way, which runs along the inside of the curve beside L08.
The terrace still uses the deck drawing. A tap on a curve projects to
the original segment fraction for links and routing. The route highlight
uses the curve while distances and slopes use the original samples.

W23 wraps around the east end of Northern Medical and joins W12 to W16.
Its own stop is on the bend so the two ends remain distinct in search.

X01 moves along the distribution walk onto the P1 approach. X04 moves with the two adjacent
courtyard traces. The five crossings, two point contacts and 18 short
links are accepted planning assumptions. Eight suggestions duplicate these junctions. D01
keeps both parallel paths. Confirm the level of the bus loop route and
passage at the residence before relying on them.

M01 would run through the Research Laboratory for about 35.5 m. The
working outdoor graph omits it. Try
`/dev/indoor-maps?from=P01&to=L16` to enter via 06-201 and leave via
04-238. The indoor worker must return a permitted corridor route with
both ends matching the reviewed approaches. The two outdoor legs stay
separate on the map. Excluding 04-238 disables the transfer. The default
preview totals 293.9 m, including 18.9 m between the paths and the doors.

W30 leaves L04 at n0063 on Campus Ring Road. W29, W30 and W31
follow the two sides of the island between Buildings 8 and 10. W32
continues to the 10-B500 apron. W33 joins L04 at n0077 to the west
approach beside Buildings 4 and 8. These estimated walks use the
edges of roads and service drives. Check pedestrian permission, shoulder
width, traffic and crossings on site. The vehicle layer remains separate.

W34, W35 and W38 join the two lounge exits to the dining hall and the
walk beside 07-201. W36 follows the circular outdoor stairs. W37 follows
the straight stairs, turning on the intermediate landing. Both join
the upper walk. The stairs above the lounge lead to a balcony with no
through connection. Test the two complete flights with
`?from=W35&to=L18` and `?from=W34&to=L18`.

W39, W40, W44 and W45 are marked crosswalks seen in street photos. W41
and W42 lead into Lot A, W43 into Lot B, and W46 from the bus loop to the
south doors of Building 06. W45 ends where the paved path across
University Way begins. L13 no longer runs on to n0266, where there are
trees. L03 was traced as one straight line south of Building 03, where there are two paths. It now follows the
walk to the south door, takes the outdoor steps down (e0035) and goes on along the lower path to
Campus Ring Road. W47 is the lower path from the bus loop, which has no steps.
The last edges of W21 (e3102) and W14 (e2402) are short flights of
steps. `stairEdges` in `campusPaths.ts` names them, and every other edge that
runs through a flight, for the stairs warning,
and the 3D map draws the flights themselves (**Street lights, stairs, ramps
and shelters**).

The outdoor paths follow the paved and gravel surfaces seen in aerial
imagery, which was used only for measuring. The LiDAR relief shows the
same line where trees shade the trail from Lot B to University Way (n0190
to n0204), which had wandered up to 12 m. The corrections:

- L08 follows the paved strip on the campus side of University Way, behind
  the barrier over the bridge. It was in the traffic lane for much of the
  way. North of the residence parking it follows the sidewalk.
- L05 goes down the 14 steps in the court, through Neyoh's lower lobby and out at its east doors (`campus-paths.json` moves its points there).
- L01, L02, L05 to L07, L09, L10, L14, L17 and L18 follow their walks.
  L04 and L15 keep to the middle of `ring-walk` in `campus-roads.json`.
- W05 leaves W06 (n1601) along the gravel track. W27 starts at n3601 on the
  sidewalk. W46 ends at n0003, where its gravel path meets L01.
- W33 runs 0.7 m inside the edge of Campus Ring Road, where there is no
  sidewalk. It starts from the walk west of Building 08 by the short path to Lab Parking. No walk is visible on the south branch of L07 (n0111), so it
  keeps its first trace.

A node can slide along its path when a line is corrected. The stops, doors,
stairs and crosswalks stay on the same nodes.

W64 and W65 are the walks at the south and east of the Agora. W66 to W70
go round the Sport Centre: the south sidewalk, three doors (the training room's on W67, the gymnasium stair's on W68
and the west stair's on W70) and the way over
to the south lot. W71 and W72 go round the pond by Lot B, and W74 round the
building east of it. W75 to W80 are the walks of the older botanical garden, by the lookout, the ramp, the short bridge
and the south rock garden, and the way in to the Rotary Pavilion. W72 crosses the long bridge. W73 joins W06 to L17 over Campus Ring Road. e8104 is a flight
of about ten wide steps down to the pond, some 2 m by the LiDAR survey. Its treads are about 0.85 m deep on the aerial
and are drawn on the ground. W69
over the Sport Centre drive, W71 over the drive to Lot B and W73 have no painted
crosswalk. Whether the doors on W67, W68 and W70 can be used needs a check
on site. These walks come from UNBC's overview map and the aerial.

W48 to W55 lead round the new botanical garden and join the campus at the west end of the ring road's sidewalk (n1202).
W48 to W53 follow the middle of its gravel paths, with W52 into the middle of the labyrinth. No path was seen between
that garden and the two fenced ones west of it, so W54 goes round by the edge of the gravel road and the gravel lot to the
Rotary Community Garden, and W55 on to the compost garden. Both have gates that may be locked.

W83 to W102 came with the sidewalks of December 2026, from aerial photos of 2020, 2023 and 2026. W83 and W84 go to the
two stair towers of Building 10, W85 to a west door of Building 08, W86 to the accessible stalls of Lab Parking, W87 into the
court north of Building 04, W88 to Lot B's north entrance. W89 to W92 are the trails east of the pond and along the
creek, with their ways to University Way. W93 is the walk east of Neyoh, W94 the lane behind Keyoh, on a road, and W95 its
back door. W100 is the walk to Neyoh's office door, on the court side, and W101 the bench by the pond. W96, W97 and W98 go to doors of the Sport Centre, the Conference Centre and the Library, and W99 to the steps of
the Bioenergy Plant. W102 goes from the head of the steps by Building 20 along its porch to the glass front doors. The edges on W94 are road, so directions warn of vehicles. Nobody has walked them.

- The last edge of W27 (e3705) has six steps down to the west door of Building 08. The lidar of July 2024 has the walk at
  766.84 m and the foot at 765.86 m, over 1.5 m. They are drawn as `building-08-west`.
- Not in directions, though drawn: the trail to the creek, which goes on under the road bridge and out of our map; the lane between Keyoh
  and the Childcare Centre, and the Childcare Centre's service gate; the garden road to the south-west and the garden
  track; the gravel roads west and north of the Bioenergy Plant, where there is a gate, and the trail through the woods (`north-woods-trail`)
  between them; the north-east door of Building 14, which no walk was seen to reach from the rest of campus.
- Not seen: the doors at the ends of W84 and W95. The paving up to them was. W96 ends at the gymnasium's two pairs.

W103 to W109 came with the photo walk of December 26, 2026, which also moved L11, L18 and W87 onto the paving that
the photos show.

- W103 leaves W18 for the stair from the Library's lawn to its upper court and the pair of doors there (05-200). W104 goes on
  from that court to the main terrace, under the timber trellis round the south end of the glazed walk by Building 05.
- L11 climbs the four steps in front of the Teaching Laboratory (e0247), 0.5 m, and W106 is the ramp beside them. North of
  both, L11 and W105 cross the upper plaza to W87, which passes through the link between Buildings 04 and 08 by its two
  doors (08-260). `upperPlaza.ts` holds the plaza's height for the lines.
- 04-260 has a landing 0.43 m over the terrace. W107 is its ramp and W108 its steps (e8853).
- L18 keeps to the paving on both sides of the Winter Garden. It met L11 in two points a few metres apart, which are one now.
- W110 to W113 came from laying the map over the aerial photo of May 2026: the sidewalk at the north end of Lot A, the two
  flights west of Building 10, the way into the Residence Parking Lot, and the steps by the bins at Keyoh. No photo shows
  which door the flights by Building 10 serve. L02 and L03 now cross to Lot A on the painted crosswalk. W04 leaves the
  gravel track where Keyoh is closest. No walk shows under W03 and W04, so their doors need a look on site.
- W93's concrete ends at the porch south of Neyoh's entrance hall. W120 follows the line worn in the grass from there to the kerb ramp
  at the corner of Campus Ring Road, traced from the aerial photo of May 2026, faint in its last 15 m. No crosswalk is marked there now, so it stops at
  the ramp (n8912).
- W109 leads to a red door of Building 06. Whether the public may use it is not known, so directions do not go in by it.
- Not in directions, though drawn: the doors of the Winter Garden's two stair pavilions and the door in the stair tower
  between Buildings 08 and 09. The floor plans have no stairs or hallway behind them.
- Directions take the shortest way, so they can choose steps where a ramp is close by.

Every path is in one connected network apart from L16, which goes through
Building 04. The remaining loose ends are doors, parking lots (n0204, n0267,
n1803, n1902, n2005, n2302, n5102, n5202, n5301, n6906, n8120, n8316, n8740, n8757), the bus shelter
(n0337), the older garden's rock garden (n8366) and pavilion (n8368), the kerb of Campus Ring Road (n0008), the
steps of the Bioenergy Plant (n8810), the front doors of Facilities Management (n8819), the court north of Building 04 (n8755), the kerb ramp south of Neyoh (n8912) and the edge of the mapped area (n8811).

Before W39 to W46 were added, the walking preview was swept with the
default alignment and no exclusions. It found all 3,306 directed trips between different outdoor stops. Of these, 114
needed a hallway via 04-238. A second sweep paired all 58 stops with
the 27 main campus approaches and the two facility entrances in both
directions. All 3,364 checks returned routes, including the transfer
between L16 and 10-B500. An itinerary to a vestibule can use another
door and finish indoors. To check a particular threshold, pair the
vestibule with its own trail point and exclude the other entrances.
These tests check connectivity. Building hours, door access and grade
still need confirmation on site.

### Optional reference layers

**Campus layers** lets you compare Walk, Original or Review with these
independent overlays. Neither layer supplies routing edges.

- **Snow clearing priority** draws the priorities of the four [UNBC Facilities plans](https://www.unbc.ca/facilities/snow-and-ice-removal),
  dated September 25, 2019, as lines along the campus paths and roads. Show all four or one at a time. P1 is red,
  P2 yellow, P3 green and P4 blue, and each line carries its number. A tap says what UNBC clears at that priority.
  **Path slope** is off while they show, since both colour the same lines. P1 and P2 may be repeated before P3.
  UNBC gives no clearing times.
  `path-edits.json` holds the lines under `snow`: `sections` by path or road, and `walks` for the 20 cleared walks
  that are not campus paths, such as the parking lot sidewalks. They are for looking at only, and directions
  never use them. `snow.ts` turns them into lines. Where two sections meet, the lower number holds.
  [snow_routes.py](../scripts/indoor-maps/snow_routes.py) made them from the plans' highlighted bands in
  `unbc-winter.geojson`, which the app no longer draws. Run it with `--write` to make them again. That replaces every
  priority in the file, so repeat the ones set in the editor since, or put them in the script. The bands are
  approximate, registered to City of Prince George building outlines in NAD83(CSRS) / UTM zone 10N (EPSG 3157).
  Against the totals in the plans' legends the lines measure P1 582 of 627 m, P2 1,527 of 1,609 m, P3 816 of 860 m
  and P4 2,290 of 2,472 m. Missing are the pads at doors, short stubs, and the hydrants, compost and trailer of P4.
  The plans cannot establish a public door, a crossing or a step-free route.
- **Roads and parking aisles** shows road alignments from
  [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
  under ODbL 1.0. The separate unbc-roads.geojson contains clipped
  linework, OSM way IDs, highway classes and available one-way tags.
  It distinguishes parking aisles, driveways, the one-way bus loop,
  primary campus roads and sections of Ring Road mapped as track.
  Follow [UNBC parking and traffic rules](https://www.unbc.ca/parking/driver-responsibility).
  Verify permitted users, signs, barriers and crossings before enabling
  turn-by-turn driving or transfers between parking and walking.
  In Walk, **Flag walking and road overlaps** shows 30 intersections
  between the revised centrelines and OSM motor-vehicle lines. The
  24 red markers meet at 45° or more. The six grey markers have a
  shallower angle. These geometry checks cannot establish a marked crossing.
  W11 joins L04 on the Library side of Ring Road at n0053 to avoid a
  second crossing next to the original one.

To rebuild the data from the two original uploads, run from PGMaps

```sh
python3 scripts/indoor-maps/import-trails.py "UNBC Trail Map.kml" "UNBC Outdoor Paths.zip"
npx vitest run src/pages/dev-indoor-maps
```

The importer checks the KML digest, original names and coordinates, ZIP
data checksums and graph structure. Review the patch against any
new baseline before changing its digest. The walking tests compare all 190 pairs of distinct supplied
anchors with the distances and assumptions in the network verification file.

## Place the campus on the map

Open `/dev/indoor-maps`. The campus is at **3333 University Way, Prince George,
BC V2N 4Z9**. Choose a building number to enter it, or search for a room.
The web map shows the Revit-based main campus exterior with the Agora
Courtyard (07) and the lawn west of 08 open to the same terrain as Campus
Ring Road. Outside stairs beside Buildings 04 and 05 connect the lower court
to the walk. The 07 terrace flights and the 09 return stair also appear
on the exterior. The 07 badge sits on the adjacent Agora roof so the stair stays
visible. Selecting it still opens the original indoor destination.
The cut walls extend down into the slope. The entire exterior
follows the same saved alignment as the floors. The [Sport Centre](#evidence-for-the-exterior)
and Forestry Laboratory use their CAD plans.
The web map suppresses the duplicate Protomaps footprints of the main
wings and Buildings 11 and 14 while the models are mounted. Terrain remains active for placement.
The street map shows hillshade only in **Paths and slopes**.

The teal line past the Rotunda is the L11 walking trace. On the campus
map, `deckWalk.ts` draws one continuous line from n0246 on the ground
up to the grey Floor 2 deck and along it to Building 08. The deck edge
lies 5.85 m beyond the City outline on e0236. A walk that starts on the
deck (`terraceWalks`) is drawn at the deck's height from end to end, and
`upperPlaza.ts` lifts it over the plaza's steps and ramps.

When a floor is open on the web map, the visible approach ends at the
outer door on that slab. In the entrance packets, `sill` indexes the
exterior threshold along the route from the indoor stop. Interior turns
remain in directions. The path starts on the upper walk or the terrain.
A short dead end shares the same 3D strip as its approach to spread the
height change away from the doorway. Remove only those edges from the
ground drawing while the floor is visible. The trail graph and pick
geometry stay in place. At 07-100, check the line against the blue
panel from both sides at a pitch of 50 degrees.

The main campus cutaway shows shared ground paths and approaches up
to the displayed floor. `outdoorVisibility.ts` assigns the same level
to each line and its tap target on web and Field. A floor change updates
the filters on the existing sources. The raised deck and both stair
strips appear from Floor 2. Directions retain the entire network.

Both ends of L18 around Building 07 meet the same deck. The line follows
the grey paving north of the lecture theatre to n0252 and around the
06 vestibule to n0248 via J25. The middle of L18 stays on the terrain.
These bends are display estimates based on the model. Taps map back to
the original walking edges. The route distances, restrictions and warnings
about unconfirmed levels still apply. The trace gives no vehicle access
information.

Choose **Campus → Agora steps** or open `/dev/indoor-maps?view=agora` to
look up the curved stair from the circle. This view holds the exterior while
you zoom in on the glazing, doors and rails. Choose a floor to enter or
**Campus outdoors** to return to automatic indoor zoom. The camera looks
towards the Bookstore at a bearing
of −164° and a pitch of 52°, at zoom 18.6 (17.9 below 600 px).

For each alignment, `shellGround` reads the Mapterhorn DEM already on the map.
At the three proposed entrances with an indoor door edge it subtracts the
door's height in the drawing from the terrain elevation. The median gives the
shell's zero (about 761.1 m in the default view). The Agora area stop has no
door edge. The Revit slab elevations stay fixed relative to one another. The walls extend 2 m (`SKIRT`) below
the lowest sampled wall base so the terrain hides their buried parts on the
slope. The first complete reading holds across zooms. Until then the shell
uses the local estimate of 760.9 m and extends 2 m below the basement.
The main model, its floor drawings and the walking line use MapLibre's
Mercator altitude scale. Using the EPSG:3857 equatorial radius for altitude
put the model about 0.85 m below the ground at the bus-loop approach.
If the map has no elevation tiles and shows flat ground at zero, buildings,
rooms and labels move down together. This affects only the display. The
indoor floors and entrance review keep their original elevations.

When the campus is small on screen, `campusLabels.ts` moves building numbers up to
14 pixels apart and hides any that still have no room until you zoom in.
The bus shelter uses an icon with an accessible name on the web and in Field.

Open **Developer** in the indoor map sidebar or use
`/dev/indoor-maps?view=developer` to start with it open. **Show indoor paths**
opens the current floor and draws its network in purple. Change the floor
or zoom to another building to inspect its paths.

- **Main** shows corridors and circles at changes of floor.
- **Doors** isolates interior doorways and the approaches to rooms.
- **Entrances** shows connections to the exterior sills.
- **All** combines the three. On **All** and **Main**, turn on
  **Show alternate paths** to inspect the extra branches near 07-153
  and 07-168 and the short diagonals at triangular junctions.

**Colour by type** shows all of them at once, alternates included, each in
its own colour. `pathTypes` in `presentation.ts` holds the colours. Alternates
are also dashed.

**Show outdoor paths** draws the walking paths and trails around campus, thin
and see-through, with the entrance links and the strips up to each door. It is
off by default. Select a path while they show to use that point. They also show
while you choose the ends of a walk in **Directions**, and disappear once the
route is drawn. **Paths and slopes** always draws them in full.

The overlay has no click targets. Directions, room selection and entrance
exclusions work independently. The lines include estimated connections
and do not establish access or certify a step-free route. In McCaffray
Hall the branch serving 03-011 and 03-015 is separate from the main
corridor. The visitor marks both rooms as requiring permission, with
outside approach only.

`prepare-entrances.mjs --write` packs the visitor graph in
`indoor-paths.bin` with the door and alternate segment indices and four
measured Conference Centre approaches for display. Running it without the
flag checks the graph, outline, alternate connections and coordinates.
The browser fetches the packet on first use, adds the
two lower floors and the Sport Centre and Forestry Laboratory routes from
the same data as directions, and draws entrance links up to the outer
sill. Floor labels and paths share the same tilted view and floor height.

**City outline** shows the reference footprint from above. Choose **Satellite** under **Basemap** above the
zoom buttons for imagery. The address and credits are under **About this map**.

**Match points** opens the PGMaps Georeference tools. The teal image is a
top view of the visitor model and the gold line is the City polygon. Zoom
in on a distinctive outer corner, click it on the left and then on the right.
Drag an existing numbered point to adjust it. Select **Use as check** to
hold the pair out of the fit. At least two different control pairs are needed.
Spread them across the campus. Compare **Original placement** with **Adjusted**
before saving. **Save alignment** keeps this drawing's draft in the current
browser. **Reset to original** followed by **Save alignment** restores the
supplied pairs. Cancel leaves the saved version alone.

### What the placement measures

The address identifies the campus. Six exterior corners determine a single
translation, rotation and uniform scale in Web Mercator. The model rotates
approximately 0.97° counterclockwise with a ground scale near 1.000. The
default fit has 0.66 m RMS disagreement at the controls and 0.81 m at six
additional corners excluded from the fit. These are comparisons between
two drawings. They do not establish survey accuracy or accessibility.

#### Where the main buildings stand

The City's outline is itself drawn a little off the ground. In December 2026 every wall of the main model at least 3 m long was laid
against the laser survey of July 2024: 156 walls of eight buildings, 1,254 m in all. They stood 0.11 m too far east and 0.42 m
too far north together, so `TO_SURVEY` in `alignment.ts` moves all twelve points by that before the fit. The mean distance from a wall
to its surveyed one went from 0.44 to 0.34 m, and no common offset is left (0.01 and 0.03 m).

- A turn or a stretch gained 1 cm at most, so there is none. A place of its own for each building would tear the links between them.
- What is left by building, in metres, east and north: 03 (-0.24, -0.02), 04 (-0.12, 0.05), 05 (-0.03, 0.05), 06 (-0.71, -0.34),
  07 (-0.03, -0.06), 08 (0.49, 0.04), 09 (0.13, -0.37), 10 (0.11, 0.39). Building 10 fitted better before, by 0.1 m.
- What is kept in longitude and latitude and touches these buildings moved with them: roads, walks, paving, curbs and paths in full
  within 0.8 m of a wall and less and less out to 4 m, and whole what is fixed to a building (the dining hill wall, the Library's east steps, the
  dock steps and ramp of Building 03, and some seats and marks).
- Buildings placed on the main plan but standing apart (`on: 'site'` in `outside/*.json`) stay where they were: their `origin` took
  the opposite of the move. So do Buildings 11 and 14, which have frames of their own.
- `campus-site.json`, the drawing for the printed map, did not move. Its outlines are up to a metre off the walls.
- After changing `TO_SURVEY`: the matrix in `prepare-ground.py`, then `prepare-entrances.mjs --write`, `prepare-paving.py`,
  `prepare-stats.mjs --write`, `buriedWalls.test.ts -u` and `GRADE=write` for `groundGrade.test.ts`.

**Match points** and the footprint comparison below use the original public
shell, including the filled courtyards. Only the web map's exterior is cut.
Indoor distances, floor heights and routing are unchanged.
The City's 765.5 m ground elevation and 17.03 m height describe a single
feature and are not floor elevations.

For a separate footprint check, project each triangle of the public shell
onto its X/Z plane, union the nonzero areas, apply the six-point fit and
compare the two polygons in BC Albers (EPSG:3005). The fitted silhouette
covers about 96.7% of the City polygon and extends about 8,600 m² beyond it.
This compares an overhead silhouette against a mapped footprint. Moving
more control points cannot resolve different shapes. For land or building
area measurements, use the City's own feature and its reported area.

The map uses the public shell only after its checksum passes. A different
shell needs a new comparison, a new hash in `alignment.ts` and regenerated
entrances and exterior. The top view
uses local X and Z axes at five pixels per metre. The shared fit maps those
same axes to map coordinates for building labels, indoor routes and place markers.

Contains information licensed under the [Open Government Licence – City of
Prince George](https://pgmapinfo.princegeorge.ca/opendata/CityofPrinceGeorge_Open_Government_License_Open_Data.pdf).
The local [Building Outlines](https://data-cityofpg.opendata.arcgis.com/datasets/2f515830cc0843cc857ae2dea9ad5e5b_7/explore)
reference is feature 187676, GlobalID `bbbe5f17-0f96-423e-a5ba-8615fdddf742`,
edited December 15, 2026. The development page pins the polygon and selected
attributes in `unbc-187676.geojson`. To refresh it, [query the City service](https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_Cadastre/FeatureServer/7/query?where=OBJECTID%3D187676&outFields=*&outSR=4326&f=geojson)
and review the feature identity and vertex order before replacing it. The fit
uses the pinned ring indices. Change the draft source ID when revising the
reference or pixel frame to avoid restoring incompatible edits.

## Names, colours and dark appearance

`src/pages/dev-indoor-maps/presentation.ts` holds what the web page and PGMaps
Field share: the map's name, the three views (**Campus**, **3D**, **Plan**),
the campus map's colours (`campusPalette`), the slope colours (`slopeColours`), the floor drawings' colours
(`drawingColours`), the legend (`indoorLegend`) and the dark appearance of the
drawings. It has no DOM, network or React and is in the core type check. Change
a shared name or colour there, never in one surface.

The floor drawings carry their colours: the pinned visitor's tiles have one per
vertex and no theme option. In dark appearance the element that holds a drawing
and its paper is drawn through one CSS filter (`drawingAppearance(dark).filter`,
an inversion turned back to the colours' hues and slightly desaturated), on the
web and in the phone's web views alike. `drawnColour` computes what any drawing
colour becomes under that filter, so legend swatches, the area round a drawing
and the campus model on the map match it. `presentation.test.ts` checks it
against the CSS filter functions as the specification defines them; the page's
pixels matched it exactly in Chrome. The Sport Centre and Forestry Laboratory
floors (`interiorScene.ts`) draw with the campus drawing's own colours (paper,
walking-area tint, two-tone walls, stairs, openings, route with its casing,
label chips) so both read as one map, and go through the same filter.

Each view has a legend from `indoorLegend`. The campus drawing's room colours
are OpenIndoorMaps' use tints (`roomUseColor` and the scene export's own key);
each was found in the pinned tiles. The stairs' green and a few other tints come
from the private source drawing, not from a rule in the public code, and the
pale blue wall segments are "connected" wall features the public code does not
name, so the legend leaves them out. The campus map's street basemap is
the app's own, light or dark with the appearance; Satellite is the same in both.

## Finding your way round the page

One button over the map says where you are: **Campus**, or the floor on show.
Its menu lists that building's floors, highest first, and **Campus outdoors**.
Floors a trip crosses are marked **On this route**. Beside it, **3D** and **Plan**
set the angle, outdoors and in. Paths, routes and reviews outdoors open from above
until you choose **3D**. PGMaps Field has the same floor button, as the system's
popover, and one button that changes between **3D** and **2D**.

The zoom buttons stand on the legend, whose entries change when the rooms open.
On the campus map an open legend keeps one height and scrolls (`steady` in
`IndoorLegend.tsx`), so the button stays under the pointer.

Each camera move goes through `campusFlight.ts`. MapLibre fixes the end of a move
when it starts, so pressing **Plan** on the way, or a phone's panel closing, used
to leave the place off the middle of the map. Both now carry on to the same place.
On a phone a single room lands in the middle of the space below the toolbar.
The map zooms out to 12, just past the widest view of the paths.

Everything that is a task rather than a place opens from the panel. Common
searches sit under the search field, each of which must have results (a browser
test checks them). **Explore** opens the paths and slopes, the Sport Centre, the
Forestry Laboratory and, locally, the campus guide. **About this map** folds
away sources, limits and the entrance review. A trip leads with its time and has
**Copy link**. The layout draws on the Situm and Pointr captures
compared in OpenIndoorMaps (`docs/feature-matrix.md` there); no code or artwork
from them is used.

## Campus on foot

"Walk around campus" in the sidebar opens `?view=walk`: campus at eye
level. `at=lng,lat,bearing` is where, and follows the walker, so the
address can be shared. Drag to look, W, A, S and D or the arrow keys to
walk, Shift to run. A phone has a stick for the thumb.

A small map in the corner shows what is round the walker and which way they look (`walk/MiniMap.tsx`). It is a drawing on a canvas,
as a second live map would take memory from the picture. **View** can leave it out. A click on it, **Go to** or the M key opens the
large map (`walk/WalkMap.tsx`). Choose a floor or stay outdoors, and click where to stand. A click on a building opens its first
floor (`walk/teleport.ts`), and **Same spot on** another floor goes straight up or down. The list of places is there too.
Someone who arrives a step from a wall is turned to where the room is longest (`lookFrom`). The dice button beside **Go to** picks a
random spot: one time in three outdoors, looking at a building, and otherwise in a room or hall of any floor, clear of the walls.

It draws the same things as the map in Real materials, from the same
files, so a change to a building, a mark or a path needs no second edit.
A worker builds them once (`walk/world.ts`):

| File                                 | What it does                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `walk/outdoors.ts`                   | the closed buildings, the ground and all that stands on it, as triangles in one frame                    |
| `walk/cutGround.ts`                  | cuts the surveyed ground along the edges of roads, walks, pavers and paint, so nothing flickers up close |
| `walk/groundPaint.ts`                | which stall lines, pavers, bands and sidewalk joints there are to cut                                    |
| `walk/footing.ts`                    | what holds a walker up and what stops them, from the same triangles                                      |
| `walk/walker.ts`, `walk/controls.ts` | the steps, and the keys, mouse and thumb                                                                 |
| `walk/stage.ts`                      | the view's own picture, in three.js                                                                      |
| `walk/engineStage.ts`                | the same world given to a shared engine                                                                  |

SmartImposter, the engine of the ski ride, draws it where the browser has
WebGPU (`docs/engine-live-scenes.md`). Until its first picture, and
wherever it cannot run, the view's own picture shows, and "View" says
why. The engine traces shadows and grows the woods' floor. It has the same
materials as the own picture where it lists `mesh-surfaces-v1`: each
building mesh goes with its patterns (stone, brick, siding), and the ground with
its repeating picture (`walk/groundPictures.ts`, the one source for both).
An older engine gets one colour a corner and draws them plain. The engine's
sky light is blue already, so the walk sends it no sky tint of its own: with
both, everything in shade was navy. "View" also has the time of day and the
weather.

The street lamps burn when the sun is down (`walk/lamps.ts`): from 1° over
the horizon to 3° under it they come up. Every lamp has a glow. The ten
beside the walker light the ground and the walls, each fading in and out
with its distance, so none switches as you pass. An engine takes four. A
lamp's glass is where `outdoorPieces.ts` draws it (`lampGlasses`), so a
moved post needs no second edit. Lit windows are not drawn.

Next to a door, or by walking into it (`doorAhead` in `walk/ways.ts`), "Go in" opens the main building on that floor
(`walk/indoors.ts`, made by `walk/indoor.worker.ts`), and next to stairs
or a lift there are buttons to the other floors. Enter does the first of
them. The floors are the visitor's own drawings, with their cut walls
carried up to the slab over them, a ceiling, the measured halls and the
closed buildings' windows. Where such a window stands up to 0.45 m behind a
drawing's wall, or behind the piece over a door, that wall opens for it, once for all panes that only bars part
(`windowsOf` in `walk/indoorShell.ts`, `addWall` in `walk/indoorFloor.ts`). A drawing has its own height, so the outdoors
moves up or down to meet it: at each outside door the ground is level with
the floor, and it glides from one door's height to the next as the viewer
walks (`dropAt` in `walk/outdoorsDrop.ts`, `walk/dropOf.ts`). Decks, outdoor
steps and roofs on posts beside the rooms (`yardOf`) move with it. Its ground
is left out wherever a room is (`walk/footprint.ts`). `at` then ends with the floor: `lng,lat,bearing,1`.
An engine has one world for as long as it runs, so rooms are always in
the own picture, and the engine goes on outdoors.

Stairs come from the drawn steps (`walk/stairWells.ts`), not from the
directions' network, which has only some of them, or from the stairwells'
numbers, which differ from floor to floor in Buildings 03 and 09. Both
ends stand where someone fits and can walk on. A hall with boards or a
skylight of its own keeps that roof and gets no plain ceiling
(`walk/indoorRoofs.ts`). A plain ceiling that would hang under a measured one is
made just over it (`hallCeilings`). A measured ceiling over an open stair names the
floor under its own in `under`, so it is also what someone sees who looks up from
the foot of that stair. The drawings' flights rise 3 m, and the floors are
4.2 m and more apart: `flightShift` draws each flight, its railing and its
landing out to reach from floor to floor. The upper half of a flight is only in the drawing of the floor
above, so a flight is taken from there whole (`flightsOf` in `walk/indoors.ts`), also where this floor has
no slab under it, as in a stair well that goes through several floors. It is drawn out as one piece, by its own place
and not by each corner's: a building's outline that crosses it would bend its steps. Every
face of a step that lies flat has the tread's colour and every other the riser's (`steps` in
`walk/indoorFloor.ts`). The plain floor that fills gaps stays out of wells.
`walk/indoors.test.ts` walks every flight of the main building from both ends and fails where a step is
missing, tilted or in the wrong colour. A hall with a `gallery` in
`indoor-halls.json`, the Winter Garden, ends the walls under its galleries
and landings there. `clears` gives boxes (from and to along, across and up) in
which the closed building shows nothing: it has an outside door and its canopy
in the recess beside the Cashier, in the middle of the rooms. Known fault: indoor walls show from the courtyard through a gap between
the low roof near the Winter Garden and the terrace over it.

The outside doors of the walk are `floorDoors`: they stand on their floor,
not on the real ground. One comes out past the glass
that people see, which for 03-1052 is its porch's, 1.9 m on. Where a drawing has a wall behind one,
`walk/doorways.ts` cuts the opening and lines it. Door 04-260's vestibule is
in no floor drawing, so `vestibules` in `walk/indoors.ts` draws a plain one
between the hallway and the door. Its size is from the outside walls.

A drawing's floor stops up to half a metre short of many outside walls. It
goes on under them, a little lower, so that no grass shows there. Not at a
door, into a stair well or beside a hall's own floor.

The Forestry Laboratory (11) and the Northern Sport Centre (14) open the
same way, from their own drawings (`walk/venueFloor.ts`,
`walk/venueFrames.ts`), and `at` ends with `11-1` or `14-2`. The worker
reads their files itself. Only the building that someone is in is left
out of the outdoors (`hides`). Floor missing between a room and its wall
is filled in, and a door has a wall over it only where walls stand on
both sides. What the walls inside are made of is not known, so they are plain.
Their outside doors are in `facilityDoors.ts`. The ground outdoors is left out where a floor has rooms
(`roomsOf`), and stays under the roof of a porch.

The fronts of the theatres' steps come from `stepFronts.ts`, for the map
and the walk. A front stands 2 cm behind its step's edge, so a wall that
ends there covers it, and each step runs on 8 cm under the next. The
drawing's faces between two wedges and under the plates are left out.

The ground there is the survey shaped to the buildings
(`campus-grade.bin`), not the map's terrain. Colours of lawns are a
little deeper than on the map, where names must be read on them.

## Offices and people

**Find a place** also finds offices, services, research centres, student groups
and people, by name, job title or what they do. Selecting a room lists who is
there. **Explore → Offices and people** browses the same entries by kind. Each has
a link: `?view=offices&group=nugss` or `&person=<profile address>`. Names stay in
the search and the panel. The map's own labels still show an unknown name as its
number. The exception is a group whose rooms are one place (`together`), such as
Over the Edge: the map says its name once, with every number.

PGMaps Field has the same search, the list by kind and who is at a place
(`apps/mobile/src/indoor/offices.ts`, over this folder's `offices.ts`). It does not
draw the names on the map or show live times for the study rooms.

| File                                               | What it holds                                                                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campus-directory.json`                            | What the page reads. Written by the refresh, never by hand                                                                                                                                |
| `offices.ts`                                       | Search, who is at a room, and which place on the map a room number is                                                                                                                     |
| `OfficeDirectory.tsx`                              | The panel and its rows                                                                                                                                                                    |
| `logos/`                                           | One SVG, WebP or PNG per logo, with the address each came from in `sources.json`. A `-mark` beside it is for the 32 px lists and a `-map` for the map ([Edit the logos](#edit-the-logos)) |
| `scripts/indoor-maps/directory/organizations.json` | Reviewed groups: their rooms, the page that gives each room, and how UNBC's sections are sorted                                                                                           |
| `OrganizationEditor.tsx`, `organizationDraft.ts`   | The editor below, and the changes it keeps                                                                                                                                                |

What a group can have besides a name, a kind and a page:

- **`short`**: a second, everyday name, such as "The Bird Cave" for the avian lab.
- **`aka`**: other words to find it by. **`note`**: a line under it. **`parent`**: what it is part of.
- **`rooms`**: the first is the main one. `what` says what a room is, and `enter` gives the
  room to walk to when this one is reached through it.
- **`together`**: its rooms on one floor are one place. Choosing any of them shows them all, as
  with 06-350 and 06-352 for Over the Edge. Each keeps its own number and label.
- **`front`**: with `together`, the room that stands for the others on its floor. Searching for
  06-352, or choosing it on the map, leads to 06-350. Search gives one result for the group,
  whether by its name or by any of its rooms: the front room's number, with "Includes 06-352".
  The card and the pin give that number too. The map's own label keeps every number.
  Without it each room is found by itself. A link to a room still opens that room.

- **`links`**: other pages, each `{ "title", "url" }`, in the order they are shown.
- **`hours`**: when it is open, in the format of `openHours.ts`, which doors use too. `week` has a list of
  times for each day, `dates` has days or runs of days with other hours or none, and `source` and `checked`
  say where they come from and when someone last looked. Both are needed. Times are the campus's own.
  Its card says "Open now" or when it opens next. Add only what a page or a sign
  says. NUGSS, the Bookstore, the Thirsty Moose and Security have theirs.
- **`phone`**: the number of its public desk, written 250-960-5555. Never a person's own.
- **`icon`**: a picture from `placeIcons.ts` for a group without a logo.
- **`show`**: what stands for it on the map at its main room: `logo`, `icon` or `name`. Without it, a group
  with an icon and no logo has the icon, and any other keeps its rooms' own labels.

`order` beside `groups` says who is listed first at a room that several share.

`hall-spots.json` is for a place with no stop on the packaged walking network and no room to go through: the Good
Earth Coffeehouse at 07-228 and the 27 banks of lockers. Each entry is a spot on open floor in front of it and
the points of the network it is joined to, all in plain sight with no door between. `hallSpots.ts` puts a spot on
the network only for a trip that starts or ends there, so no other trip changes. `wayIn` gives it to the page.

`entrances` beside `groups` lists rooms that are entered through another, such as the offices round
a reception: `"07-148": ["07-142", ...]`. It is for rooms with a map location only. Their card says
"Entered through 07-148", and directions go there and say so. A group room's own `enter`, or its
front room, comes first. Each one was checked against the doors on the map and in the owner's drawing.
Leave out a room when the nearest door is not a visitor's way in, such as a storage room, or when it
opens onto a hallway: that one needs a stop of its own. The list is edited in the file, not in the editor.

### Edit it

**Developer → Edit offices** (`?edit=offices`) opens the campus editor at **Offices**. It changes all
of the above, with the map showing the result. Choose an organization in the list or on the map. Add rooms by number
or with **Pick on map**, and move them up or down to set the main one.

The list can be narrowed by type and by what is missing: a room, a logo, a website of its own or hours.
**Find on map** shows all its rooms on a floor. Undo and Redo say what they change, and work from the keyboard.

**Spreadsheet** downloads every organization as a CSV file, a row each. Edit it and bring it back with
**Import**. Nothing changes until you have seen each change and pressed **Apply**, and one Undo takes it all back.
A row with an error is left out and named by its number. A row or a column that is not in the file is left as it is.

- A new organization needs no `id`. It needs a name, a type and a website.
- `hours`: `Mon-Fri 08:30-12:00 13:00-16:30`, a line for each run of days.
- `special dates`: `2027-02-15 to 2027-02-19 closed Reading week`, a line each.
- `links`: a title, then its address, a line each. `rooms` and `search words`: commas between them.
- An apostrophe in front of a room number stops a spreadsheet from reading it as a date. It comes off again.

What each room is, and how we know, is not in the spreadsheet. A room that stays keeps both.

Changes stay in that browser. On the local server, **Save to project** writes
`organizations.json` and `campus-directory.json`. On the website, **Download** gives
`organizations.json`. Put it in place and rebuild without reading UNBC's site:

```sh
npm run indoor:directory -- --offline
```

People come from UNBC's profiles and are not edited here. If the file has changed since the
edits were made, the editor puts them on the newer file and names what changed in both.
Removing a group that has people brings back UNBC's plain entry. Set its section to `null` in
`sections` to hide it.

### Refresh it

```sh
npm run indoor:directory
```

It reads UNBC's sitemap, then only the profiles changed since the last refresh, the
contact pages of its sections, two at a time. A first run or `--all` reads about 900
pages and takes some minutes. Nothing is written if the sitemap has lost a fifth of
its profiles or more than 2% cannot be read. Read what it prints before committing:

- **New profiles, Profiles gone, Moved.** The changes to expect.
- **Reviewed rooms to check again.** A page no longer says the words in `says`. Find
  the new room and edit `organizations.json`.
- **Rooms the map does not have.** A new number, or one misread.
- **New sections to sort.** Add each to `sections` with a kind, or `null` to leave it out.

The **Refresh campus directory** workflow does the same when started by hand and
opens a pull request with the report. A good time is the start of each term.

### What it keeps

Only the name, titles, office and sections of a public profile. Email addresses,
telephone numbers, photographs, pronouns and biographies stay on UNBC's page, and
an office given as a full postal address is dropped since it may be a home. Student
directors are not named. A person who leaves UNBC's site leaves the next refresh.
UNBC's `robots.txt` allows these pages for search and reference and asks that they
not be used to train models.

NUGSS's clubs are left out. It publishes no rooms for them, so the map has nowhere to
show. Add one to `groups` in `organizations.json` if it gets a room.

Each reviewed room gives its source. `drawing` means the room's own label on the
floor drawing and no page confirms it. `reported` means someone who knows the campus
gave it and no page does, as for the NBCGSS Food Bank at 10-3013, Good Earth
Coffeehouse at 07-228 (UNBC only says the Canfor Winter Garden) and both Degrees
counters. These sources disagree:

- **NBCGSS** publishes 07-168 and the lounge at 10-3016. The drawing's "GSS" at 04-249 is older.
- **Over the Edge** at 06-350 comes from issues of 2014 to 2017. 06-352 is reported.
- **The Bird Cave** is at 04-235 on the drawing. The lab's own page gives no room.
- **Thirsty Moose Pub** at 06-254 is reported, with its entrance at 06-260 on the drawing.
- **Parking Services** is 7-256, inside the Bookstore, on UNBC's page and reported at 07-208. Both are listed.
- **IT Service Desk** is 08-265 on its own page and 08-264 on others.
- **Continuing Studies** still lists 10-1024 on its registration page, now a physical therapy room.
- **Enhanced Forestry Laboratory** is building 12 on UNBC's page and 11 on this map.
- **NBC-NIRS** at 10-3540 is reported. The drawing says "Research Office" and no page gives a room.
- **Robotics Lab** is 10-2054 on Computer Science's page. The drawing's "TEXK Robotics Lab" at 08-459 is kept too.
- **Research Data Centre** at 05-135C is reported. The drawing says "Project Room". Search results quote its analyst's
  library page as "Room 5-135", which the drawing calls the vestibule beside it.
- **Health Research Institute** is "TAL 1506" on its contact page, which is 10-1506. An older copy said 1586.
- **Northern FIRE** at 04-250 is its mailing address.

[SparkLab's research directory](https://sparklab.unbc.ca/researchers/?directory=labs) lists 41 labs, centres and
programs and gives no rooms. It was read on 2026-12-26. Those with a room on this map link to their entry there:
**SparkLab directory** on their card. No public page gives a room for the others on campus:

- Bartels, Hydro-Climate Informatics, INFORM, NORREL, the Plant Lab, WEB, MOSH, NWEC, LEAPH, Lifespan Development,
  Social Robotics, the Terahertz Innovation Hub, rock mechanics, the aquatic facilities and the wildlife tissue
  biobank. The drawing names 04-304 and 04-308 "Soils Research Lab" and 04-319 "Wildlife Biology", which may be
  some of these, but nothing says so. Add one when its room is known.
- Off campus: Wood Innovation Research Laboratory and the vibration and acoustics lab in it, SparkLab, the
  Northern Centre for Clinical Research (University Hospital) and the research forests.

Where the vectors came from. Replace any of them with the owner's file if one turns up:

- **Original artwork:** NUGSS (`nugss.ai` and its cerulean #0579ba), NBCGSS (`GSS Logo.svg`, its
  water ripples traced from the bitmap inside it), CDI (its 2016-17 annual report) and NCCIH (the
  cover of a 2026 publication, its colour bands turned into gradients, English wording only) and the
  David Douglas Botanical Garden Society (the cover of its 2026 brochure, lettering as outlines; the portrait alone is
  its `-mark`).
  Over the Edge, SparkLab, the Timberwolves and Northern Analytical Laboratory Services use the
  vectors on their own sites (the laboratory's in its green, without the box). The Northern Sport Centre's is the white logo in its 2024 brochure, in
  the colours of its picture on UNBC's site.
- **UNBC's own system:** HRI, drawn by [unbc-logo](https://github.com/ahzs645/unbc-logo).
- **Redrawn from a picture:** Degrees (measured, lettering included; its typeface is unknown),
  John Prince Research Forest, NRESi, CFUR, Good Earth, the First Nations Centre, the Bird Cave,
  the Thirsty Moose, the Access Resource Centre and the Northern Women's Centre (traced), PGPIRG (its
  tree traced, its letters measured; the line of small print under them is left out), and the
  Northern Pride Centre (bands and fades measured, its name set in Jost), and Khasdzoon Yusk'ut Botanical Garden
  (from two photographs, by its supplier). Its `-mark` is the sprig alone, with solid leaves so that it reads small.
- **Still a picture:** the Childcare Centre's, a child's crayon drawing.

Logos belong to their organizations and are outside this repository's licence. They
only identify the group beside them. Remove one if its owner asks: delete its files,
its lines in `sources.json` and `sizes.json`, and its `logo` in `organizations.json`.

## UNBC class schedule

**Class schedule** under Explore opens `/dev/indoor-maps/classes`. A reviewed classroom card
links to the same page with `?room=08-457`, for example. The separate live building demonstration
simulates events. Only the class schedule reads published timetables.

- **Now & next** follows Prince George time to the minute. A class ends at its stated end minute.
  `?room=08-457&date=2027-01-08&time=14:45` checks a specific date. This includes any term
  whose timed meetings overlap that date. Listings without enough time information stay in Semester.
  Update the 2026–27 closures in `classes/classTimes.ts` from [UNBC dates](https://www.unbc.ca/calendar/undergraduate/semester-dates)
  as new calendars appear. A single dated meeting and an explicit exam take precedence.
- **Semester** shows one regular semester, including historical courses. `?term=202701&room=08-457`
  shows all its class meetings in that room. A day or block in **Week at a glance** filters
  meeting patterns, counting a recurring meeting once in each block it overlaps. Exams have a
  separate filter because they can be in different rooms. A blank result cannot establish vacancy.
- Every destination uses today's public visitor. When reviewing a new room, check its campus, Banner
  building code, unique number, floor and teaching use in the current directory before adding the
  number and floor to `classes/classrooms.json`. A room can be on a different floor than its first
  digit suggests. `classes/schedule.test.ts` checks every link against the packaged public directory.
  No schedule files are read on the map itself.

The [BC Data Mapper importer](https://github.com/ahzs645/bcdatamapper/tree/main/datascrapers/bc/unbc-schedule)
owns the [term index](https://projects.ahmadjalil.com/bcdatamapper/data/unbc-schedule/index.json),
compressed snapshots and optional subject descriptions. Run `npm run unbc:sync` and `npm run unbc:check`
there, publish its change and follow [data hosts](data-hosts.md) to pin the tested version here.
The schedule checks the digest of each decompressed term or subject. A missing semester or failed
download must stay distinct from a room with no matching classes.

## Library study rooms

**Library study rooms** under Explore (`?view=study`) lists the UNBC Library's bookable rooms by when they
are free, colours them on the floors and opens each one's details. Zoomed out, Building 05 says how many are
free. A room's card in the search shows the same. Bookings are made on the library's own site.

Choose how long you need the room and how long you will take to get there. A single opening must
cover the whole visit. `?view=study&studyFor=30&arriveIn=10` asks for 30 minutes starting 10 minutes
after the link opens. The map and Field both refresh the times. The link keeps the request, with
no seat preferences, visitor details or reservation. A route or room link takes precedence.

`study-rooms.json` keeps what changes rarely: names, room numbers, seats, equipment, access and
directions. It comes from the library's public LibCal pages. The photos stay on the library's site.

```sh
node scripts/indoor-maps/study-rooms.mjs           # what has changed
node scripts/indoor-maps/study-rooms.mjs --write   # update the file
```

LibCal's `robots.txt` asks for ten seconds between requests, so a run takes about three minutes. The Research Data
Centre's workstations are left out: only approved researchers may book them.

Two things are live, and `libraryFeed.ts` reads both:

- **Opening hours** come straight from LibCal's hours feed, which other websites may read. The Library's and the
  Archives' office pages show them too.
- **Free times** come through `scripts/library-worker`, because LibCal does not let another site's page read them.
  It is not online yet; its README has the steps.
  `VITE_LIBRARY_URL` is its address. Without one the page links to the library instead. `npm run dev` answers
  in its place. PGMaps Field needs no worker: that rule holds for web pages only, so the app asks LibCal itself
  with the same request (`timesRequest`), and only while its study rooms are on show.

The page asks again every five minutes. LibCal lists half hours, and may leave out the one now running, so a room
free from the next half hour is shown as "Free within 30 minutes" and no room is called taken.

`room-seats.json` has the seats of the student centre's rooms, from the NUSC booking form (May 2025).

## The signs

`/dev/indoor-maps?view=signs` shows every sign of the campus in one place: outdoors, on buildings and in the halls, each
with where it stands and a button to stand in front of it. From that place a wall hides the cashier's sign and one of the exit signs. A click opens its drawing. Shapes, lines and words can be
moved, pulled by their corners, recoloured, put in another order, added and removed, or the whole drawing can go out as an SVG file
and come back from a drawing program. **Save to project** writes the file through the local dev server
(`scripts/indoor-signs-plugin.ts`); on the public site **Download** gives the same file.

`signs/sign-designs.json` (format `sign-designs`, one line to a shape) is the only home of what is painted on a sign. The
map, the walk, the buildings and the halls all draw from it:

- A mark outdoors has the design's id as its `shape`. `signPieces.ts` stands it up, with its `post`, `blocks` and `frame`.
- A building's or a hall's part is `{ "shape": "sign", "design", "spot": [t, u, h], "right": [dt, du], "paints" }`. `right` is the
  way its words run, and its length is the scale. Materials are for the whole building, so `paints` gives each colour one, and the closest is
  taken for a colour it leaves out. The place is called `spot` because `at` on a part means that it is there more than once.
- Metres: `x` to the right of the middle as its reader sees it, `y` up from the ground, or from the sign's own foot on a wall.
  Later shapes lie over earlier ones. `plate` is a metal sheet of its own, with a bare back and a clamp on a post.
- `back` is the id of the design on the other side, for a mark with `bothSides`. Without it both sides are the same.
- `text` is real letters: Arimo and Tinos, whose outlines come from SignForge (`signs/signLetters.ts`). `most` is the widest it may be.
  `said` is where the mark's own `says` goes. `print` is plain lines, for words that nobody could read. **Never make up words**: a
  sign says only what a photo shows.

**Road signs** come from [SignForge](https://github.com/ahzs645/signforge), a submodule in `vendor/signforge`. **Add a road sign** in the gallery, and **Another
road sign** on a road sign's own page, open its catalogue of British Columbia's signs. `signs/roadSigns.ts` turns the one that is taken into shapes at its real
size, and `from` keeps its number.

- Only `state/roadSigns.ts` loads the catalogue, and only when somebody opens it: its index is 1 MB. Each picture then comes by itself, when it is shown.
  SignForge has them in files of a whole section, up to 7 MB; `scripts/road-sign-art-plugin.ts` makes a file of each sign, in the build, the dev server and the
  tests, and leaves out the old manuals. `signs/roadSignArt.test.ts` draws every sign of the catalogue that way: run it after taking a newer SignForge.
- SignForge's code is MIT. The designs of the signs belong to the Province: see `vendor/signforge/NOTICE.md` before using them for anything else.
- To take a newer one: `git -C vendor/signforge fetch && git -C vendor/signforge checkout <commit>`, then `npx vitest run src/pages/dev-indoor-maps/signs` and a look at
  the picker. Designs that were taken before stay as they are. Changes to the catalogue itself belong in that repository.
- R-004, the speed limit, has hollow digits there. Ours are those of the 30 km/h sign C-022.
- **Crossing signs** come in two: the figure walks onto the road. PS-003-L (`crossing`) stands on the reader's left of the road and PS-003-R (`crossing-right`) on
  the right. Two were read in photos, one of each, and both follow this; the other twelve follow the rule. A test holds all of them to it.
- No parking, fire lane, yard waste and the drop-off sign are the university's own, with the province's symbols in them.

## Campus marks

Small things worth finding that the drawing has no room for: emergency exits,
the bank machine, parking pay stations, vending machines, the naloxone kit, a
fountain, a fireplace. `campus-marks.json` holds them and `campusMarks.ts`
says what kinds there are and checks the file.

```json
{
  "format": "campus-marks",
  "version": 1,
  "marks": [
    {
      "id": "cashier-windows-07",
      "kind": "service-window",
      "name": "Cashier windows",
      "floor": "1",
      "building": "07",
      "at": [6, 40.3],
      "room": "07-204",
      "source": "campus photographs, 2026"
    }
  ]
}
```

- `id` is lowercase letters, digits and dashes, and stays the same when the mark
  moves. `kind` is a key of `markKinds`. `floor` is `B`, `1` to `4`, or a Sport
  Centre or laboratory level such as `14-2`. `at` is x and z in the floor
  drawing's own metres. `room`, `note`, `logo`, `source` and `checked` are optional.
- `faces` is the way the front of a sign or a board outdoors looks, in whole degrees clockwise from north, and
  `bothSides` is `true` when its back can be read too. Only the kinds with `front` in `markKinds` have them.
- `shape` is what a sign or board looks like, a key of `signShapes`. With `faces`, the campus model builds it there
  (see "Signs and fences in 3D"). **In 3D** in the places editor sets it.
- `flag` is what flies from a `flagpole` outdoors, a key of `flags`. **Flag** in the places editor sets it.
- `searchOnly` is `true` for a mark that the map leaves out until somebody searches for it, whatever its kind, such as
  the names on the Winter Garden's glass. **Show it only when it is searched for** in the places editor sets it.
- `logo` names a picture in `logos/` for a mark outdoors. It stands in place of the kind's icon on the map, in the
  search and on the card, as for the two botanical gardens. **Logo** in the places editor sets it.
  `checked` is the last day somebody saw it on site, such as `2026-03-14`.
- **Outdoors**, `floor` is `outdoors` and `at` is longitude and latitude. Such a
  mark has no `building` and no `room`.
- Cameras, alarm panels and utility shut-offs are not kinds. The file is public.
- Put a mark on the open floor in front of a wall, not in the wall. Directions
  start their search from that point and find nothing from inside a wall.
- `readMarks` throws with every problem in the file, one to a line.
  `checkMarks` gives the good marks and the problems apart, `markProblems`
  checks one mark and `formatMarks` writes the file. The campus editor's
  [Places step](#edit-the-places) uses them.
- **On the map.** A round icon in the colour of its group: safety, services or
  features. On a dark map the colours are brighter, with a near-black symbol and
  rim (`markGroups` and `markInk` in `campusMarks.ts`), on the web and in PGMaps
  Field. Printed plans and logos keep the light ones. It shows on its own floor only, from the same zoom as **WC**
  (features a little closer), and gives way to room names and washrooms. During a
  trip only marks beside the route show. `campusMarkIcons.ts` gives each kind
  its icon, for the page and for the canvas.
- **Search** finds a mark by its name, its kind and other words for it, such as
  ATM. `exit` alone never lists an emergency exit.
- **Directions** end at the mark's `room` when they can reach it. Otherwise they
  end at the room or washroom on that floor with the shortest walk from the
  mark, and the page says which and how far it is. Outdoors they end on the
  closest path, up to 40 m away. They never lead to an emergency exit, a fire
  extinguisher, a fire alarm, an assembly point, a refuge area, a road sign or a flagpole
  (`noDirections`), and an emergency exit is not in `entrances.json`.

- **Left off the map** until they are searched for: the `quiet` kinds, which are muster points, naloxone kits,
  help phones, accessible and pregnancy parking, signs and flagpoles. **Show safety points and reserved parking** in the page's panel
  shows them all but the signs, road signs and flagpoles, and one that is chosen always shows. Defibrillators stay.
- **Over an open floor** (`marksOverFloor.ts`): with Floor 1 or the basement open, the page leaves out the outdoor marks
  that stand on the decks over Floor 1, such as two bike racks. They would float over the rooms. The chosen one stays.
- **Signs** are found only by a search with a word for them, such as `entrance sign`, so that a search for a lot does not
  list the sign that points to it. One that is chosen has an arrow for the way it faces.
- **Flagpoles** are found only by a word such as `flag` or `pole`, and are left off printed plans.
- **Road signs** need more than `sign`, such as `stop sign`, `parking sign` or `road sign`, and directions never lead to one.
- **Outdoors on the map** they show from zoom 16, so the whole campus stays clear.
  A `landmark` kind (a parking lot, a building without a floor plan) has its name
  under it. The editor shows them all unless **Layers** hides them.

The bike shelters, repair stand, showers, parking lots, residences and other outer
buildings come from PGPIRG's cycling map of May 2013. Its picture was fitted to the
City's outline of building 187676 (about 1 m off in the middle of the points, 2.4 m
at worst for four in five), which gave each position. UNBC's overhead map of August
2025 still names the lots and all those buildings but Maintenance, and its cycling page still lists the repair
stand and two showers. Each shower is inside one of
the washrooms by its dot. The all-gender ones are the likeliest, so the marks stand
there and their notes name them. The page also offers bike storage in the library basement and six
lockers from NUGSS, which are not marked because their places are not given.

The muster points, defibrillators and naloxone kits come from UNBC's Emergency Preparedness Map
of February 2025, whose buildings were fitted to ours. Its symbols are large, so indoors a place is
right to about 10 m, and the notes say so. The map has no muster point 5 or 6. It counts floors by
each building's own room numbers: Floor 2 of 09 is Floor 1 here. The defibrillator in 07 stands
where a photograph shows its sign. Neither defibrillator has been checked on site.

Accessible stalls were read off aerial photos, by their painted signs. The pregnancy spots are those
of UNBC's pregnancy parking map. The other pay stations indoors are not marked: the only map of
them is from 2015. What is in the library comes from the library's own floor maps and its printing page.
That map puts Study Rooms 14 and 15 the other way round from LibCal's room numbers, which are used here.

The `garden` marks are the new botanical garden south-west of the residences and the parts of it that can be told from
the air. Their names are from the garden society's pages (ddbotgarden.bc.ca). The David Douglas Botanical Garden Society
runs two gardens: this one has been Khasdzoon Yusk'ut Botanical Garden since June 2025, and the older one between Lots A
and B, which the basemap names, is the David Douglas Educational Display Garden. A search for `David Douglas` finds the
new one too. The older garden also has marks for the Rotary Pavilion and, as a `bridge`, the Irving K. Barber Bridge.
Their names are from a video of the society's and the bridge's plaque. The rose and peace gardens on the society's plan could not be told from the air and have no mark.

In December 2026 street photos from July 2024 added the bike lockers, the Forestry Laboratory's bike
rack, three campus map boards, two car chargers, six Help Line phones (seven since December 2026) and a pay station in the Sport
Centre's west parking. They also moved both bike shelter marks, muster points 8 and 9, and the
accessible stalls at Lot C and the residences. The photos are not in the project. Not settled by them:

- Whether the Help Line phones work.
- The Sport Centre pay station is known by its shape only. UNBC's parking pages name pay stations
  inside the buildings. The grey cabinet among the stalls of the Residence Parking Lot looks
  electrical and is not marked.
- The bus loop's bike shelter was seen from two stops only.

Lot C's east lane is behind a gate signed No Parking, so its stalls are not drawn. The yard behind the gate is a fenced
area in `closed-areas.json` (see "Signs and fences in 3D").

The outdoor signs come from the street photos of July 2024, each placed from two or more. Which way each faces was worked
out from how wide it looks from different sides, to about 10 degrees. The 2024 lidar survey has five of them, 1 m to the
north-east of where the photos had put them, and the splats made from the same photos agree, so all were moved by as much.
Those five are good to about 0.3 m and the others to about 1 m. The front of the pay parking sign at Neyoh is known to
about 15 degrees. Most of the words are too small to read there, so read them on site and put them in the notes. The board on
the grass by the plaza has the same green top and white panel as the one by the bus loop, so it is marked as a third campus map.

The road signs come from the same photos. Those on their own posts were placed from two to seven photos each and moved
by the same 1 m, which makes most of them good to about 1 m. Those on a lamp post stand where the lamp post does. The ways they face were worked
out from the photos they can be read in, to about 20 degrees, and to about 30 for the small ones on lamp posts.
Look at these on site:

- Nearly all the small plates are too small to read in the photos, so their notes say nothing about the words. Six more lamp
  posts have a plate that could not even be told apart (`lights` 16, 25, 27, 40, 59 and 64 in `outdoor-pieces.json`), and those are left out.
- The eight small white signs with a black symbol and a bar look alike. What they mean is not known.
- Left out too: the street name that hangs from the pole at the University Way junction and the road name over the 30 km/h sign
  on Ceremonial Road, the large white board on wooden posts by the Sport Centre, the sandwich boards, and the notices on walls.
- The numbers on the red parking signs are not drawn.

The lockers on Floor 3 of 06 are a mark, not a bank in
`locker-banks.json`, because their numbers are not known.
Their row is a part of `hallways-06` in `indoor-halls.json` ([lockers.md](lockers.md)): 20 doors along it and two over
each other, counted in the photographs. It stands against the wall of the plan. In the photographs that wall is up to
0.5 m nearer the hallway at the end by the bend and 0.1 m at the other, and everything there is 9% smaller than lockers
are sold, so the photographs were not used to move the wall. Measure the hallway's width there on site.
Between them and the glass screen stands a black storage rack ([shelving.md](shelving.md)). Three photographs give its shape to about a
pixel, 0.85 as wide as it is high and clearly higher than the lockers, which is the Gorilla Rack of 72 by 24 by 84 inches. The books on it are left out.

The two emergency doors on Floor 1 of 07 and the solid stone fireplace in
07-217 are drawn by `plan-fixes.json`.

PGMaps Field shows the same marks from the same file (`apps/mobile/src/indoor/marks.ts`, `MarkLayer.tsx`), with
the same distances, search words, quiet kinds and ends for directions (`markEnds.ts`). There a mark also keeps clear of the
others, the building numbers and the chosen place's name (`clearBoxes` in `campusLabels.ts`). It does not draw the logos,
the 3D signs and fences, or the marks in its optional WebGL floors. Marks are edited on the web only.

## Campus drawing

`campus-site.json` is the campus as lines: buildings, kerbs, every parking stall, tree lines and names,
in tenths of a metre east and north of a point on campus. `campusSite.ts` reads it. It was traced from
UNBC's overhead map of March 2026 and its parking maps, and set on the ground by the
corners of the buildings and by aerial photos. No imagery is in the repo. The Maintenance Building was moved to where the
photos show it.
In December 2026 every row of stalls was set on the painted lines of the aerial photos, first line by line, then as whole
rows. Fitted one by one and rounded to 0.1 m, the two halves of a double row missed each other and the line between them.
Now a row is one fit to all its paint in the photos of 2018 to 2026: an even step, one length and one angle rule along a
straight or evenly curved line. A double row's lines go straight through the line between them, which both halves share.
A row along a kerb starts on that kerb, and a stall between short lines is a T or L whose parts join. What the photos show
as uneven stayed so: a longer or turned line at some row ends, the fan in Lot A. Where a line was
painted again in another place (one hatched space in the west lot, one at the Childcare Centre),
the newest photo counts. The numbers are in tenths of a metre with one decimal.
`kerbs` holds the closed planted islands, on the line of their curb in `campus-curbs.json`, for the count of the stalls and the
printed map. The map draws the islands' edges as curbs only. `unpainted` lists the lines, by their place in `lines`, that
only run along a curb: they close a stall for the count and are not drawn as paint. Tests hold all of this.

- **On the map** `ParkingStalls.tsx` draws the painted lines and stripes from zoom 16.5.
  `keepOnGround` keeps them before the floors and buildings.
- **How many there are** `stallsOf` in `parkingStalls.ts` counts the stalls of a lot from its lines, so the count follows
  the drawing. A stall is the space between two lines side by side, or between two short ticks along a kerb. In December
  2026 there were 1,574: Lot A 471, Lot B 414, Lot C 187, Sport Centre south 182, Residence 154, Sport Centre west 86, by
  McCaffray Hall 33, by the library 10, Lab Parking 9, Residence Court 8, the Childcare Centre 6, the courtesy parking by the
  Library 5, by the Power Plant 4, at the Building 10 loop 3 and on the Ring Road near Neyoh 2. The last three have no mark on
  the map: the loop's are accessible stalls, which visitors see only when they ask, and a red parking sign stands by those near
  Neyoh. A search for
  `parking` gives each lot's number, and a lot that is chosen has a number in every stall from zoom 18
  (`StallNumbers.tsx`), to count on the map. They are not numbers painted on the ground.
- **Residence Court and the Childcare Centre** have a row each, two of its stalls accessible. Their lines come from the
  City's aerial photos of 2018, 2023 and 2026, moved about a metre so that the photos' stalls in the Residence Parking Lot
  lie on ours. They are good to about 0.2 m. The Residence Court row was there in 2003, the other by 2006.
- **Each line against the paint** In December 2026 every stall line was compared with the City's photo of 2026, with 2018,
  2020 and 2023 where a car or shade hid it. Lines are good to about 0.3 m. Where a gutter runs along the
  kerb the paint starts 0.3 to 0.5 m from it, and most lines are drawn on to the kerb all the same. In the west row of Lot C
  it starts 0.55 m out, and is drawn so. A line with no paint stays only along a kerb that closes a row, in `unpainted`.
  `notStalls` marks a gap that is no stall (the ramp in Lot A's north kerb), `alsoStalls` a stall with a line on one side only (the two ends of the Power Plant row), and `yellow` the striped patches painted yellow, which Real materials
  shows in yellow. The Power Plant row was there by 2006, the Building 10 loop's by 2010.
- **Stalls along the Ring Road** are in two places only: five by the Library (20 minutes at most, says the sign; painted by 2006) and two near Neyoh, south of the road to the Power Plant (by 2018). Each is closed by short white lines from the kerb with a T
  or L at the outer end. They were measured on the City's photos of 2018, 2020, 2023 and 2026, which agree to about 0.1 m. Every
  other campus road was looked over on the photo of 2026 and has none outside the lots. Not drawn, as no line marks a stall: the
  blue kerb south of the courtesy parking (about 11 m, with an accessible parking sign), and the cars that stand on the gravel
  beside the road to the Forestry Laboratory.
- **Striped ground where nobody parks** is `hatched`, its corners in order round it, four or more. `hatchLines` paints it,
  its stripes 45 degrees anticlockwise from the first side, so the first side is the one that gives the painted lean. Neither
  it nor the room across it counts as a stall. In December 2026 every lot was gone over on the City's photo of 2026, with
  2018, 2020 and 2023 where a car or shade hid the paint: Lot A has 9 patches, Lot B 7, Sport Centre south 5, Lab Parking 3,
  Sport Centre west 2, the Residence lot 1, Residence Court 3 and the Childcare Centre 1. Lot C, McCaffray Hall and the library
  have none. Outlines are good to about 0.2 m.
- **Roads and walks the basemap does not have** are in `campus-roads.json`, each as the shape of its pavement, with a
  `kind`: `grass`, `woods`, `gravel`, `road`, `parking`, `walk`, `plaza` or `crossing`, or `garden`, `bed`, `water`, `track` or `plot`. `CampusRoads.tsx` draws
  them, with the layers and colours of `groundLook.ts`, which PGMaps Field draws them by too, over the basemap's roads and dashed paths and under its names, in quiet tints for Simple and natural colours for Real materials, each light
  and dark. They are left out over satellite images.
  - **Textures** In Real materials the ground has textures, all made in code (`groundTextures.ts`). One picture covers 5.63 m of
    ground, so a paver keeps its size at every zoom. Its mean is the flat colour below it, and it fades into that colour
    between zoom 17.6 and 17. Each zoom has its own layers, and each layer names its own picture at every whole zoom:
    MapLibre draws a picture that a tile lacks as the last one it used, which once put the court's pavers on Parking Lot A.
  - Sidewalk joints (`groundLines.ts`) run straight across each walk, every 1.5 m, by eye from photographs.
    At the west crossing the joints were traced on the photo of 2023 (`joint` in `campus-paving.json`): the sidewalk, the half
    round of concrete and the fan beside it. The two paths that start there are asphalt from the edge of the concrete.
  - `campus-paving.json` says what the paving is made of: pavers and their direction, border bands, old concrete, slab joints,
    wheel tracks, patches and crushed stone (`chips`). `shapes` holds facts about whole shapes, by name. Only Real materials loads it.
  - Its kind `centre` is the yellow line along the middle of Campus Ring Road, from zoom 16.5. It was traced on the aerial
    photo and breaks where trees, shade or a crossing hide the paint.
  - Cracks are not drawn. They were traced from the 2026 aerial photo until December 2026, but on the map they read as faults in
    the drawing, as did the patches inside them.
  - The aerial and the map differ by about 0.65 m east and 0.7 m north (0.8 and 1.0 m round the Agora court). The paving is
    moved to fit the map.
  - Under the two entrance roofs of the Sport Centre the court is taken to run on to the walls. No picture shows that ground.
  - Border bands are 0.42 m wide. The herringbone is sure at the Agora court and the Sport Centre's front, and likely
    elsewhere. The rotunda terrace, `lab-court` and `health-plaza` were seen from the air only.
  - Colours come from photographs, with white paint as the reference. In street photos asphalt has 0.80 to 0.92 of the walk's
    lightness. The map uses about 0.82, so that a road and a walk are easy to tell apart.
  - Paver pictures repeat every 5.633 m. A direction must be two even numbers of paver widths, 4 apart or a multiple of 4, or
    the bond breaks at the edges.
  - `campus-paving.json` is cut to the shapes in `campus-roads.json`. When the edges of walks, plazas or roads move, make it
    again.
  - Past the edge of campus the ground fades out over 35 m (`groundEdge.ts`), in Real materials only. The picture
    is clear inside campus and waits for the flat ground, so roads and walks show from the first paint. The paint of the stalls
    is white and 10 cm wide there, except in a past year.
  - The ground of campus: one shape of grass under everything, woods where it is forest, then gravel, roads, lots with their planted islands,
    walks and plazas. Positions were read from the aerial photo and the kerb lines. Edges are good to about half a metre in the open and
    less sure under trees and in shade; the woods' edge is rough on purpose. Roads and trails outside campus stay the basemap's. The ground
    under the raised terraces round the Agora is not drawn.
  - The road and loop at Lab Parking. Its corners lie on the middle of the ring road.
  - The gravel road southwest of the Bioenergy Plant. It continues past the end of this shape.
  - The gravel yard north of Parking Lot C (`north-yard`), the track beside the west gravel road (`west-track`), the garden
    society's yard and the two round beds west of the Library, all traced from the aerial photo of May 2026.
  - Campus Ring Road, as wide as it is, with the sidewalk on its outer side and the crosswalks by Building 09 and the
    Library. The basemap's line is up to 3.5 m off the middle of the road and stops growing at zoom 18.
  - The lot between the Library and Building 09, its sidewalk, and the paths from Building 09 to the lot and to Lot B.
  - The walk, the lower path and the steps south of Building 03, with the paths to the lot and along its west wall.
    That last one ends at a wall, so directions do not use it.

  - Khasdzoon Yusk'ut Botanical Garden, south-west of the Residence Parking Lot, as it was in May 2026: `garden` is the
    ground under it, then its planted `bed`s, pond, gravel paths with the labyrinth, and the dirt service `track` round
    it. West of it are the gravel lot, the Rotary Community Garden and the REAPS compost garden with their raised beds
    (`plot`), and the gravel end of Campus Ring Road, which the basemap has as a track.
    The paths' gravel was found by its colour and smoothed; the rest was traced by eye. The edges of the beds, the track
    and the pond are softer than a kerb: allow 0.5 m. Compost boxes, seats, fences and the greenhouse are left out.
  - David Douglas Botanical Garden, between Lots A and B, from the same photo and in the same way: its beds and cattails,
    two ponds, brick and paved walks, gravel trails and raised beds. Where trees hide an edge it was carried on from what
    shows on both sides. The gravel path in the north rock garden is drawn but not in directions, as it was not seen to
    meet a walk. Left out: seats, boulders, signs, the garden shed, the sand and bark in the terrace's beds, the dry
    basin in the middle of the east loop, and the End View Vista and Lilac Walk, whose places are not known.

  - The UNBC Forestry Club's Christmas tree farm, north of campus on the east side of the UNBC Connector trail. UNBC's
    story of 19 September 2016 puts it "north of the Teaching and Learning Centre" along "an access road/walking trail",
    3.4 ha of spruce and Douglas-fir planted a part at a time. No source gives a map. The clearing drawn is the only one found that
    fits: it was forest in 2010, was partly cleared by 2018, was 1.7 ha in the lidar of July 2024, and has rows of small
    evergreens at its north end in the photo of May 2026. The shape (`tree-farm`) is that clearing, so it has to be drawn
    again as more is cleared. Whether trees are for sale is not known.
    W81 goes there from the ring road, by the lane west of Lot C, a path through the trees and the trail, whose line was
    checked against the City's trail layer. W82 is the gap in the trees between the trail and the clearing. Neither has
    been walked.

  - The sidewalks were gone over again in December 2026, all over campus, on the aerial photos of 2020, 2023 and 2026 and
    street photos. 34 shapes are new, 40 changed. The ones that matter most: the walk from Campus Ring Road's crosswalk past the front
    of Building 10 (`teaching-ring-walk`), the walks round Building 08, the walk along University Way and the trails from it, and
    those behind the residences. The edges of the road were put right with their curbs at the round drive by Building 08, the square corner of Lab Parking, the
    east side of Lot A (it was 2 m too far east) and the end of the road to the Bioenergy Plant.
  - `lab-court`, `lab-east-walk`, `lab-lot-walk`, `teaching-lab-east-walk` and `teaching-north` go a little under the building's
    drawing, whose outline is larger than the building there.
  - The places that trees, roofs or shade hide in the photos were checked again on street photos and on how bright the ground is
    in the lidar of July 2024, where paving and grass differ. Still not seen in any source: 2 to 3 m of `lab-court` under the bridge; the last
    3 m to the Agora's north door; where Lot A's asphalt stops at its north-east corner, under gravel and leaves; the south-east door of
    Building 14; the part of `sport-delivery-pad` under the roof. They are drawn straight on from what is seen beside them.
  - `agora-west-path` was bare ground on its south side by the new `conference-ramp` in 2026, so only its paved half is drawn. Look
    again when that work has ended. The joints of `teaching-ring-walk` are 1.6 m apart there and 1.5 m here.
    `university-way-walk-south` is beside a road that is not drawn here, so its road side has no curb. The Power Plant's grey
    wing in the photos is not in our outline of that building.

  Their edges were traced from an aerial photo, to about 0.3 m. Shapes that meet share their edge, or overlap: a strip
  of ground between two walks shows as a break in the path, and `campusPage.test.ts` looks for one.
  `campus-site.json` has both gardens' outlines too, for the printed map, and the tree lines there were cut back to the
  trees that still stand.

- **To print**, **Floor plans** in the campus editor has **Campus map, in colour** (`campusPage.ts`): north to
  the right and each building in UNBC's colour for it, as on UNBC's own map. **Point out a place**
  puts a box and an arrow at a lot or a building. **Places outdoors** adds the muster points, parking and
  the like, with a legend. It saves as a PDF, PNG or SVG.
- **Overhead campus map, as UNBC draws it** (`overheadPage.ts`) is the same drawing laid out like UNBC's sheet of
  March 2026: its colours, line weights, type sizes, directory and notes. Legal is the size of UNBC's own. The shapes and
  the building names are ours. UNBC sets it in Helvetica Neue LT Pro, a bought typeface, so no file of it is in the
  repo. `overheadFaces.ts` names the exact faces first and gives each an open stand-in in `fonts/`, with its licence;
  `scripts/indoor-maps/subset-sheet-fonts.py` makes those files. Under **Fonts** a person can choose their own font
  files, including the `HelveticaNeue.ttc` that comes with macOS. They are read in the browser, kept until the page
  closes and never sent anywhere. `sheetFont.ts` measures each line with the font it is drawn in. The PDF draws letters
  as shapes with searchable text under them; the SVG keeps real text, except in a person's own font.

### Campus through the years

**Show the campus through the years** in the visitor panel puts a year slider along the bottom of the map, from 1994
to 2026 and then the plan to 2040. It is off until someone turns it on. The switch, or the slider's close button, goes
back to the campus of today, and so does opening a building, a place or directions.

- **`campus-history.json`** has what opened when: a `year`, what it is on the map (`building`, `lots`, `pieces`), a
  short `note` and a `source`. `from` is when work on a building began, and its outline is dashed until it opens. A
  date known only from air photos is the first photo that shows it, and its note says "By 2003". To add something,
  add an entry: `campusHistory.test.ts` fails when a building, lot, shelter or footbridge on the map has no date.
  **Open question, for someone who knows the garden:** is the Rotary Pavilion of 2009 (`rotary-pavilion`, its year from the
  garden society's video) the same thing as the Rotary Centennial Gazebo of 2009 (`gazebo`, from the Rotary club's page)?
  Probably: the 2040 plan's "Rotary Centennial Gazebo and view deck" (`callout-1`) is about 7 m from the pavilion. Nothing
  found says so outright, so each has its own entry. If they are the same, remove `gazebo` and give its opening day,
  June 5, and its source to `rotary-pavilion`.
- **`campus-history-ground.json`** has the roads, lots, paths and trails, each with the years it was there: `from`, and
  `until` for the first year it was gone. In this view they replace the basemap's roads inside the `area` polygon, as
  the basemap only has those of today. They were traced from the City's air photos of 1993 to 2026, to about a metre.
  A trail under trees has the line of today from the year it is recorded.
  A `walk`, and most `gravel` and `paved` polygons, are shapes of `campus-roads.json`, `walk-lab-court-3` a part of `lab-court`. A shape
  whose parts are not of one age is cut, each part from the first photo that shows it: 1993, 1997, 2003, 2006, 2010, 2014, 2018, 2020,
  2023 or 2026, or the year of the building it was made with. After a change to a walk in `campus-roads.json`, change it here too.
  Not sure: small walks "from 2003", as the photo of 1997 is too coarse to show them; those by the Childcare Centre, which opened in 1996;
  `keyoh-back-walk`, seen in 2020 only; `keyoh-lane`; the gravel along Neyoh; `pond-bench-spur`, dated by its bench; the south
  plaza of the garden, still being built in 2014. `east-trail` is first seen in 2014 and may be from 2011.
- The buildings from 03 to 10 are one drawing. `shellOwners.ts` gives each of its triangles to the building it stands
  in, and folds up those of buildings that were not there yet. A shared wall stays with the older one. The links that
  the drawing has as part of Building 07 but came with 08, 09 and 10 are outlined in `areas`.
- **Lights, outdoor stairs and ramps** have no dates of their own. `notStanding` gives each the year of the oldest road,
  path or lot of today beside it, or its own `since` if that is later. Marks show only when an entry in `campus-history.json` names them in `marks`.
- The last step adds the proposed sites of `campus-plan.json` as flat areas. They have no height, as no design exists.

### Maps of the campus plan

**Floor plans** can also save the maps of UNBC's _Campus Master Plan 2040_ (2019), drawn again from our own campus
drawing, and one of the botanical garden's concept plan. None is chosen at first. `planMaps.ts` lists them with the
figure each stands for, its layers and their colours; `planPage.ts` draws a page; both are tested in `planMaps.test.ts`.

- **`campus-plan.json`** has what they show: GeoJSON, one feature a line, with a `kind` from `planKinds` in
  `planLayers.ts` and a `status`, `existing` (when the plan was made) or `proposed`. `maps` limits a feature to some
  maps. The file's `buildings` says what each building is for and how it is heated. Write it with `formatPlan`.
- **How it was read:** positions come from the vector drawings in the report's PDF, laid on our building outlines
  (0.4 to 1.3 m for most buildings, 3 to 5 m at the residences). The concept plan and the details of the Agora Walk and
  the Quadrangle are paintings, so what only they show was traced by eye, as was the garden. Texts are ours. No picture
  or artwork of the report is in the repo.
- **Region maps:** the outline of the province is the Freshwater Atlas's watershed groups. The lines between UNBC's
  regions are bent to fit towns, as the report's map is a sketch. `campus-region.json` has the roads (City of Prince
  George) and rivers (Freshwater Atlas) under the city maps, made by `scripts/indoor-maps/plan_base.py`.
- **Unsure:** the report draws old and new walking paths alike, so which are proposed is worked out from its map of
  today's paths. Heating loops are sketched, not surveyed. Three numbered landscape areas have no name in the report.
  Facilities Management (building 20) was built after the plan, on two of its sites.
- **In other documents:** every page is cut at its map's frame before it is saved (`cropOps.ts`), rather than clipped,
  as `document-kit` and some drawing programs leave an SVG's clip paths out. A name that crosses the frame is left out.
  An SVG of a page can go in a `document-kit` figure (`image(png, { svg, width, height })`) or a slide (`writePptx`).
- Maps of what is proposed say so under the map and are drawn with proposed buildings dashed. They are never part of
  the live map that visitors see; [the campus editor](#edit-the-campus-plan) shows and edits them.
- Not made again, because they are not maps: climate charts, the parking table, photos, sign drawings, road sections
  and the wellbeing wheel.

## Rooms on the campus map

At zoom 16.8 the buildings' roofs give way to one floor of each building, drawn
in place on the map. Zoom out below 16.6 to see the exteriors again. A search,
a building number, a floor or a trip step moves the
same map there. The main building, the Sport Centre and the Forestry Laboratory
each remember their own floor; the menu follows the building nearest the middle.

In 3D the selected floor sits on the lower part of its building. Windows,
outside stairs, railings and terraces remain where they fall below that
floor. Only the selected floor has room detail, names and directions.
After clearing terrain depth, the tilted web view restores the exterior
wall depth below each cut so the ends of interior flights stay behind
the façade. The mask excludes roof supports, outdoor steps and guards.
Floor 2 also retains the outdoor deck in plan view. Other plans and
the basement show the selected drawing alone.

| File                                              | What it holds                                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `mapFloors.ts`                                    | Turns a floor drawing's metres into map positions, names and lifts. No DOM                         |
| `liftCars.ts`                                     | Where each lift's car and door are, and the line into the car. No DOM                              |
| `floorLayer.ts`                                   | The MapLibre custom layer that draws one floor                                                     |
| `floorOverlay.ts`                                 | Room labels, lifts, the route and its ends, on a canvas over the map                               |
| `roomSigns.ts`, `roomNames.ts`, `room-names.json` | The names on the campus signs, where the drawings use another; shared with PGMaps Field            |
| `roomLabels.ts`                                   | Which rooms are labelled, with what words, and how close the map must be; shared with PGMaps Field |
| `FloorLayers.tsx`                                 | Loads the floors and swaps them                                                                    |
| `state/mainFloor.ts`                              | Works out a floor of the main building in slices                                                   |
| `tripShape.ts`                                    | Which floor and stretch each indoor step of a trip covers                                          |
| `tripGuide.ts`, `stepCamera.ts`                   | A trip as a guide walks it, and the camera that follows; shared with PGMaps Field                  |
| `floor-placement.json`                            | Heights and placements, written by `scripts/indoor-maps/place-floors.py`                           |

- **Files.** A main floor is the visitor's own `.bin`, checked against the hash in
  its manifest. The visitor already reads Floor 1 on startup. The map prepares
  its selected floors and their GPU buffers on a change of zoom at or above
  15.9, or immediately when a floor opens. Each building keeps its exterior and current floor loaded across
  zooms. The 220 ms fade (`FADE` in `floorLayer.ts`) reverses from its current
  opacity. On a change of floor the last floor stays under the new one until that
  is opaque, then fades as well (`floorReplaced`), because the floors differ in
  outline. While a floor is still being read, the map says **Opening Floor 2…**
  and keeps the last floor, or the exterior and the building numbers. A failed
  read keeps them too and offers **Retry**. See the
  [zoom measurements](map-layer-loading.md#unbc-campus).
- **Slices.** Cutting a floor out of the shells, laying it out and putting it in
  its materials took a phone up to 1.4 s in one go. `state/mainFloor.ts` now does it
  a few milliseconds at a time, so the map keeps moving, and stops when another
  floor is asked for. The file is unzipped by the browser away from the page's
  thread (`inflated` in `src/lib/fetchJson.ts`). Slicing changes nothing in the
  result: `state/mainFloor.test.ts` compares it with the work done in one go.
- **Cutaway.** Each exterior uses its own drawn floor's elevation. A shader
  keeps the lower part opaque while the upper part fades. Both passes
  use the same vertex buffer. The main campus uses its fitted ground and
  slab heights. The other venues use their surveyed floor elevations.
- **Depth.** The ground beside the building is higher than some floors. The layer
  clears the depth buffer first, so terrain never hides a floor, and sets its own
  near and far planes, because floor, tint and stairs are centimetres apart.
  MapLibre hangs a side from each edge of a terrain tile to cover the gaps between
  tiles. With the depth cleared nothing hides them, and a route, path or outline
  drawn after a floor ran down them as long streaks. `dropTileSides` leaves the
  sides off for the rest of the frame.
- **Placement.** The main building uses the City alignment above, including a
  locally saved draft. The other two are turned, never stretched, onto City
  outlines 187677 and 187629 by `place-floors.py`, which fits walls to the outline
  (median gap 0.19 m and 0.13 m, overlap 97% and 98%).
- **Heights.** Floor 1 stands at the ground the LiDAR gives its doors and the other
  main floors at the drawing's own heights above it. The Sport Centre's
  storeys are drawn 4 m apart for looks: nothing measured says so. The laboratory's Level 2 is 2.9 m up. Nobody measured
  it: its roof (5.75 m at the low side), its window sills (3.8 to 4.1 m) and its 16 stair rises all fit that.
- **Names.** `roomLabels.ts` ranks every room, because a floor has up to 444 of them.
  Where a sign on campus says something else than the drawing, `room-names.json` has the
  sign's words (Canfor Winter Garden for Multi Purpose Hall 07-216). They replace the drawing's
  on labels, cards, search and directions, and search still takes the old name.
  Landmarks (Bookstore, Library desk, lecture theatres) show at every zoom. Washrooms
  (**WC**), classrooms by number and lounges, then laboratories, then offices by number
  follow as the map comes closer. Corridors, stairs and plant rooms are labelled only
  when selected. `showsFrom` holds the steps in screen pixels to a metre of floor, so
  the campus map and Field's orthographic drawings share them. A crowded spot goes to
  the higher rank, the same words are not repeated nearby, a label on the map keeps its
  place against a newcomer, and labels fade in and out. While a trip shows, only
  landmarks and rooms within 9 m of it are labelled. An unknown name shows as its
  number, since it may be a person's.
- **Selecting a room.** Click a name or the coloured floor inside a room.
  Hover lightly darkens its existing colour. A click or tap applies a deeper
  shade. The map intersects the pointer with the drawn surface at its own
  height and respects holes in the outline. Within a shared suite, the
  nearest label on that surface selects the room. Shared
  circulation areas retain their individual point targets.
  **Find a place** also accepts verified model numbers, including 04-313
  on Floor 3. A number without a visitor directory entry opens its location
  and has no directions. Unnumbered rooms show their use and floor.
- **Doorways and lifts.** On the web map the walking surface, slab and blue
  doorway strip have distinct depths. The strip spans the opening and is at
  most 16 cm deep. A purple floor and arrows mark each lift's car. The brown badge retains its
  meaning for uncertain service.
- **PGMaps Field** uses the same ranks on the Sport Centre and Forestry Laboratory
  floors (`FacilityDOM.tsx`) and `campusLabels.ts` for its building numbers. The pinned
  OpenIndoorMaps visitor draws its main building floors, and asks `visitorLabels` in
  `roomLabels.ts` which rooms are named and which labels show.
- **Trip steps.** The visitor's instructions say which floor they are on but not
  where. `tripShape.ts` asks the visitor's route worker for the same path and pairs
  its turns and lifts with the words. Over 70 test trips it placed 1,064 of 1,103
  steps. A step it cannot place highlights its whole floor, never a guess.

The visitor's own viewer still loads, hidden, because it supplies the search, the
directions and the checks on both. `InteriorExplorer.tsx` is only for the local
drawing review (`?review=1`).

## Run locally

Use the normal PGMaps development setup with dependencies and pinned packages
built. Without a build of OpenIndoorMaps the page uses the pinned visitor that the site publishes.
To work on that project too, place it beside PGMaps or set `OPENINDOORMAPS_DIR` to the
absolute path of its checkout for both Vite and the tests. From PGMaps run

```sh
(cd "${OPENINDOORMAPS_DIR:-../openindoormaps}" && npm ci && npm run build:campus)
npx vite --host 127.0.0.1 --port 42173 --strictPort
```

Rebuild the visitor and reload the page after editing OpenIndoorMaps.
The general “Verify access on site” reminder defaults to off. To enable it,
run `VITE_CAMPUS_ACCESS_REMINDER=true npm run build:campus` in OpenIndoorMaps.
Route-specific warnings continue to appear in either mode.

## Try the map

Run `npm run indoor:check` for the indoor suites and `npm run indoor:check:web` for the
[desktop and phone journeys](indoor-journeys.md#run-the-checks) using the pinned public visitor.

- Zoom in on a building until its rooms show, then change the floor from the menu.
- Choose **Bookstore** under the search field, then switch between **3D** and **Plan**.
- Choose **Try 08-155 → 10-1060** to see a 30.1 m walk on Floor 1.
- Route from **10-1000** to **10-2000** with the profile that avoids steps.
  Select the arrival instruction to see Floor 2.
- **Open in OpenIndoorMaps** carries an indoor place or indoor route into the public
  viewer using its opaque place keys.

With the default build and the development server running, test the integration from PGMaps.

```sh
PGMAPS_E2E_BASE_URL=http://127.0.0.1:42173 npx playwright test tests/e2e/indoor-maps.spec.ts --workers=1
```

## A venue package for other screens

`npm run indoor:venue -- <folder>` writes `venue.zip` and `venue-source.json`: everything a kiosk needs to show the
campus as this page does, without asking PGMaps anything while it runs. Campus Hub Cloud keeps a copy.

| In the package         | What it is                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `campus.js`, `assets/` | The packaged visitor, with `drawRoute` to show a walk it did not find itself, and `setBearing` for a screen that knows which way its reader faces. GeoToolkit has the same two |
| `venue.js`             | `openVenue(campus, worker)`: `planTrip.ts` with the shipped rules, paths, obstacles and landmarks inside it, and the helpers for hours                                         |
| `venue.json`           | Every organization, mark and room as one flat list, with its hours, phone, logo and the key directions know it by, and every lift, stair and ramp that can be named as closed  |
| `logos/`               | The logos that the list uses. `venue-source.json` says where each came from                                                                                                    |

- `plan` gives the page's own steps. `link(index)` opens this page at the same step, with the closures of that moment.
  `venue.test.ts` plans trips both ways and compares every message.
- `outages` takes the items of an `out-of-service.json`, from whoever runs the kiosk. They are added to the
  campus's own. One that cannot be read is left out.
- No person is in the package. A mark with no known way to it has no `walk`, so nobody is sent there.
- The same commit always gives the same bytes. `venue-source.json` names the commit, and says `-changed` when it was
  made from files that are not committed.
- Raise `version` in `venue/places.ts` when a reader of the old list would misread the new one.

## Ownership and distribution

The UNBC page uses version 2 of the visitor interface in
[`campus.ts`](../src/pages/dev-indoor-maps/campus.ts). One visitor powers the
indoor and outdoor directions panel.

| Responsibility                 | Implementation                                                                                                                                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GeoToolkit `/indoor`           | Room lookup and search interface, versioned drawing and graph providers, worker lifecycle, outdoor shortest paths, floor projection, routing across public hallways, doors, ramps, stairs and lifts, accessibility filters and comparison of combined journeys |
| GeoToolkit `/indoor/rendering` | Optional Three.js scene, plan and 3D floor controls, camera, label selection, room focus and route display                                                                                                                                                     |
| OpenIndoorMaps                 | Public room names, opaque keys and positions, native search ranking, approved drawing and graph revisions, UNBC access rules, worker entry points, asset verification and instruction text                                                                     |
| PGMaps                         | Development page and search fields, City alignment, trail data, point snapping, proposed entrance matches, local restrictions and map display                                                                                                                  |

For **Bookstore → 10-1060 via outdoors**, PGMaps resolves each candidate
entrance through `campus.directory.pick(number, floor)`. The visitor worker
checks if each indoor approach is possible under the current rules. PGMaps
passes the trace edges to GeoToolkit’s `createOutdoorRouter` with explicit
preview access. It supplies the resulting walk and its priority to `campus.selectIndoorJourney`.
GeoToolkit compares the valid combinations, including the estimated distance
to each door. PGMaps shows the chosen legs in order on the same trip.

To add a campus, provide its directory, drawing loader, floor projection,
public graph and access policy through the toolkit interfaces. Configure
the map fit, trail data and explicit entrance pairs for that site. A room
label alone is insufficient to identify a destination or establish a door.

The visitor allowlist covers the module, its two workers and the campus
and floor binaries from `build/campus`. A separate loopback check guards
the optional Sport Centre plans and Reviter interior packet. Keep private source models
outside this integration. The City alignment belongs to the PGMaps development
page. The standalone indoor viewer works independently of the basemap.

PGMaps imports the outdoor router from the pinned GeoToolkit submodule
through `@pgmaps/geo-toolkit/indoor`. After updating that revision, run
`npm run toolkit:build` in PGMaps. Synchronize the public visitor modules
in OpenIndoorMaps as described in its [campus build guide](https://github.com/ahzs645/openindoormaps/blob/main/docs/unbc-central-hallways.md#public-routing-and-toolkit-updates)
and rebuild the visitor. Run `node scripts/indoor-maps/prepare-entrances.mjs`
in PGMaps to check all 24 matches against the public projection.
After reviewing changes, use `--write` to regenerate the ground controls
in `entrances.json` and the additional links and distance table in
`approaches.json`. When changing `campus-paths.json`, check the ground
grid bounds and refresh its input digest in `campus-ground.json`. Run
`prepare-ground.py` again when a path goes past the grid. It keeps the
heights already there and adds rows or columns on that side.

Keeping
only the directory in OpenIndoorMaps would also require a versioned source
for the public drawings, graph and campus policy. The downloadable atlas has
its own planner. Keep it separate until its review modes have parity tests.
The original links were accepted as placed on 18 December 2026. Trips through
the additional entrances show a site check specific to each approach.

## Match campus photos locally

Open **Explore → Match a campus photo** on the development map, or go
directly to `/dev/indoor-maps?view=photo`. Choose the main campus, EFL or
Sport Centre and open one or more original photos. The photos, their
cameras and paired points are kept in this browser. They are uploaded only when
**Save to the photo map** puts them on a photo map that is on a server.
**Continue with the last photos** opens them again after a reload.
Opening another set replaces them, and **Remove photos** deletes them.
Keep photos, camera files and other location metadata outside the
repository.

From 768 px up the page is a workplace like that of the photo map (`matching/`, arranged by `public/photo-match-layouts.json`): the
photo with the model over it and the campus model as panels, under a ribbon with _Photos_, _Match_ and _Camera_. Its commands are also
buttons in the steps. **Beside the model** opens the same photo in the [photo workplace](#the-photo-workplace), and **Match to the model**
there comes back. Both wait until a camera that was just found is saved, as the other page reads it from the photo map. The way back leads
to the list the photo was opened from (`&desk=`). `CampusPhotoWorkspace.tsx` makes each part once: the workplace puts them in its steps and
panels, and a phone in the sheet under the photo.

1. Each photo with a nearby GPS fix starts 1.6 m above mapped ground.
   A photo without GPS starts a coarse search around the selected model
   if there is enough skyline. Inspect the suggestions before choosing
   one. Unlocated photos have no pin until you choose a view or click
   near the camera on the model. A click on a deck
   places the eye 1.6 m above the deck. The search considers nearby
   positions, using the recorded heading and lens when available.
2. Select a thumbnail, then check the suggested views. **Use view**
   takes one. **Not settled** means other views fit about as well: the
   camera stays where it was until you choose. **Swipe** moves
   the divider. **Side by side** shows both pictures with one zoom and
   marks the pointer on both. **Blink** shows the model while you hold B.
   In **Blend**, **Side by side** or **Model**, drag to turn the camera,
   or drag with Shift to roll it. **Light** brightens the photo on screen
   only. **Roof gaps** colours the photo's outline by how far it is from
   the model's: a tree above a roof reads as off.
   When zoomed in, drag to pan
   and fit the picture again to turn. Click the plan to move the
   camera, then **Search here** to try the adjusted location and lens.
   In **Blend**, **Buildings only** keeps the photograph visible outside
   the projected campus surfaces. **Outlines** traces the model silhouette,
   roof edges and long wall corners at their projected positions. Adjust
   **Model opacity** to compare the two, or turn off **Buildings only** to
   blend the full scene. **Walls only** leaves photographed roofs and
   decks clear in the building overlay. The nearest triangle still
   blocks everything behind it. This filter does not remove a storey
   or estimate the height of a roof. The main campus photo model uses the existing
   ground grid to extend full walls downhill where grade falls more than
   0.5 m below Floor 1. Sparse samples leave the base unchanged. Short
   returns, steps and openings keep their drawing elevations.
   Trees and vehicles in the photo can hide surfaces
   the model shows.
3. Inspect the sides of the building, roof steps and entrances. The
   reported pixel difference measures the roofline only. Trees, a
   cropped roof, repeated facades and simplified geometry can give a
   convincing match at the wrong location.
4. For a closer check choose **Match landmarks**. Pair at least six
   distinct corners in the photo and on the model, spread across the
   frame at different distances and heights. **Compare view** reports
   the fit in pixels and leaves out one point at a time to estimate
   the largest miss at landmark depth. The table lists every point's miss
   and marks the one farthest off. Check that point before choosing
   **Use camera**.
   The model opens looking the way the photo does when its place is known.
   **Snap to corners** takes the corner or edge beside a click, the nearer
   surface first. Lamps, outdoor stairs and shelters can be paired too.
   **Hold** keeps the eye height, the place or the lens as it is while the
   points move the rest. Points can fit well from under the ground: the
   window says so and offers **Hold eye height**. Let go of **Lens in the middle** only for a photo that was cropped on one side
   or had its uprights straightened: the points then also find where its lens looks. These checks measure agreement with the model and
   do not establish absolute camera accuracy.
   For distant views, choose **Terrain** to check the camera against
   the same terrain profile used by Visual Quality. This needs a network
   connection. The solid amber line shows bare ground, the dashed line
   assumes 25 m trees and teal lines show visible model roof edges.
   Use **Show buildings** for the same overlay and opacity control here.
   Drag to turn the camera. The count measures agreement with the
   skyline at the current angle. Similar ridges can give the same score,
   so check landmarks as well. Opening a saved camera also works for
   aerials aimed at campus within 1.6 km of the model centre.
5. On the main campus use **Edges** to inspect visible rooflines, corners,
   glazing, doors or rails. Green traces have a nearby image edge. Dashed
   amber lines lack a close match. Dotted magenta lines are strong image
   edges on a visible surface with no nearby reference. The category comes
   from the model. A line alone cannot identify a missing door, glass panel
   or handrail. **Refine with edges** appears only when the small change of
   heading and pitch improves agreement on withheld elements too.
   The preliminary camera search gives less weight to the roofline
   than before. Roof edges are excluded from angular refinement and
   the alignment count. The edge review keeps repeated roof flags
   separately under `roofContext`. The main photo overlay may include
   approximations from floor slabs even where detail is absent in Revit.
   Dotted grey frames are too narrow or clipped to assess. At preview
   resolution, an opening needs two visible jambs at least eight pixels
   apart and a visible cross edge. Each of these edges must span at least
   eight pixels. The review saves excluded IDs in each frame's
   `unresolved` list and leaves them out of repeated discrepancies.
   At the Building 03 loading bay, **Compare Revit glazing** overlays the
   original projected spans in dashed blue. Two T-shaped openings use
   estimated exposed glass in the visitor shell. Their review source is
   `display`. Neither these adjustments nor unresolved openings can drive
   automatic camera refinement.

   **Compare windows** checks every main campus photograph with a
   camera estimate in one local worker. Find a Revit ID to see the same
   window across photos. Blue dashes show original panel sides projected
   onto the registered wall, gold shows the display adjustment and green
   dots show detected sides. The worker looks for opposing edges around
   dark or cool glass independently of any display adjustment. Reflections,
   shadows and multiple panels in one opening can confuse this test.
   A measured width estimates visible glass at the registered wall scale.
   It cannot establish the full panel width behind cladding.

   Two cameras more than a metre apart must support a comparison.
   Widths that vary by more than 20% from the median are inconclusive.
   A consistent width miss above 25% flags a span for inspection.
   A common displacement across three separated, unadjusted openings
   suggests checking the camera. A patch only wins when the widths and
   side positions agree and the projected sides improve by more than
   one preview pixel in every contributing view. **Save comparisons**
   exports the findings by photo number and element ID. This comparison
   never accepts a camera, changes the model or enables wall projection.

6. **All cameras** frames the estimates together. Choose a numbered pin to
   switch photos. In **Find photos** click a point on the 3D model to list
   cameras with an unobstructed view of that point. The model can account
   for a nearer wall. It cannot see a parked vehicle or tree in the photo.
7. Review the alignment of one reference photo and select **I checked
   the alignment**. **Match overlapping photos** checks the remaining
   photos against that reference. Choose which estimates to apply.
   The median and 90th percentile are in preview pixels, at most 480 px
   on the long side. These are relative reprojection errors in regions
   withheld during fitting. A wrong reference camera can carry its error
   to other photos. A change of camera clears its review and projection.
8. **Project onto walls** previews the checked photo on the visible, nearly
   vertical faces of the model. Orbit to inspect the texture. This leaves
   the campus model unchanged. **Save edge review** lists unresolved
   segments by photo number and repeated discrepancies across checked
   viewpoints more than a metre apart. Positive element IDs refer to
   Revit. Negative IDs refer to derived shell lines. These are leads to
   investigate. Shadows, material changes and camera offsets can all
   produce repeated discrepancies.
9. Turn on **I checked the alignment** to accept a camera. If it moves
   afterwards, **Put the accepted camera back** returns it. **Check
   sheet** saves the photo and the model as one picture with matching
   point numbers and what is still open. Coordinates are left out unless
   you tick them.
10. **Save cameras** writes a local JSON file. To resume, select the
    JSON and original photos together in **Choose photos**. With photos
    already open, use **Open cameras**. Use unique photo names.
    **Copy estimate** exports a single case compatible with Visual
    Quality's **Open cameras**. Saved views are review candidates.

### Shared matching code

Visual Quality and the campus match photos with one set of parts.

| Part                                                                       | Where                                             |
| -------------------------------------------------------------------------- | ------------------------------------------------- |
| Picture area: swipe, side by side, blend, blink, one zoom                  | `PhotoStage`, `CompareControls`                   |
| What a place gives it: its view, camera, guides                            | `photoScene.ts` (`PhotoScene`)                    |
| Photo strip, candidate card, _Not settled_                                 | `PhotoRow`, `CandidateCard`                       |
| Paired points: table, marks, undo, the point farthest off                  | `PointPairs`, `pointPairs.ts`, `pairResiduals.ts` |
| A corner beside a click; a camera under its floor                          | `snapPick.ts`, `groundCheck.ts`                   |
| Outline coloured by how far off it is                                      | `OutlineGaps`, `outlineGaps.ts`                   |
| Accepted, moved, put back                                                  | `AcceptedCamera`                                  |
| Open and save cameras                                                      | `CameraFiles`, `cameraAssignment.ts`              |
| Check sheet                                                                | `SaveCheckSheet`, `checkSheet.ts`                 |
| The large window, the **Layers** button and its rows, what was chosen last | `PhotoLayers`, `photoLayerChoices.ts`             |
| Drawing lines, areas, points and labels over a photo in map symbols        | `photoDraw.ts`                                    |
| Which part of a line something hides, from the distance each pixel sees    | `photoOverlay.ts`, `photoHitBuffer.ts`            |
| Lines of a local model as the photo's camera sees them                     | `surfaceLines.ts`                                 |
| Looking around inside a panorama                                           | `PanoramaView`                                    |
| Heading, tilt and roll from the skyline, searched over every heading       | `wideOrientation.ts`, `skylineFit.ts`             |
| The camera's place, searched round a rough one                             | `photoLocationSearch.ts`                          |
| The terrain from a camera, a photo laid on the ground, a pixel's ground    | `photoViews.ts`                                   |
| When a camera solved from paired points can be trusted                     | `pointSolve.ts`                                   |

Each place has its own list of layers and symbols: `photoLayers.ts` in `src/pages/dev-forestry`, and
`photos/photoLines.ts` on campus.

Components are in `src/components/photo-matching`, logic without a page in
`src/lib/photoMatching`. The Michael Simulator and Field notes import it from there too, never from
`src/pages/dev-forestry`, whose files of the same names only pass it on. A new place fills in `PhotoScene` and passes it to
`PhotoStage`. The interface asks for no sky, compass or GPS, so a photo
taken inside a building can use it with an indoor scene.

Each place keeps its own camera search, checks and tolerances. A
hillside's skyline and a building's roofline are different evidence. The
tie margin behind _Not settled_ is measured for each search
(`VIEW_TIE_SHARE` in `campusShot.ts` on campus).

`src/lib/photoMatching` supplies the EXIF reader, lens and pose maths,
skyline readers, angular refinement, landmark solver, comparison
gestures, XFeat detector, geometric verification, held-out transfer checks
and camera file format for Visual Quality and indoor maps. The surface
lookup in `photoOverlap.ts` accepts a terrain ray intersection or the
nearest mesh hit in the source camera. Close-range views fit translation
and rotation jointly. The terrain workflow retains its GPS and rotation
checks. The bundled detector has a fixed descriptor grid. Keep the
800 × 600 input, discard padded detections and map the retained points
back to the original frame before verification.
Terrain scoring allows for canopy. Building scoring projects the roof
and closest facade from a 25 cm search grid, and checks the image for
wall edges. Each search runs in a worker, with at most two photos in
progress. The picker and the live engine use the full exterior mesh.
SmartImposter uses the skiing and Visual Quality scene host, with a
local WebGL fallback. Procedural vegetation and ground are excluded
from the comparison.

The existing `prepare-exterior.py` rebuild also writes `campusPhotoEdges.bin`.
These lines are of the drawing alone. `walk/lines.ts` takes away what a cut of `outside/` removes and adds the edges of what `outside/` puts there
(`walk/outsideLines.ts`), so that the lines over a photo, **Snap to the lines** and the check are of the model as it is shown. Until 31 December
2026 they were of the old drawing, and shares of outdoor photos from before then cannot be compared with later ones.
It retains exposed openings and selected railings from the pinned Revit
export, then adds corners and eaves from the combined exterior. The
visitor shell is simplified and includes site geometry from other sources.
EFL and the Sport Centre use their own shells for perspective and depth.
They have no main-campus Revit edge layer. The browser needs neither
the private Revit file nor an upload of the photograph.

## Campus photo map

**Campus photo map** in the sidebar, or `/dev/indoor-maps?view=photos`, shows where every photo was taken and which way it
looks. It is empty until you add photos: on the public site they stay in the browser and are never uploaded, and none is kept in
this repository. A [photo library server](photo-library-server.md) keeps them for everyone on its network instead. Its code is in
`photos/`.

### How photos are drawn

Photos whose dots would touch are drawn as one dot, a **stand** (`photos/stands.ts`), worked out again for each half step of zoom. Its
size tells how many there are, and a click lists them. Zooming in alone would not do: a phone indoors often records one
place for many photos, and in the first walks half of all photos were at exactly another's place.

From zoom 17 a stand has a short nose for each way its photos look, and a panorama has a ring, as it shows all sides. Further out
there are only dots. Only the chosen photo has its whole view drawn: a ring for a panorama, a wedge for others. With a wedge
for each photo, 1,700 of them covered the buildings under them. Numbered groups were tried as well, and lost the shape
of the walks and the directions.

**Ground the photos look over** shades it as one flat area, 14 m out from each photo (`photos/seenArea.ts`). It is off to start. It shows
where no photo looks from near by. Walls are left aside, so a photo beside a building shades some of its inside as well.

### Photos of one spot

Click anything in a photo beside the model, in the model beside it, or in the first-person view with **Find photos**, and the
sidebar lists every matched photo that shows that spot, the clearest first. A thing on the to-do list has **Find every photo that shows
it**. The list can go by nearness or date, each small picture is cut out round the spot, and lines on the map go to where each
photographer stood. The spot is in the address (`spot=lng,lat,height,floor` and the way its surface faces), so it can be shared.

A photo counts only if nothing of the model stands between (`photos/sight.ts`, `photos/sightings.ts`). Each camera has a picture of how far it sees in the
model, 128 pixels long, from `sight` in `walk/stage.ts`, with the lens off the middle where the photo's is. Glass and trees hide nothing. A rough camera may be 0.8 m out and a good one
0.35 m, except when it looks at the surface from behind: then a wall 8 cm thick already hides it, or a poster would be found from
the next room. Photos with only the phone's own place are left out: they are metres out, and may face another way.
Each floor of the model has its own heights, so a spot is on one floor or outdoors, and only photos of the same one are asked.

The list says how much a photo shows from the pixels a metre takes up there: under 60 is **From afar**, from 60 on **Its shape and
parts**, from 200 on **Fine detail**. A slanted view counts for less.

**Where to photograph next** does the opposite for one floor (`photos/gaps.ts`). From places 2.5 m apart along the halls it looks at the
walls up to 10 m away, in patches of half a metre, and finds the patches that no matched photo shows at 60 pixels a metre or more. The
twelve photos that would add the most are numbered on the map, and **Stand here** opens the first-person view there. Nobody is sent
into a room, as it may be someone's. It is for indoors only: outdoors most photos had only the phone's place when it was made,
so nearly all of campus would have counted as missing.

### Many photos solved together

A walk with GPS can be solved as one (tried on 29 December 2026 with 965 photos of a 15-minute walk outdoors at dusk). What worked, all
with pycolmap (BSD) and the campus model, outside this repository:

1. One global reconstruction. Its directions were good, but over the whole walk its places bent by tens of metres.
2. The places solved again from those directions, with the phones' GPS as loose anchors, then adjusted together.
3. Stretches of 36 photos, each fitted by itself to the walls and ground of the model. A camera is **proven** when two stretches
   put it within half a metre of each other. The proven ones anchor the next round, and so on: 144, then 266, 324, 398, 488 and 540.

What was not used in the fit agreed: the eye was 1.61 m over the model's ground (median), and 93% were between 1.0 and 2.1 m. The 21
outside 0.9 to 2.4 m were left out, and the one of them that was looked at was wrong. The other photos looked at beside the model, nine of nine, lined
up. All stay **rough** until a person has looked. Fitting photos to the solved courtyard alone did not work: both that were looked at were wrong.

**Placing one photo from others.** What the walk left over, and old photos with no location at all, were placed one at a time from
pictures whose place is known (the same day, with ALIKED and LightGlue for the matches, DINOv2 to choose the pictures to try and
PoseLib for the camera; their licences are BSD, Apache and MIT). Street View panoramas count, each cut into eight views.

- Outdoors, a matched point is where the known picture's line of sight meets the campus model. Indoors the model has no rooms on the
  upper floors, so a point is where the lines of two or more known pictures meet.
- The campus has twin fronts. A photo can fit the wrong twin with hundreds of matches, 150 m away and facing the other way. What
  catches it: the points must be **in sight** from the camera, not behind a wall, the eye must be at a person's height over the ground, and no
  other place may fit nearly as well. Where a phone or a walk gives more, it is asked too: within 45 m of the phone's place, and no further from
  the photo a second earlier than a person walks.
- Tried on photos whose place is known, using only other days' pictures: outdoors 24 of 131 were accepted, 23 of them within 7.5 m. The
  other was 101 m out and rested on one picture, so a photo without a phone's location now needs two. Indoors 11 of 71, all within 0.3 m.
  Most photos are refused, not placed wrongly.
- Every accepted one was looked at beside the model. A few in a hundred were wrong and were left out. Look before you add.
- Match again with the newly accepted photos as references: on old photos the second round found about a third as many again.
- A photo of a distant building fixes the camera's direction and distance well and its height badly: some came out 6 to 13 m up when they were taken from a
  car. Hold the eye at a person's height and fit again. If the fit is hardly worse, the height was noise.
- A sign that stands in several places is a twin too. The campus map board says "you are here", which tells which board it is.

**A walk with gaps.** Most photos of a walk that match nothing were still taken between two that do. They were rebuilt in short pieces
(COLMAP), and each piece was laid between the placed photos on either side, along the phone's own track. A piece counts only where it agrees with the plain
guess between neighbours to 2.5 m and 18 degrees; otherwise the guess stands, and the photo says `Set between the photos taken just before and after it`.
Its height is a standing person's, so the height colours show it as not measured.

- Tried by hiding placed photos: one hidden came back within 0.1 m; forty in a row within 1.1 m for half of them, 2.1 m for 80% and 4.7 m for 95%.
  The phone alone gives 2.7, 5 and 8 m.
- At the end of a walk nothing holds the far side. Points matched by eye between photo and model moved photos there by 2.5 to 4.5 m.

**Only the area.** Where a photo shows a known place but no camera fits, it has a `spot` and no camera: the garden's bridge, the entrance sign, a hall. A
photo that shows no known place stays without one.

SPVLoc, InLoc and Semantic Rays were considered and not used: they place photos indoors, while nearly all that were left are outdoors, and
SPVLoc's licence is for research only.

Looked at again in December 2026, with the projects like them. What each does, what is worth building and what to measure first is in
[What the photo-to-model projects can teach PGMaps](research/photo-to-model-projects-2026-12-30.md). SPVLoc stays out for its licence. BIM-Tracker and PinSolver are GPL: only a
reviewer who writes no code here opened theirs, and the fit to the lines is our own from the published idea (chamfer distance by direction). MeshLoc and CADLoc (BSD) match a photo to pictures drawn from a
model, which is how our matching on the server works already, with 6,829 pictures outdoors and 12,250 indoors.

A quick search for the likeliest places by one look at the whole photo (DINOv2 small, Apache-2.0, 24.5 MB) was tried against those pictures. Outdoors
the right place was among the first five for 59% of the photos, and for 75% when the area was known to 60 m. Indoors it was barely better than guessing: the
model has no furniture, posters or colours, and its halls look alike. It is not built in.

### How the information is stored

The photos stay ordinary files in their owner's own folder, a Google Drive folder for instance. Beside them goes **one small
file**, `campus-photos.json`, with a record for each photo. About 460 photos make 250 kB. It is plain text with a line a photo, so two
versions can be compared.

| In a record                                                     | What it is                                                                                                                                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `photo`, `hash`                                                 | the file's name, and the first half of the SHA-256 of its bytes                                                                                                                                               |
| `set`, `title`, `building`, `level`, `taken`, `credit`, `notes` | the collection, what it shows, the building, the floor (`outdoors`, or `indoors` when the floor is not known), when, whose it is                                                                              |
| `pose`                                                          | the camera: `lng`, `lat`, `alt` (metres above sea level), `bearing`, `pitch`, `roll` and `hfov`, all in degrees                                                                                               |
| `pose.shiftX`, `pose.shiftY`                                    | how far the lens looks right of and below the picture's middle, as shares of its width; only a photo that was cropped or straightened has them                                                                |
| `spot`                                                          | `lng` and `lat` only, where no more than the area is known                                                                                                                                                    |
| `cannotPlace`                                                   | `true` when somebody looked and it does not show where on campus it was taken. A place that it is given later counts                                                                                          |
| `check`, `how`                                                  | `checked`, `good` or `rough`, and how it was found; for one with `cannotPlace`, why it has no place                                                                                                           |
| `points`                                                        | what was paired with the model, so a match can be done again                                                                                                                                                  |
| `pano`                                                          | `true` for a photo of all round, 360 by 180 degrees. `bearing` is then the middle of the picture                                                                                                              |
| `time`                                                          | the exact time, with seconds and the zone the camera wrote: `2026-12-26T17:22:00.432-07:00`                                                                                                                   |
| `phone`                                                         | what the phone itself recorded, which stays when the place is corrected: `lng`, `lat`, `error` (metres), `height`, `bearing`, `pitch`, `roll`, `hfov`, `g`, and `compass` where its north is not the true one |
| `copy`                                                          | the hash of a smaller copy, where one is kept in the photo's place                                                                                                                                            |
| `fix`                                                           | what a person says is wrong with the match, and what was done about it: see **Corrections** below                                                                                                             |
| `id`, `changed`                                                 | which record it is, and when it last changed                                                                                                                                                                  |

A photo whose uprights were straightened, or that was cropped on one side, does not look at its own middle. No tilt makes up for it: with
a plain camera the floor fits and the roof does not. `shiftX` and `shiftY` say where it does look (`LensShift`, `lensCentre` in
`src/lib/photoMatching/photoPose.ts`), and everything that draws or measures with a camera goes by them. `hfov` stays that of a picture of
this width with its lens in the middle. In 29 photos from all over the campus, taken at 26 to 92 degrees across, one needed it; a tilt and a
shift look much alike, so do not let a solver have one that the points do not ask for.

`roll` is positive with the camera's right side raised. A photo starts level, and the phone's roll is only on record: a walking
phone feels its own steps too. Beside upright lines in 50 photos of one walk that roll was out by 3.9 degrees on average, and a level
camera by 3.2. `phone.g` is the pull it felt, 1 at rest. **The phone's height is not the true one**: on one walk it read 3 to 8 m high. It never sets
`alt`. It only suggests a floor, beside photos of the same quarter of an hour whose floor is known.

A file may also have `things`, next to `photos`: see **Things seen in photos** below. Older files have none and open as before.

Why not something else:

- In the photo itself (EXIF): most of the photos have lost theirs, a phone's compass is often wrong by tens of degrees, and
  writing to someone's originals is not ours to do.
- In a database online: the photos are private and other people's, and it would need accounts.
- In the browser only: it can be cleared. The browser holds a working copy (IndexedDB `pgmaps-campus-photo-library-v1`).

A photo finds its record by its contents, so it can be renamed or moved. A resized copy finds it by its name, if only one
record has that name. When two versions of the library meet, the later record of a photo wins and the earlier fills its gaps.
A place that a person has checked is not replaced by one that nobody has.

### Add photos

**Add photos**, or drop them on the page: pictures (JPEG, PNG, WebP, HEIC), a ZIP of them, the library file, cameras saved by
the matching page, or a table (CSV). All can come at once and in any order. A photo with GPS starts at its own place, marked
**Phone’s own place**: metres out, and often facing another way. A table needs one column, **File**. The others are found by their headings: Collection, Shows, Building,
Floor, Taken, Credit, Notes, Match, Longitude, Latitude, Metres above sea level, Faces, Tilt, Roll, Lens, Shift right, Shift down. The table that
**Save** writes has them all.

**A whole walk at once.** A thousand photos can be chosen together, as files or as the ZIPs that Google Drive makes.
Each photo is kept as soon as it is read. **Stop** ends the reading, and what was read stays. Add the same files
again to go on: the ones already here are skipped, also after the tab was closed. Past 300 photos, or when they would take more than
60% of the room the browser has left, a smaller copy is kept in place of each photo (a JPEG 1800 pixels long), and the page
says so. The record keeps the original's hash and size, so the original still finds it. ZIPs past 4 GB must be unpacked first.

**They are placed as they come.** The page looks up each new photo among the photos that have a place, in the browser. One
that can be solved gets a _rough_ camera. Both kinds go to **Corrections** (`photos/arrivals.ts`): as **Changed, please look**
where a camera was found, and as **Needs correction** where none was. None is called right until a person has seen it. **Stop** ends
the search, and what was found stays.

A photo with no GPS would have to be compared with every other photo. So they are put in order first, by which colours are where in the
picture (`photos/glance.ts`), and only the 60 likeliest are compared point by point. Of 485 matched photos with a neighbour that looks the
same way, 96% had one among those 60, and 93% of 123 whose neighbour is from another day. Two photos tried with their cameras
held back came within 0.03 and 0.16 m, in about 19 seconds each.

A library made before `time` and `phone` were kept gets them when its photos are added again.

### Walks

Photos of one collection make a walk while they follow each other within 15 minutes and at a walking pace (`photos/walks.ts`). A
thin line joins them in the order they were taken, and **Walk** shows one alone when there are several. The list is in the
order of time. An open photo has buttons for the photo before and after it, and so have the left and right arrow keys. The
map follows.

### Things seen in photos

An open photo has **Something is missing here**: choose what it is, say it in a few words, then click the map or drag the
pin. It starts 6 m in front of the camera. Paths, stairs, ramps, railings, walls, fronts and canopies can be drawn as a line. A thing
already on the list that the photo may show too is offered under it, so one thing has all its photos.

**To do** lists them by kind and state, and opens each with its photos. The pins on the map have the colour of the state,
and **To-do pins on the map** hides them. The library file holds them. **Save** also writes them as a table and as GeoJSON for
whoever edits the map. Nothing here changes the campus data.

A script can make the list. Add its file like any other: `{"things": […]}`, a bare list, or a library file.

```json
{
  "things": [
    {
      "id": "north-steps",
      "kind": "stairs",
      "state": "to add",
      "title": "Steps from the bus loop to the court",
      "at": [-122.8138, 53.8925],
      "level": "outdoors",
      "facts": { "steps": 12, "width_m": 2.4, "railing": "both sides" },
      "notes": "Snow on the lowest steps.",
      "photos": ["IMG_0123.HEIC", "0124"],
      "changed": "2026-12-27T18:00:00.000Z"
    }
  ]
}
```

| In a thing     | What it is                                                                                                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`         | needed: `path`, `stairs`, `ramp`, `curb ramp`, `door`, `railing`, `wall`, `lamp`, `bench`, `bin`, `bike rack`, `sign`, `planter`, `building front`, `canopy`, `surface`, `room` or `other`. Another word becomes `other`, and the word a fact |
| `state`        | `to add`, `to fix`, `not sure` or `on the map`. `missing`, `wrong`, `extra` and `right` are read as these. Without one, `not sure`                                                                                                            |
| `at` or `line` | a point `[lng, lat]`, or a list of two or more. A place that is not on campus is left out                                                                                                                                                     |
| `level`        | as for a photo                                                                                                                                                                                                                                |
| `facts`        | names with a text, a number or yes/no. Any other field of the thing goes here too                                                                                                                                                             |
| `photos`       | ids, file names, or the number at the end of a name. One that is not here yet is found once its photo is added                                                                                                                                |
| `id`           | use the same one again to bring a thing up to date. Without one it is added anew each time                                                                                                                                                    |
| `changed`      | the later of two versions wins. A file without it does not undo what a person changed on the page                                                                                                                                             |

### Corrections

A photo whose match is not right can say so: under **Comments** on an open photo, or with **Comment** in **Beside the model**, which has the
pen in hand at once. What is off (the photo's point of view, the model of the campus, or not sure) and the state are set below the comments.

**Commenting moves nothing.** While the comment bar is open neither picture turns, the map takes no place, and the pictures stay where they
were: the bar lies over the buttons it replaces. **Done** closes it.

**One conversation** (`photos/FixForm.tsx`). The marks on the picture and the comments stand in one list in the order they were made, with
one box to write in under them. Each mark has its number, its words and the answers to it.

**The talk** (`photos/FixTalk.tsx`). Anybody can add a comment to the ones that are there, and an AI agent answers in the same place. A
note on the picture has a talk of its own, under its words on the picture and in the list. People can change or remove what people said.
A name is optional, is kept in the browser, and is seen by everyone who uses the library. Ctrl or ⌘ and Enter sends. What was written and
not sent stays with its photo until the page is closed.

**Several at once.** An open page asks the server each minute, and when it is looked at again, what others changed (`photoServer.ts`,
`news`; `records?after=<revision>` answers in a word when nothing did). The server keeps the later of two records of a photo, and joins the
comments of both (`withTalk` in `server.mjs`), so an answer is not lost to a page that had not seen it. A comment that was taken away keeps
its place with `gone`, or the other device would bring it back.

**Notes on the picture.** The bar over the picture is the road designer's: **Pen**, **Pin**, **Line** (with or without an arrow) and
**Area**, colours, words, Undo and Remove (`src/components/notes/`). A click with the pen, without a stroke, sets a pin. A new note asks for its
own words only; it can be answered once it is opened again. Deleting a note with words asks first, as the server cannot bring them back. A note is on the photo and on the model at the same place, as both have
the same frame. A note on a panorama turns with it. While a tool is chosen a drag draws, and does not turn the camera. Escape puts the
tool down first.

**The list.** **Corrections** beside **To do** lists them by state. **Changed, please look** comes first, then those that wait longest.
**Answered, waits for you** comes next: an agent had the last word and changed nothing, so it asked something.
A comment or a note on one that was done opens it again. **It is right now** closes one, and where the camera was in question it also
says that a person checked the place.

| In `fix`         | What it is                                                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `state`          | `open` (needs correction), `look` (changed, a person should look) or `done`                                                                                                                                                          |
| `about`          | `camera`, `model` or `unsure`                                                                                                                                                                                                        |
| `comments`       | the talk: up to 400, each with an `id`, `by` (`person`, `agent` or `page`), `text`, `at`, and where there is one a `name`, `edited`, the `note` it is about, the camera that was `moved` with it, and `gone` where it was taken away |
| `text`, `answer` | what was asked and what was done in records from before there were comments. `talkOf` (`photos/fixes.ts`) reads them as the first two comments; nothing writes them                                                                  |
| `asked`          | when it was asked for                                                                                                                                                                                                                |
| `notes`          | up to 60. Each has a `kind` (`sketch`, `pin`, `line` or `area`), `points` as shares of the picture from its left and top, `text`, `color`, and `on`: which of the two pictures it was drawn on                                       |
| `notes[].spots`  | where each point is on the model: longitude, latitude and metres above the sea, or `null` in the sky. They were found with `notes[].camera`, so they are out if that camera was                                                      |

**What an agent did** (`photos/agentWork.ts`). **What the agent did** under **Show** (`?view=photos&list=agent`), and in the photo
workplace, has the photos that an AI agent or a search changed or wrote about, with its last words. What waits for a person comes first.
What was done before there were comments is not on it.

**Before** and **Now** over the picture show the model from the one camera and from the other, with what changed in words, and a ring on the
map where it stood. Any part of the camera counts: place, height, direction, tilt, roll, lens and shift. **Put it back so** gives a photo its
camera from before, and says so in the talk. That camera is kept with the agent's comment (`comments[].moved`, `from` and `to`). An agent
that changes the model of the campus only says so in a comment: there is no picture of the model as it was.

**For an AI agent.** `npm run photo-corrections -- list` shows what waits. `get <folder>` writes a folder for each: `correction.json`, the
photo, the photos around it, and `marked.png`, the photo beside the model with the notes numbered on both. `answer <id> --text "…"`
says what was done in the photo's talk, as **Changed, please look**; `--note 2` says it under that note, and `--state open` asks
something back. `list` tells what waits for a person. It can carry a new camera, but not for a place that a person checked, and it cannot
close a correction: only a person does that. `move <cameras.json>` puts many photos nobody asked about where an agent found them, each with how it stood before. For a photo with no place it also takes an area (`spot`), or
`cannotPlace` with why in `text`. The steps are in the skill `.agents/skills/pgmaps-campus-photo-corrections/SKILL.md`.

### On the map

Blue photos were taken outdoors and orange ones indoors; grey ones have neither recorded. **Colours show** changes to how well
each is placed, or to how high it was taken (`photos/colourings.ts`): over the sea in bands of 4 m, or, outdoors, over the ground under the
camera. The second says **Not measured** where the height was only taken to be a standing person's, from the phone's place or by hand.
Indoors the height over the sea is that of the floor drawings, which stand 3 m apart, so on the upper floors it is up to 3 m low. An
open photo has its height too.

It can also show how the camera was held and what it made: the direction it faces, its tilt up or down, its roll to either side, how wide
the lens is, how far the lens is shifted, and the resolution. Each photo in the list then has the number beside it. A crooked or tilted
match stands out this way among its neighbours, and so do pictures too small to match well. A panorama looks all round, so it has a
colour of its own in all of these but the resolution.

A click on a row of the legend hides those photos on the map and in the list, and another shows them again. **Indoors** and **Outdoors** stay
hidden when the colours change; anything else is hidden only while its legend is there. **Show all** brings everything back.
**All, Outdoors, Indoors** filters the map and the list together, and so do the search, the floor, the
place and the collection.

### Find a photo's place

- **By hand:** **Place by hand**, then its name or a click on the map ([below](#place-photos-by-hand)). Once it has a camera, drag the red dot to
  move it and the white one to turn it, or press **Move** and click.
- **From photos alike:** **Compare with … placed photos** looks for the same things in the photos that have a place
  (`photos/alike.ts`, with the XFeat matcher in a worker). It only suggests. **Use its place** works out the camera, or else
  stands it beside the other photo, and calls it _rough_.
  - _Which are compared:_ the 40 likeliest within 60 m, by how near they are, whether they are of the same floor, whether a camera can be worked out from
    them, and how alike they look at a glance. The 40 nearest left out the right ones in 30% of photos when the phone was 10 m off.
    A noted floor counts for as much as 10 m, and no more: slots kept for it made things worse where it was wrong.
  - _The camera:_ from the points shared with photos of one floor at a time. The floor that the most points agree on is the photo's, and its note says
    so where another was noted. Many of the points are wrong, so `photos/cameraAmid.ts` finds the camera that most of them agree with and
    judges that by the ones that do. A fit that had to suit nine in ten of them refused nearly every photo.
- **Many at once:** **Not matched yet** on the list counts the photos that have no more than the phone's own place.
  **Compare with matched photos** goes through all that the filters show, in the browser, and gives each one it can a _rough_
  camera. The others stay as they were. **Match the next 12 to the model** opens those taken outdoors on the matching page.
- **On the model:** **Match to the model** opens the photo in the matching page above. **Save to photo map** brings
  the camera back, as _checked_ once you have ticked **I checked the alignment**. The page compares with the walk's realistic
  model (`walk/ModelPicture.tsx`, which **Beside the model** uses too), with the rooms of the floor the photo was taken on. The list
  beside **Realistic** and **Plain** changes the floor. **Plain** is the closed buildings that the outline search, the
  edges, the plan and the paired points are measured on. It also shows until the realistic one is built.
- **Beside the model** shows the photo and the model of the walk from the same camera, side by side, swiped or blended
  (`photos/BesideModel.tsx`). The map stays under it: drag either picture to turn the camera, or the red dot to move it. The next photo,
  and **Something is missing here**, are there too. One renderer stays open for all the photos.
- **Full screen** opens the same view in a large window. The arrow keys go to the next photo there as well, and Escape goes back.
- **Stand here** opens the walk at the photo's place and direction, for a look at the model from there.

- **Photos around it.** A strip under the pictures, in **Beside the model** and on the matching page, has the photos taken near this one,
  the nearest that look the same way first (`photos/around.ts`). The dot says how well each is placed, and a press on one opens it.
  The cross-hair under a placed one gives this photo its point of view, to go on from, and **Undo** takes it back. On the matching page a photo of
  the strip can be opened beside the ones that are there.
- **Model view** (`walk/ModelViewOptions.tsx`) says how the model is lit and what draws it. The light is an even
  daylight, the light at the time the photo was taken, or one chosen here: time, date, cloud and snow. An even light is best to compare
  edges in. The more realistic renderer is the walk's, takes longer to start, and has no rooms, so it is for outdoor photos. The browser keeps the
  choice, and it changes nothing in the library.

Only a person marks a place as checked.

**On a phone.** A tap on a dot brings the sheet up with the photo, or with the list where a dot has several, and the map moves so
that the dot stays in view above it. **Move** puts the sheet down again to leave the map free. **Beside the model** and the matching
page have a **Turn** button on the picture: until it is pressed a finger does not turn the camera, because every turn is kept, on a
server for everyone (`askOnTouch` in `photoScene.ts`). Two fingers zoom, and the zoom buttons show once there is something to fit
again. The matching page shows the photo or the campus from above, one at a time.

### Place photos by hand

Some photos show too little for the matcher: a plain corridor, trees, the night sky, people. Someone who knows the campus can still say
where they were taken. The tab **No place** lists them with their pictures (`photos/UnplacedList.tsx`, `list=unplaced` in the address). **Show → Cannot be placed** there (`list=cannot`), and the list
of that name in the workplace (`desk=cannot`), have the photos that were said to show nothing to place them by, each with why (`how`), for somebody who knows one after all.
Choose one, or **Go through them all**, and the page asks about them one after another: from 768 px in the
[photo workplace](#the-photo-workplace), and on a phone in the sheet over the map (`photos/PlaceByHand.tsx`). Both have one form
(`photos/PlaceForm.tsx`) and one set of answers (`photos/usePlacing.ts`, with what is decided in `photos/handPlacing.ts`). Meanwhile the other photos, the walks and the to-do pins are off the map, because their dots cover the ground
that is to be clicked and show a card as the pointer passes. **Other photos on the map** brings them back, to compare with one nearby.

1. **Where was it taken?** Type a room, a building or something on the campus map, or click the map. The floor follows: that of the room,
   outdoors beside a building, and _indoors, floor not known_ inside one. A floor picked from the list stays as it was picked.
2. **Looks**, if that is known: one of eight directions, then the white dot for the exact one. Left at _not known_, the photo keeps a `spot`
   and no camera, so nothing is made up. With a direction it gets a _rough_ camera at a standing person's height.
3. **Save and next**, or Enter in the empty search box. **Skip** (**Next** in the workplace) leaves it for another time. **Cannot be placed** takes it off the list (`cannotPlace`). Such a photo is under
   _Cannot be placed_, in the list and in the filters. **It can be placed** there puts it back, and giving it a place does so too.
4. **Compare with photos nearby**, if wanted, once some are placed. The matcher then looks only among the matched photos within 60 m of what
   the person said and on the same side of the walls, so places that look alike elsewhere do not mislead it. A match gives a _rough_
   camera; the others stay where the person put them.

A switch, here and on the tab, adds the photos with only an area. On a server, **Copy link for someone who may know them** opens the questions for
somebody else on its network, once they have joined. Saving a place, or saying that there is none, also closes a
correction that asked for the photo's place. The address is `?view=photos&hand=1`; `hand=photo` asks about the open photo alone.

### The photo workplace

**Workplace**, beside **Add photos** and on each photo, opens `?view=photos&desk=<list>&photo=<id>` (`photos/desk/`): the photo as large as there is room
for, the map, a table of the photos and the form, as panels under a ribbon. The sidebar's picture was too small to tell one corridor
from another. The panels can be resized, hidden or made full screen, and **View** has arrangements to choose from. It is a step tool on the
[shared interfaces](workspace-interfaces.md), arranged by `public/photo-desk-layouts.json`.

- **Lists:** no place yet, only an area known, cannot be placed (with why), changed (please look), needs correction, with a place, placed now, and all photos
  (`desk/deskList.ts`). A photo opens on the list that has it.
- **Beside the model** (`&beside=pane`) puts the 3D model in the photo's panel (`desk/BesidePane.tsx`, with `BesideModel.tsx` as on the
  photo map), and stays on from photo to photo. The model stands where the answer has the photo, before that is saved: press **Edit place**, then drag the dot,
  choose a floor, turn either picture or take the place of a photo around it, and see at once whether they agree. **Undo** goes back to
  what is saved. **Save and next** keeps it. A camera that a match found keeps its lens, its crop and its height over the ground.
  It opens for every photo. One of which only the area is known has the model look north from there (`lookingNorth` in
  `handPlacing.ts`), and says so; nothing of that is kept until someone turns it. One with no place asks for that first.
- **Find its place** compares the open photo with those that have a place, in this browser (`alike.ts`; nothing goes to a server). What it
  works out shows on the map and beside the model, and is kept only by **Save**: with the lens and height that were found, unless it is moved
  (`found` in `handPlacing.ts`). **Find all on the list** does the same for each photo of the table without a match, some 7 to 40
  seconds each. Those it can place are saved as _rough_ and go to **Changed, please look**; the others stay as they were, and so does one that
  someone placed in the meantime. The form stays free while a list is gone through.
- **While its place is looked for**, a cover lies over the photo with how far it is, the photo it is at and **Stop** (`Working.tsx`). Nothing in that
  panel moves until then.
- **Adding photos:** drop photos, folders, archives or a library file anywhere on the workplace or the photo map (`PhotoPages.tsx`), or use **Add
  photos** and **Add a folder**. New ones are looked up right after (`useAdding.ts`).
- **A photo that is here already** is not added again, by the file's contents. A window tells which after the files are read
  (`SamePhotos.tsx`). The same picture in another size or format is found too (`samePicture.ts`), and there one says which file stays: the
  one here, the new one, the larger one or both, for all of them at once or pair by pair. One photo is left with the place, words and notes
  that were here, and with what only the new file knew, such as its time. Closing the window keeps all. The check knows 95% of badly saved
  copies, and took none of the 2,840 photos of the library for another.
- **Compare** has the ways to look at a photo with others, and its form ranks the photos most like the open one: a picture of each with its
  strength, **See points** and **Use its place** (`photos/closer/`).
  - **Matching points** puts another photo, or the 3D model, beside the open one, with a line between each thing that is in both
    (`PointsPane.tsx`, `PairView.tsx`). It compares the photo with the five likeliest by itself and shows the one that shares the most; the
    strip below has the others with their numbers. It stays on from photo to photo. One with no place is looked for first.
    - **Changing them:** draw a loop round points to choose them (Shift adds more), then **Remove** or **Keep only**, or the Delete key.
      **Remove off** takes away all that disagree. Drag a point to move it. **Add** takes a click in each picture. Ctrl+Z goes back, and the
      round arrow brings the automatic points again. Changes are kept per pair while the page is open (`usePointEdits.ts`).
    - **The camera** is worked out from the points after each change (`cameraOn` in `points.ts`), and the photo is put there by **Place it from
      these**, until it is saved or undone. Each thing gets its place on the campus from the model, as the other photo's camera sees it, so
      the other photo must have a place. Wrong points count alike however far off they are. Two points only turn the camera, three or more move
      it too, by some 5 m at most, and from six on the lens may change by a few degrees.
    - **With the 3D model** the automatic points come by way of the photos near it: a matcher finds little to hold on to in the model itself.
    - Blue lines are those that one camera agrees with; orange and dashed ones are more than 1° off. While the points tell no camera, the two
      cameras are held against each other instead (`pointsOff` in `pairs.ts`), and two photos from one spot by direction alone.
  - **Compass of a spot:** click a thing in the photo or the model, and the photos that show it stand round it by the side they were taken
    from. An empty frame is a side without one. Whether a wall is between is asked of the model, not of the photo.
  - **Photos in 3D** hangs the photos around the open one in the model, each before its camera as large as it saw. One goes round the open
    photo and clicks on to the next. A photo right before the eye is left out.
  - **Go along the walk** plays the photos of the open one's walk (`closer/walkPath.ts`, `usePlayWalk.ts`, `WalkPane.tsx`), with the walk on the map and,
    under the photo, from the side by time and height. A line is whole between sure places and dashed to one known only from the phone or by its area.
    Orange marks are photos that nobody could have walked to in the time: more than 2.2 m a second and 5 m, or 1 m a second and 2.5 m up or down, from
    the best-known others. **Set it between the others** puts such a photo between the sure ones on either side, by the time; it is not saved until
    somebody saves it. Of 1,702 photos in walks 21 do not fit (30 December 2026): in the walk of 965, 12, up to 35 m out within a second. A phone's clock and
    one walker are assumed, so the UNBC panoramas say little. Above 2x it passes photos over: Safari refuses a page that changes its address too often.
  - **Walk matrix:** up to 40 photos of the walk against each other, by the points they share, and where two in a row share nothing. It
    compares those next to each other first, in this browser, and may take some minutes. A click on a square opens the pair.
  - **After a search**, beside the model: **Play the move** goes from the camera it had to the one found, and **Off by** draws a line from
    each matched thing to where the camera now puts it. Turn the photo and the lines follow. That number compares the photo with the ones
    it was found by, not with the model: a mistake that they share does not show.
- **I checked this place** is on _Place_ too. A checked photo does not move until the tick is taken back.
- **The table decides what comes next.** Search or sort it, and **Previous**, **Next** and **Save and next** follow what it shows. With the
  table hidden they follow the list.
- **A photo that was answered stays in the table**, ticked and at its place, until another list is opened or the workplace is left. It
  can be opened again to put right, and **Save and next** passes over it. The number beside the list's name counts those that still wait.
- **Hotkeys:** A saves and goes to the next, S skips, E turns _Edit place_ on and off, and the left and right arrows go through the photos. **Hotkeys** on the View tab sets
  a letter, digit or sign for each command (`desk/deskKeys.ts`), kept in the browser. Keys that the map uses (N, U, R, ?) are refused. They
  do nothing while something is typed. After a floor or direction is chosen they work at once.
- **Nothing moves a photo until _Edit place_ is on**, which is on the ribbon (E), over the pictures and on the map, and is one switch for all of
  them. Without it a drag on a picture does nothing and a click on the map opens photos. Lists of photos without a place start with it on.
  Commenting turns it off. On the photo map it holds for the open photo only, as moves are saved for everyone at once there.
- **The map has two uses:** _View photos_ shows all photos, and a click on a dot opens that photo (again, the next one at the same place).
  _Edit place_ takes a click as the place of the open photo. A list of photos without a place starts on the second, the others on the
  first. **Other photos** then brings the rest back to compare with.
- **Outdoors or a floor.** The map draws the rooms, halls, walls and doors of the open photo's floor, and shows the photos of that floor only.
  The list in the map's corner changes to another floor or to _Outdoors_, until the next photo. While a photo is being placed, it sets the
  photo's floor. The photo map draws the floor of the open photo too. **Rooms of the floor**, behind the layers button, turns it off.
- **One floor drawing for every page.** `state/storeyPlan.ts` reads a floor once, for the printed plans and for the maps from above;
  `floorOnMap.ts` turns it into areas and `FloorRooms.tsx` draws them on any campus map. Draw a floor on another page with
  `<FloorRooms storey dark />`, not with new shapes. `floorShapes.ts` is something else: the lines and corners an editor snaps to.
- **Building numbers** are on the map (`BuildingNumbers.tsx`, the same as the campus map's, and one switch for both), with each name as the
  pointer is on its number. They are signs only: a click on one places the photo there. The ribbon and the map's layers button turn them off,
  and the layers button can keep every name on (**Building names**) and bring in the other photos.
- **Tabs:** _Place_ asks where it was taken, _Compare_ has the photos like it, _About it_ has its words and floor, _Comments_ has what is off. The map takes a click only on _Place_, with _Edit place_ on.
- **An answer that is not saved is kept** while the page is open, also when another photo is opened or the workplace is left.
- Each panel has one line at its top. The photo's has its name, with **Open in a new tab** behind the three dots when it is narrow, and the
  zoom is in the picture's corner. The table's has its search, its options and full screen.
- The small picture shows at once, and the photo's own file takes its place when it is there. The zoom stays.
- Left and right arrows go through the photos, except where they already do something: in a field, the map, the table or a tab.
- `photos/PhotoPages.tsx` holds the library, the answers and the matcher over both pages, so going between them reads nothing again.
  Below 768 px it shows the photo map instead.

### Placing a whole indoor walk

Photos taken one after another along a corridor were placed together, outside the app, and sent to the server as records.
What made it work, for the next walk:

- **Size comes from the floor.** Photos alone give a shape without a size, and a fit that may choose its size shrinks into a wall.
  The eye is about 1.58 m over the floor it can see. Check it again after every adjustment: once it had quietly gone to 1.0 m.
- **Direction and level come from the phone, its place does not.** Indoors a phone's own position was 5 to 20 m out.
- **Same ceilings look the same.** Pairs of photos whose turn is not the one the phones felt are left out first.
- **Each floor of the realistic model has its own heights**, so a camera's height is in the scene of the floor in its `level`.
- _Good_ is only for a camera solved with many others, that also passes the rules for tilt, direction, eye height and
  shared marks. A photo that was only turned from the one beside it, or placed between two others, is _rough_.
- A model that blocks a view the photo has is a fault in the model. The sides that Floor 2's drawing gives its openings stood
  across the main hall that way (`WELL` in `walk/indoorFloor.ts`).

**Lines on the photo.** **Layers**, on the corner of the picture, lays the model's lines over the photo and over the model view:
roads and parking, curbs, paths, stairs, building corners and roofs, and indoors the walls and doorways. Crosswalks, windows
and doors, and railings are there too, off to start. Where a line and the photo part, either the camera or the model is
wrong there. If the lines are off everywhere, turn the camera. If one is off and the rest are on, the model needs that fixed.

- The lines are made from the same files as the walk, in a worker (`walk/lines.ts`), and only once a layer is on. A floor's
  own come with the floor. A road or a walk has a line where its kind of ground ends, not round each drawing it is made of.
- Indoors a line shorter than 0.9 m is left out as a detail. A curve, such as the rail before the first row of the Canfor
  Theatre, is drawn in shorter pieces, so its whole length counts (`longCreases` in `walk/creases.ts`).
- What the model hides is left out. The stage draws the distance that each pixel sees (`sight` in `walk/stage.ts`).
  **Lines behind things** shows the rest, dotted. Trees and glass hide nothing.
- Lines stop at a distance of their own (`reach`), past which they are clutter: 40 m for walls indoors, 600 m for rooflines.
- The browser keeps which layers are on.
- **Lines by fit** colours every line by how it lies on the photo: green and whole on an edge, amber and dashed a little beside one, red
  and dotted where the photo has none, with the share that is green on the button. Snow, trees and furniture hide edges too, so 40 to 70%
  is usual for a camera that is right. A red line among green ones is a thing to look at: the model may lack a change, or has one too many.
- **Snap to the lines** moves and turns the camera until the lines lie on the edges best (`src/lib/photoMatching/lineFit.ts`, `closer/lineLook.ts`).
  It is for a camera that is about right. It tries 8° to each side and 4° up and down, then lets the place, the roll and the lens give a
  little. Edges are kept apart by direction, and one in the middle of many, such as in brick or branches, counts for little. In the
  workplace it is kept by **Save**; on the photo map it is saved at once, and **Undo** takes it back.
  - Measured on 95 photos (28 outdoors, 67 indoors) from their own camera: the lines on an edge went from 37% to 49%, by a turn of 0.9° and a
    move of 0.3 m. From a camera some 2° and 0.5 m off it does worse: half of them end over 2° from where they were. It
    says when no other direction fits about as well, and then two starts ended 0.7° to 1° apart.

**Panoramas.** A panorama opens beside the model too. Drag to look around, and the model and the lines turn with it.
**Lens** is how wide the view is. Looking around changes nothing that is kept. To correct which way the panorama itself
faces, press **Line it up** and drag until the model is where the panorama has it.

**How a camera is worked out from photos alike.** What a photo shares with the others is put in place in one of two ways. Two
photos whose cameras are known, taken 0.3 to 10 m apart, show the same thing along two lines, and it is where they meet
(`photos/seenTwice.ts`). That needs no model, so it works indoors. Outdoors, the model gives the depth as well. Then the
camera is fitted to those points, and it is only used when the points left out of the fit land where they should too. Only a
_good_ or _checked_ camera is measured from: one worked out from others is not, or their errors would add up. So
check a few that came out well, and compare again to go further along a walk.

Tried on 30 of the 119 photos whose cameras were solved together, with their cameras taken away: 16 got one, 9 of 12
outdoors and 7 of 18 indoors. All 16 were within 0.9 m and 2 degrees (middle values: 0.2 m outdoors and 0.1 m indoors), where the phone
was 4 and 18 m out. It takes about 6 seconds a photo.

### Check many photos at once

```sh
npm run dev
npm run photo-corrections -- check <folder outside the repository> [id …] [--floor outdoors,1,2,3] [--nearby] [--pictures 40]
```

It holds the lines of the model against every placed photo that is not a panorama, or those that are named, and changes nothing on the
server. The model is the one of this checkout, from the dev server (`--page` where that is not on port 5173), so a change can be measured
before it is live: run it before and after, on the same photos.

- `views.json` has, for each photo, the share of the lines that lies on an edge of it, in all and by layer. With `--nearby` it also has
  the camera close by that fits better, as **Snap to the lines** finds it. A photo that is off everywhere has a wrong camera.
- `--cameras <cameras.json>` holds photos as they would stand with other cameras, for a file that `move` takes, before anything is moved.
- `places.json` has the places where at least four in five photos have nothing for a line of the model, the largest first, with their place on
  the map and the photos. Only photos that fit elsewhere have a say, at least four of them, and none whose camera was guessed. Such a place is
  wrong in the model: something is missing, too much, or somewhere else.
- `place-….jpg` rings each of the first of these places in three photos; `view-….jpg` are the photos that fit worst. Each has the photo, the
  photo with the lines by fit, and the model.

Photos of November to March have no say on roads, paths, curbs and crosswalks, which may be under snow. It is a list of
where to look and not of faults. Glare, snow, shadow, people and furniture hide edges as well, and an edge between two
like colours is none in a photo. Look at the pictures before changing anything. All 2,200 photos take a few minutes, in four tabs at once, and about four times as long with `--nearby`. The arithmetic is in
`photos/closer/lineCheck.ts`, and what the page does for it in `photos/closer/checkViews.ts`.

### From photos to a better model

How the walk was compared with some 600 indoor photos in December 2026, and brought closer to the building. For the next time:

1. **Place the photos.** One at a time on the page, or a whole walk
   [on the cluster](photo-library-server.md#matching-many-photos-at-once-on-the-cluster).
   A view from far off or from the air, which neither finds, goes through `scripts/photo-library-server/review/place.py`: points paired by hand give the place and the zoom
   together, and how sure the distance is ([the skill](../.agents/skills/pgmaps-campus-model-review/SKILL.md), section 5).
2. **Compare.** Let [the check](#check-many-photos-at-once) say where to look. Open a _good_ or _checked_ photo **Beside the model**, and note what differs. Look for the same thing in several photos: one
   photo that differs may have a wrong camera, and several that agree show a fault in the model.
3. **Put it on the to-do list**, one thing for each fault, with its photos and what was measured
   ([Things seen in photos](#things-seen-in-photos)). A script can send a file of them.
4. **Measure it.** Take places from the building plan and heights from the photos. Say in this document which figures are assumed.
5. **Change the data**, from the table below. Then look at it from the photo's own camera again.
6. **Release it.** `npm run check:merge`, `main`, and a look at the live page.
7. **Only then mark it _on the map_**, with a note of what was done and what is still not known. A thing that is half done stays _to fix_.

| What differs                                          | Where it is changed                                         |
| ----------------------------------------------------- | ----------------------------------------------------------- |
| Ceilings, fronts, columns, arches and doors of a hall | `indoor-halls.json`                                         |
| A window or an opening between rooms                  | `room-windows.json`, then `wall_posts.py`                   |
| A wall that is missing, extra or in the wrong place   | `scripts/indoor-maps/plan-fixes.json`, then `wall_posts.py` |
| A piece of the closed building that hangs in a room   | `clears` on the hall, in `indoor-halls.json`                |
| What a sign looks like, or its words                  | `?view=signs`, which writes `signs/sign-designs.json`       |

**Changing the list by script.** The photo library keeps only one earlier copy a day, so save its records first. Send only the things that
changed, each whole and with a new `changed`, as `{"things": […]}` to `/photo-library/<project>/records`. Then read them back, and
see that the other things and the photos are as they were. Never keep the server's address, or its records, in this repository.

### Keep it

**Save** has **Places, notes and to-do list** (the library file), **Everything, with the photos** (a ZIP that opens here again)
and **Table for a spreadsheet**, and the to-do list as a table or for a map editor. A ZIP holds the smaller copies where
those were kept. Put the file in the folder with the photos. To go on elsewhere, add the photos and the file.

Limits: photos alike need the same things in view from nearly the same side, and blank corridors look alike everywhere.
The floors are not drawn on this map. A browser that runs out of room goes over to smaller copies, then to small pictures only, and says so.
Keep a library with other people's photos private.

## Compare Floors 4 and 5 on campus

Choose **Developer → Show Floor 5** or open
`/dev/indoor-maps/?view=developer&floor=5&building=04`.
Use **Building 04**, **Building 08** or **Building 10** to move between
the three plans. Choose **4**, **Both** or **5** beside the map view
control to compare the landings at a fixed camera position. In **Both**,
Floor 4 keeps its usual colours. The floor menu's **Show Floor 4 below**
also switches the lower drawing and lift captions on or off. Turning
off **Show Floor 5** removes the comparison controls and returns a
current Floor 5 view to Floor 4.

The upper drawing is 3 m above Floor 4. The Building 10 wings have
separate registrations. The outer wall of 04-503 follows the DWG where
the model section omits it. The model contains rising flights to
04-S501, 08-S502 and 10-S502. The **Estimated** caption at 08-S501
and 10-S501 identifies flights reconstructed from DWG tread marks,
corresponding stairs below and registered slab edges. Each first riser
meets the Floor 4 walking surface across its full width. The upper
landing surrounds an opening for the return. The sides are enclosed
except at the lower approach. In **Both**, the complete flights replace
the partial Floor 4 ascents in those wells to avoid overlapping faces.
Lift labels mark Floor 4 positions. No lift stop is documented on
Floor 5. These drawings supply no route endpoints.

After regenerating the separate plans, run
`python3 scripts/indoor-maps/fifth_alignment.py` and
`python3 scripts/indoor-maps/fifth_stairs.py` in that order to rebuild
the placement table, stair surfaces and landing cutouts.

## Separate building plans

Choose **Developer → Floor 5 plans · 04, 08, 10** or open
`/dev/indoor-maps?view=buildings&floor=5`. The building selector switches
between the Research Laboratory, Teaching Laboratory and Teaching and
Learning Centre. The three simplified drawings retain eleven labels,
the door openings and the stairs. The separate stair in Building 08 and
the gap between the wings in Building 10 follow the drawings. The plans
use local coordinates. They do not establish access, lift service or a
route from Floor 4. To regenerate the display file from the reviewed
outlines, run `python3 scripts/indoor-maps/fifth_plans.py`.

Choose **Explore → 02, 12, 19 · Building plans** or open
`/dev/indoor-maps?view=buildings&building=12`. Each building has two
levels in plan and schematic 3D. Physical Plant uses levels 0 and 1.
Maintenance uses Main and Second. Bioenergy uses Lower and Upper. Its
upper sheet includes both 100 and 200 numbers and a separate drawing
of 19-110. Its orientation relative to Lower remains uncertain.
These drawings have local axes and no surveyed elevations, geographic
stops or directions. The 2.7 m walls and 2.1 m door panels are illustrative.

**Simplified** opens the derived display. The loopback development
server also offers **Detailed** with the full drawing strokes, original
label descriptions and unmodified anchors. The exact extraction and
interpretation stay in `../UNBC-private`. The development middleware
only serves its rendering packet to same-origin, loopback requests.

Run from PGMaps with Python, numpy and shapely 2.1 or later. Use the
two original drawings and their matching Reviter CAD analysis. The
first pass checks the drawing, intake and geometry hashes, then freezes
the complete geometry before producing the private and display copies.

```sh
python3 scripts/indoor-maps/building_plans.py --drawings "$DWG_FOLDER" --analysis "$CAD_ANALYSIS"
python3 scripts/indoor-maps/building_plans.py
```

The second command reads the saved geometry and `building-features.json`.
It can run without the DWGs or recognition software. After changing
recognition rules, use `--recognize` to refresh the interpretation.
A different previous interpretation is backed up by content hash.

The interpretation keeps the source handles of accepted swing arcs,
leaves, jambs, the opening they define and ambiguous symbols. The display
uses just the opening span and whether two labelled regions flank it.
It preserves jamb extensions when removing a swing. Ambiguous arcs and
symbols crossing continuous walls remain visible unless the original
opening is confirmed. The confirmed 12-102 door trims the two crossing
wall lines and the solid only between its jambs. The door toggle
changes marker visibility without reinterpreting the plan. A matching
run of stair lines takes precedence over wall pairs at one or two
tread spacings. Corner repairs need two wall ends and two drawn faces.
Only the display copy gets simplified wall outlines and centimetre
rounding. A shared region can have multiple labels. A point without a
defensible boundary remains selectable by number. The private ledger
records which door thresholds, stair outlines or other drawing features
separate the display fills. A seam between fills cannot create a wall.

### Coverage and review

Use a new private output directory for each run. The DWG comparison
uses LibreDWG's `dwgread` and the installed web dependencies.

```sh
REVIEW=$(mktemp -d)
python3 scripts/indoor-maps/audit_floors.py --drawings "$DWG_FOLDER" --plans \
  --master "$UNBC_MASTER_ZIP" \
  --output "$REVIEW/coverage.json" --decisions "$REVIEW/decisions.csv"
python3 -B -m unittest discover -s scripts/indoor-maps -p 'test_*.py'
```

Omit `--drawings` for the geometry scan alone. Omit `--plans` without
the private feature records. The audit deduplicates byte-identical
drawings, associates block attributes and counts distinct drawing IDs
against visitor labels, aliases and separate plans. An unmatched number
can indicate renumbering, a private room or a missing map feature.
Check the sheet, record a decision and add a tested rule or reviewed
exception. The CSV never changes wall locations or grants access.

### Local review map

Keep the full scan from before a change as `$PREVIOUS_COVERAGE`.
After rebuilding the display and repeating the scan, compare the two
reports against the same drawings, visitor release and registered model.

```sh
python3 scripts/indoor-maps/review_map.py --previous "$PREVIOUS_COVERAGE" \
  --report "$REVIEW/coverage.json" --analysis "$CAD_ANALYSIS" \
  --drawings "$DWG_FOLDER" --master "$UNBC_MASTER_ZIP"
```

This writes `../UNBC-private/floor-review.bin` for the loopback development
server. Open `/dev/indoor-maps?view=review` or choose **Review map decisions**.
Use **Needs input** for unresolved labels, shared spaces and uncertain
recesses. **Proposed** includes display-only separations and private
proposals for outlines or levels. **Fixed** shows verified display repairs.
**Matched** includes private links to existing rooms and stair footprints.
The mixed layouts use the drawing titles and connected linework to
distinguish the panels. Their local axes cannot supply geographic stops.

The ring marks the selected pin. Click a blue dot, jump by label or
step through the queue. Where there is a display version, switch between
it and the source at the same position. Choices and notes stay in the
browser for the exact review revision. Use **Export** before changing
server origin or regenerating the review. The exported JSON records the
pin, sheet, local coordinates and decision for a later checked correction.
It does not write to the original drawing or the routing graph.

To rebuild the separate vestibule review after preparing the floors, run
`python3 scripts/indoor-maps/vestibule_review.py --master "$UNBC_MASTER_ZIP"`.
This writes `../UNBC-private/vestibule-review.bin`. Choose **Review vestibules**
or open `/dev/indoor-maps/?view=review&queue=vestibules` locally. **Resolved**
shows the eight accepted decisions. Keep 09-281, 04-227, 06-207, 06-220
and 06-388 shared, leave the stair approaches 06-308 and 06-318 open,
and retain 10-1300 as an independent entrance. Each choice can be
revisited locally and exported. **All statuses** also includes four new
groupings and 17 shared or outdoor approaches. The earlier seven room
joins are outside this queue.

### Surface review

Run `python3 scripts/indoor-maps/surface_review.py --master "$UNBC_MASTER_ZIP"`
after rebuilding the display and the separate drawing plans. It compares the
pinned tiles to the actual displayed triangles at each elevation, including
split slabs. It also scans the facility cells and the six standalone plans.
The local server reads `../UNBC-private/surface-review.bin` only on loopback.
Choose **Review surfaces** or open `/dev/indoor-maps/?view=review&queue=surfaces`.

- **Needs input** shows compact gaps with supporting floor and no confirmed
  barrier. Choose **Simplify finish** for a local preview, **Keep detail** to
  retain the cutout, or **Check drawing** for a closer look at the source.
- **Resolved** keeps the original outlines and applied decisions for the
  400 mm column between 03-011 and 03-015 and the 750 mm cutout in
  10-B512. The office and meeting room retain the 140 mm divider. Their
  original faces and the lab hole remain in the source view.
- **Fixed** shows column marks or cutouts already covered by the display.
  **Restore detail** brings up the source for comparison.
- **Protected** covers interruptions at walls, stairs and openings, and gaps
  with no verified supporting slab. A reviewer can flag these for another
  drawing check. The preview cannot fill them.

Pins are located by level, height and millimetre coordinates. The nearest
room label is a landmark and does not establish ownership. The scanner
checks compact interior rings, round edge supports and square slab returns.
It cannot identify every unusual shape. Export before regenerating the scan.
Decisions are tied to the exact scan revision. The export is a review record
for a checked rebuild and has no effect on the source model or navigation.

### Sport Centre and Forestry Laboratory stairs

`facility_stairs.py` pairs each of the eight stair connections on the
registered facility drawings. The map cuts the upper slab around each
descent, shades the risers and closes exposed edges under the landings.
The two short runs to 14-290 and 14-292 end at platforms on Main.
Rebuild these details with `python3 scripts/indoor-maps/facility_rooms.py`.
The 4 m storeys of the Sport Centre, heights of intermediate landings, thicknesses
and continuation of runs across drawing breaks are schematic.
They convey no additional access or field verification.

The Northern Sport Centre uses the two lower court stair bays and the
return geometry from the upper plan. Their exits are separate from navigation.
These depictions do not establish an emergency route.

The diagonal break on the left flight means the stairs continue.
Both stair bays start on the right as drawn, even though the court
doors open from opposite sides.
The west stair connects 14-S103 to 14-S303 and the east connects
14-S104 to 14-S304. Each route turns around the divider at the far
landing on Lower and the near landing on Upper. The paths meet on
one tread visible in both plans. Its position is an estimated point
for switching drawings. Each stair still counts as one transfer with
no stop on Main. Stair-free trips continue to use the elevator.

In the walk every flight of both buildings can be climbed and gone down, the door on the gymnasium stair's landing
included. `walk/indoors.test.ts` walks all 20 both ways.

## Local Reviter interior review

Build the private drawing packet with Reviter's `cad:import`, `cad:analyze`,
`cad:paths` and `cad:preview` commands. Follow `docs/dwg-import.md` in Reviter.
Store the resulting `campus-interiors.json` in `../UNBC-private/` beside
PGMaps. The development server must listen on loopback. A direct request,
cross-site request or forwarded request cannot fetch this file. Keep the
analysis archive and original drawings outside the web root.

- Open `/dev/indoor-maps?view=nsc&review=1` for the private Building 14 review. Select Main to inspect
  the optional check-in sketch. Outdoor directions still stop at the
  proposed west door. The [facility policy](https://www.unbc.ca/northern-sport-centre/facility-access)
  requires front desk check-in. A fob controls access to some areas.
- Open `/dev/indoor-maps?view=efl&review=1` for the private Building 11 review. The assigned number
  follows the drawing and the campus parking map. The [lab homepage](https://www.unbc.ca/enhanced-forestry-lab)
  uses a conflicting number. The exterior uses City outline 187629.
  The review's exterior stop remains n0295 on L16.
- Switch between Plan and 3D, choose a floor and select a room. A label can
  refer to a shared area or a point with no recovered outline. These
  selections are private to the review and never become public room
  destinations. After walking directions, **Review destination interior**
  opens the drawing independently.

Reviter supplies the floor meshes and registration. GeoToolkit manages
projection, camera and gestures. PGMaps keeps the local file reader,
building choices, outdoor destinations and access notices. A new facility
needs an explicit campus stop and a review of its access policy.

### Inspect assumed connections

A local packet with Reviter drawing edits displays the inferred areas in
gold. Choose a label to read its assumption. Under **Stairs and elevators**,
select a pair of stops and choose **Go to**. The view focuses on the other
end in Plan or 3D. Switching floors directly clears that selection.
Connections must have a matching return record on the same building and
remain separate from walking links and the step-free profile. The map
also accepts earlier review packets without connections.
