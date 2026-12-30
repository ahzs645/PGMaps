# What the photo-to-model projects can teach PGMaps

Read on 30 December 2026 by a reviewer who opened the code; none of it was run. The people who write PGMaps should work from this page and the
papers it names, not from the projects.

How to tell where a statement comes from:

- **[paper]** read in the paper. **[code]** read in the code or its settings. **[mine]** worked out or guessed here, not tested.
- "Within 1 m" figures are the share of photos placed that near. All figures are the authors' own.

## The short answer

- **Nothing here solves indoors by itself.** The best published single-photo results are for furnished flats, from networks whose licence or
  training data shut us out. In real campus buildings the best training-free method placed 12% of single photos within 1 m, or 14% after windows and glass were masked by hand [paper, PALMS+].
- **Three things do carry over**, and need no training of our own: read the room signs; lay a whole walk onto the plan at once; and take the
  camera's direction from the vanishing points of the building's lines.
- **Plain-colour pictures of the model are the wrong thing to match photos to.** Two papers measure it (below). It agrees with what PGMaps found.
- MeshLoc and CADLoc have nothing left to bring over beyond one drawing style. BIM-Tracker and PinSolver have nothing we lack.

## 1. The projects

Licences are from each project's own LICENSE file at the commit shown, unless it says otherwise.

| Project                                                | Licence (commit)                                                                                                | What it does that we do not                                                                                                                                                         | Figures it reports, and on what                                                                                                                                                                                                                                | Helps                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **SPVLoc** (ECCV 2024)                                 | Fraunhofer academic licence 2.0: internal, non-commercial evaluation and research only, patents too (`7548611`) | Compares a photo with all-round pictures of the model coloured only by kind (wall, floor, ceiling, door, window), one every 1.2 m; then a network gives the offset from the nearest | Within 1 m, 90° view: 90.8% first answer, 96.4% in the best three (ZInD, empty homes); 92.1% / 97.4% (Structured3D, drawn furnished rooms). Warns itself about large spaces with repeating rooms                                                               | Indoors in principle; closed to us        |
| **BIM-Tracker** (2019)                                 | GPL-3.0 (`c26a426`)                                                                                             | Follows a video through a building model by its edges, with a motion filter                                                                                                         | "Better than 10 cm" on a drawn set and one phone recording [abstract only; the paper is closed]                                                                                                                                                                | Neither: it needs to know where it starts |
| **PinSolver**                                          | GPL-3.0 (`cb2dde4`)                                                                                             | A Blender tool: a person pins points, it solves the camera, lens and short moves                                                                                                    | None                                                                                                                                                                                                                                                           | Neither: we have this                     |
| **MeshLoc** (ECCV 2022)                                | BSD-3 (`c082d2c`)                                                                                               | Tries ways of shading a model with no colours; averages the camera's place afterwards                                                                                               | Aachen at night, share within 0.25 m / 0.5 m / 5 m. Real pictures 74/93/99; plain geometry with soft shadow 0.5/3/25; the same with three coloured lights 7/23/54 (compact mesh). Small rooms (12 Scenes) with three lights: 14% within 5 cm, 54% within 10 cm | A little, both                            |
| **CADLoc** (CVPR 2023)                                 | BSD-3 (`6de746b`)                                                                                               | A test set: how wrong may a model be?                                                                                                                                               | A simple textured city model: 71% within 5 m, 0.4% within 0.25 m. Matching fails before geometry does; good colours make up for poor shape                                                                                                                     | Neither (a warning)                       |
| **LoD-Loc** (NeurIPS 2024)                             | MIT (`3d95667`)                                                                                                 | Matches a drone photo to a block model by predicted building edges                                                                                                                  | See v2                                                                                                                                                                                                                                                         | Neither                                   |
| **LoD-Loc v2** (ICCV 2025)                             | **No licence file** (`abd7e18`): treat as closed                                                                | Compares the _outline region_ of buildings, not features                                                                                                                            | Block models, within 2 m / 3 m / 5 m: feature matching (five matchers) **0 / 0 / 0**; DINOv2 as a likeness 1 / 4 / 17; regions 94 / 98 / 99.5                                                                                                                  | A lesson for both                         |
| **LIMAP** (CVPR 2023)                                  | BSD-3 (`8033773`)                                                                                               | Builds 3D lines from many photos; solves a camera from points _and_ lines                                                                                                           | Stairs scene of 7Scenes, within 5 cm and 5°: points 46.8%, points and lines 71.1%                                                                                                                                                                              | Indoors, for walks                        |
| **Fully Geometric Panoramic Localization** (CVPR 2024) | Apache-2.0, but the repository holds only a page, no code (`337197c`)                                           | Finds the camera from lines alone: direction from vanishing points, place from where lines cross                                                                                    | Panoramas, 0.1 m and 5°: 0.61 to 0.76 among 7 to 60 real rooms; 0.95 on Structured3D, with lines drawn by hand                                                                                                                                                 | Indoors                                   |
| Its forerunner LDL (ICCV 2023)                         | GPL-3.0 as GitHub reports it; code not opened                                                                   | The same without crossings                                                                                                                                                          | 0.19 to 0.54 on the same test                                                                                                                                                                                                                                  | —                                         |
| **Z-FLoc** (June 2026)                                 | Paper only; code promised, none found                                                                           | Lays a rebuilt walk onto a floor plan by its walls and round pillars. No training                                                                                                   | Real university buildings (LaMAR), within 1 m. One building: 84% with 100 pictures, 45% with 20, 29% with 15. The other: 100% with 50 or more, 59% with 15                                                                                                     | **Indoors, walks**                        |
| **PALMS+** (Nov 2025)                                  | MIT (`baf5aa5`); code not opened                                                                                | Depth from photos, flattened, slid over the plan; punishes a plan wall standing in space seen to be empty                                                                           | Four real campus buildings, within 1 m: full turn 30%, one photo **12%** (38% and 14% with windows and glass masked by hand). With perfect measurements **88.7%**, against 11.2% for comparing distances ray by ray                                            | **Indoors**                               |
| **F3Loc / UnLoc** (2024 / 2026)                        | F3Loc: README says MIT, no licence file (`9e8027d`). UnLoc MIT (`3c7a301`)                                      | A network gives the wall distance in each picture column                                                                                                                            | F3Loc got 0% on PALMS+'s campus and on GALoc's own recordings, untrained there                                                                                                                                                                                 | Not without training on each place        |
| **SemRayLoc** (ICCV 2025)                              | **No licence** (`072b7a3`)                                                                                      | The same, with the kind of surface as well (wall, door, window)                                                                                                                     | Structured3D, 1 m and 30°: distance only 21%, with kinds 53%; with _perfect_ rays 95%. ZInD 29%, perfect rays 65%                                                                                                                                              | Indoors, as an idea                       |
| **GALoc** (Sept 2026)                                  | Paper only                                                                                                      | Room corners and gravity give the wall shape without depth                                                                                                                          | Five own recordings (an office and a corridor), within 1 m: 20% automatic, 80% with corners marked by hand                                                                                                                                                     | Not yet                                   |
| **DisCo-FLoc / SceneAligner** (2026)                   | MIT / MIT (`756ad96` / `65f91be`); weights are not free (section 3)                                             | Networks trained to compare photo and plan                                                                                                                                          | DisCo-FLoc: 74% within 1 m on Structured3D. SceneAligner: 74% within 30° and 20% of the plan's width, on landmarks                                                                                                                                             | Not for us as they are                    |
| **TextInPlace** (IROS 2025)                            | **No licence** (`11eee61`)                                                                                      | Re-orders look-alike pictures by the text in them                                                                                                                                   | Five floors of one teaching building, first answer right: best on looks 67.5%, with text **85.4%**; in the first five 84.1% and 93.9%                                                                                                                          | **Indoors**                               |
| ACE, GLACE                                             | Non-commercial (Niantic)                                                                                        | A network that learns one place from its photos                                                                                                                                     | Not studied                                                                                                                                                                                                                                                    | No: licence                               |
| MASt3R                                                 | CC BY-NC-SA 4.0                                                                                                 | Matching and rebuilding in one                                                                                                                                                      | Not studied                                                                                                                                                                                                                                                    | No: licence                               |

FoundLoc and InLoc were not read. Of MCLoc only the paper was; I found no licence for its code.

**One caution.** TextInPlace tested only on photos that a detector had already found text in, against real photos of the same halls. Do not expect 85% on all photos.

## 2. What to build, best first

### Idea 1. Read the room signs

**Why.** It is the one cue that differs between halls that look alike, and PGMaps already knows each room's number and door. No training.

**Inputs.** The photo at full size; its view width and tilt from the phone; the list of rooms with their doors, floors and which side of the wall each door faces.

**Steps** [mine, after TextInPlace's published rule that text with digits is what tells places apart]

1. Cut the full-size photo into tiles of about 1,280 px that overlap by a fifth. Find and read text in each. Join what two tiles both found.
2. Keep strings that look like a room number: building, dash, three or four digits, perhaps a letter (`7-150`). Allow for the usual slips (O and 0, I and 1, S and 5, B and 8).
   Accept only when exactly one real room is within one changed character and the next is at least two away.
3. A number without its building is not thrown away: it keeps every room it could be.
4. Weigh each text by how rare it is: `w = ln(N / n)`, with `N` rooms in all and `n` places the text could stand. "Exit" is worth nothing.
5. **Tell door plates from direction signs.** Two or more numbers on one board, a range, or an arrow means a direction sign. It says which floor or wing, never which door.
6. How far away: `r = f · h / p`, where `f` is the focal length in pixels, `h` the true height of the digits or plate, `p` its height in pixels.
   Measure one plate of each type once. How obliquely it is seen: `cos a = (seen width / seen height) / (true width / true height)`, to either side.
7. The camera then stands on an arc in front of that door. Give each place on a 0.5 m grid a score: on the plate's side of the wall, walkable, in plain sight of the plate, distance within 25%, angle within 20°.
   Two plates: multiply.
8. Hand the best five places, each with its direction, to the matcher that exists. Text only _proposes_; the usual checks decide.

**How near must it be?** A 4,000 px wide photo with a 65° view has `f` of about 3,140 px. Digits 25 mm high are 26 px at 3 m and 8 px at 10 m. So expect door plates to be read to 5 or 6 m [mine; the plate size is assumed].

**Compute and weights.** A second or a few per photo on a processor. PP-OCRv5 mobile, detector and reader, is Apache-2.0; the reader is 16.5 MB. Its model card did not say what it was trained on in the parts I read: check before shipping it.

**Measure first, in an hour.** Look at 200 indoor photos and count those with a number a person can read. **Under 10%, do not build it.** Then: of the numbers accepted, the share that is right (want 98%, as a wrong one misleads with confidence);
and photos placed within 1 m with and without it.

### Idea 2. Lay a whole walk onto the plan by its walls

**Why.** It has the best evidence: real university buildings, one fixed setting, no training. PGMaps places walks indoors today with scripts and hand-made rules. This finds the start by itself.

**Inputs.** A walk already rebuilt by COLMAP (cameras and points, level, size roughly right from the 1.58 m eye height); each floor's walls as line segments; its walkable area.

**Steps** [method from Z-FLoc and PALMS+ papers; items marked * are mine]

1. \*Keep points between 0.3 m and 2.2 m over the floor that lie on upright surfaces: many heights over one spot of floor. This drops tables and floor clutter without a segmentation network.
   Z-FLoc uses a network for this, whose training pictures are for non-commercial use.
2. Look down on them. Grow straight segments: start at a point, take the main direction of its neighbours, add points near that line, fit again, until none is left. Fit circles to lone clusters, for pillars.
   Accept a circle only if its points go round enough of it without a large gap.
3. Which way round: compare the histogram of segment directions with the plan's, turned step by step. Keep the best few turns and each one's opposite. \*Drop those over 45° from the phones' direction, if that is trusted.
4. Guess a fit from few pieces. Write a line as `n·x + d = 0`. Under `x' = sRx + t` it becomes `n' = Rn` and `d' = sd − n'·t`.
   - Two lines that are not parallel, with a known size `s`: `R` from one pair, then `n'·t = sd − d'` for both, two equations for `t`. Let `s` vary by 10%.
   - Three lines, not all parallel: the same equation three times gives `s` and `t` together.
   - Two pillars: size from the distance between them, turn from its direction. One line and one pillar also do.
   - Only take plan lines near each other, and throw out a guess when the turned normals do not agree.
5. Score each guess: **C = (share of the walk's wall points within `a` of a plan wall) − (share of plan-wall points, falling in space the walk saw to be empty, that are over `b` from any wall seen)**.
   Work out both distance maps once beforehand. The paper's text gives no values for `a` and `b`; start with 0.3 m and 0.5 m\*.
6. \*Take off heavily for each time the walker's own path goes through a wall, and for time spent off the walkable floor. We know this path well and neither paper uses it.
7. Refine the best by least squares with a robust loss on the distance map. Do it for every floor and each building the walk might be in.
8. *Accept only if the best beats the best *different\* place (over 3 m or 20° away) by a clear margin, and if two halves of the walk, fitted alone, agree within 0.5 m. PGMaps uses that second test already.

**Both halves of the score matter** [paper]. With 15 pictures, the first alone gives 6%, the second alone 24%, both 30%. With 100: 61%, 6%, 85%. **Matching features between the two pictures from above fails** (0 to 17%), so do not try LightGlue there.

**How long a walk.** Under 20 pictures it is a coin toss at best. Ask for 35 or more, and prefer 100.

**Compute and weights.** 500 guesses; the paper needs about 6 s. No weights at all with COLMAP's points. If those are too thin on blank walls, a depth network can fill them in:
the small Depth Anything 3 models are Apache-2.0. MapAnything's Apache version is 4.9 GB: too big for this Mac's disk and for the server's 2.5 GB memory limit.

**Measure.** Take the walks that are placed, forget where they are, and fit pieces of 15, 35 and 100 photos. Report the share within 1 m and 5°, and, more important, how many wrong ones were _accepted_. Want none.

### Idea 3. Direction from vanishing points, and lines compared both ways

**Why.** _Snap to the lines_ loses its way when it starts 2° and 0.5 m off: half of those end over 2° out (`docs/indoor-maps.md`). The building's own directions fix the turn before anything is searched. No weights, runs in the browser.

**Inputs.** The photo, its view width and tilt, a rough direction, and the model's lines with their 3D directions.

**Steps**

1. Find line segments. For each, take the plane through the camera and the segment; its normal is `m = u₁ × u₂`, from the rays to its ends. A 3D direction `v` that the line may follow has `m·v = 0`. [standard geometry]
2. Upright lines all agree on straight down. That corrects tilt and roll. \*Reject the photo here if they differ from the phone's by over 5°.
3. For level directions, try every heading in steps of 0.25° and add up the lengths of the segments with `|m·v|` under sin 1.5°. Peaks are the hall's directions.\*
4. Match the peaks to the main level directions of the model _near that place_. A square building leaves four answers, 90° apart; a rough direction that is right to 45° picks one. Wings that are not square to each other do better than that.
5. Fix the turn. Search only the place, on a 0.25 m grid within 2 m\*.
6. **Compare distances both ways.** Today's score asks whether each model line lies on a photo edge. The papers instead lay sample directions `q` over the view and compare, for each main direction `i` on its own,
   `f_photo(q)`, the angle from `q` to the nearest photo line, with `f_model(q)`, the same for the model. The score is the count of `q` where the two differ by less than 0.1 rad. A photo full of lines then no longer fits everywhere.
   For us, count a photo line that the model lacks at a lower weight than a model line that the photo lacks\*: furniture adds lines, it seldom removes them.
7. Do the same with the points where lines of two different main directions cross: door heads, ceiling corners. Use the angle to the power 0.2, which sharpens it. Accept a crossing within 0.1 rad of both segments in the photo, and 0.15 m in the model.
8. Refine: pair each crossing with the nearest _of the same two directions_, both ways round; move the camera, pair again; then turn it to fit the line directions.

**What the pieces are worth** [paper]: crossings raise 0.57 to 0.61 at 0.1 m and 5°. Pairing without regard to direction drops 0.77 to 0.63.
The paper uses 642 sample directions all round, 500 places a room, and takes its best 5 on. It uses panoramas; a normal photo sees far less, so use only the `q` inside the picture\*.

**Compute.** Under a second or two in a worker\*, as the model's part can be worked out once for each place.

**Measure.** The same 95 photos (67 indoors) from the same 2° and 0.5 m off. **Today half end over 2° out; want under 15%**, with no loss for those that start right. Give the turn after step 4 by itself: it should be within 1° of the good camera.
Watch corridors: they fix the direction well and the place _along_ them not at all.

### Idea 4. A map of where a photo could be, from wall distance and kind. Test before building

**Why.** This is what should replace whole-picture likeness indoors: a shortlist made from things the model _has_. But single photos on a real campus got 12 to 14%, so it can suggest and never decide.

**Do the free test first.** It needs no network and no photos.

1. Draw 1,000 random cameras on the plan: 1.58 m up, 65° view, walkable floor.
2. For each picture column, take the true distance to the wall and its kind (wall, door, window, opening, stair) from the model. Spoil them: 10% size error for the whole photo, 5% for each column, and hide 30% of the columns in blocks.
3. Run the search below over every floor. Report how often the right place (1 m, 30°) is in the first 1, 5 and 20 _different_ places, with the building known and not known.
4. **If even this does not put 60% in the first 20 with the building known, stop:** the halls are alike in shape, and no network will help. Perfect rays gave 95% in one published set of homes and only 65% in the other, so this can go either way.

**If it passes:**

1. Distance: a one-photo depth network. `DA3METRIC-LARGE` is Apache-2.0 (1.34 GB); its authors give metres as `focal length in px × output / 300`. Correct the size by the floor: the eye is 1.58 m above it.
   In PALMS+ the floor alone raised a full turn from 10% to 21%, and overlap between views raised it to 30%. A single photo has only the floor.
2. Turn the picture level. In each column, the wall's distance is the median over wall pixels. If something that is not wall lies well _behind_ it, drop the column. [Z-FLoc]
3. Kind: **train a small layer of our own on DINOv2-small features** (Apache-2.0, in use already)*. The labels are free: draw the model's kinds from the cameras of indoor photos marked *good* or *checked\*. Keep one building out for the test. Furniture will make some labels wrong; ask for a majority in each column.
4. Score every place and turn. **Do not add up differences column by column**: that is the 11%. Use the shape from above: `(plan wall lying under seen wall, blurred) − 10 × (plan wall inside the space seen to be empty)`, at sizes 0.9, 1.0 and 1.1, best of the three. That is the 89%, for a full turn.
   Add a term for the share of columns whose kind disagrees. SemRayLoc's paper weighs distance and kind 0.6 and 0.4 in furnished rooms, 0.4 and 0.6 in empty ones.
5. **Multiply everything known into one map**: this, the signs of Idea 1, the phone's area, the photo a second before. A cue that has nothing to say leaves the map as it was.
6. Take the best 20 places at least 1.5 m apart. Fit each by Idea 3. Then judge by _regions_, not features: draw the model's kinds from that camera and take the overlap with the photo's kinds, `|A ∩ B| / |A ∪ B|`, averaged over the kinds.

**Compute.** With 50,000 m² of floor (assumed) at 0.25 m and 72 turns, some 58 million poses. By convolution that is seconds on a graphics card and minutes on a processor\*.

**Measure.** The right place in the first 20, against DINOv2 on the _same_ photos, which is the figure to beat.

### Idea 5. Shade the model with three coloured lights. A half-day trial

**Why.** Flat colours give a matcher nothing to hold where two pale walls meet. MeshLoc's three lights did 2 to 15 times better than soft shadow on the same plain mesh, though far worse than real colours.

**How.** Three lights that move with the camera: a faintly blue one along the camera's up axis, and two faintly yellow ones level with it, at 112° and −129° from the way it looks [paper]. Shade each surface by its angle to each light. \*Draw a thin dark line where the kind or the surface direction changes.

**Measure.** Do not redraw 12,250 pictures. Take 60 placed indoor photos and draw the model from each one's _own_ camera, both ways. Count the matches that land within 6 px of where they should. **Unless the median at least doubles, leave it.** No weights beyond ALIKED and LightGlue.

**Small extra from the same paper.** The turn a solver gives is better than the place. So try places on a grid about the answer (steps 0.05 m, out to 0.25 m), count the matches that agree at each, and take the average weighted by those counts. The gain is slight.

### Order of work

| When  | What                                                                                          | Decides                  |
| ----- | --------------------------------------------------------------------------------------------- | ------------------------ |
| First | Count readable signs in 200 photos; run the free test of Idea 4; the 60-photo trial of Idea 5 | Which of 1, 4 and 5 live |
| Next  | Idea 3, as it helps every photo and Ideas 1, 2 and 4 end in it                                |                          |
| Then  | Idea 1, if enough signs are legible; Idea 2 before the next indoor walk                       |                          |
| Last  | The rest of Idea 4                                                                            |                          |

## 3. What is not worth it

- **SPVLoc, in any form that uses its code or weights.** Its licence is for internal research only, and its patent terms are as narrow. Both its training sets are restricted: ZInD to academic use, Structured3D to non-commercial research.
  The _idea_, comparing by kind of surface, is older than it and is in Idea 4 by another route.
- **Training a photo-to-plan network** (DisCo-FLoc, SemRayLoc, UnLoc, SceneAligner). They learn from those same sets and do badly in new buildings: UnLoc fell from 100% to 50% within 1 m, F3Loc to 0.
  SceneAligner's code is MIT, but the rebuilding weights it needs are CC BY-NC and its own carry the DINOv3 licence.
- **More feature matching against the plain model.** Newer matchers do not fix it: on block models five of them, RoMa included, scored 0.
- **MeshLoc and CADLoc as programs.** PGMaps does the same already. Filtering by shared view did not help in MeshLoc's own tests.
- **BIM-Tracker.** An edge search along each line's normal, a robust three-point solve and a motion filter. It starts from a known place. Our line fit keeps edges apart by direction, which its simple edge picture does not.
- **PinSolver.** Weights on pins, snapping to corners, a solve that keeps the place and only turns: useful to a person, no help in finding a place.
- **LoD-Loc v1 and v2.** For drones over cities, with a rough place given. (v3 was not read.) The lesson about regions is in Idea 4.
- **ACE, GLACE, MASt3R.** Non-commercial. ACE and GLACE would also need photos of every hall, which is what is missing.
- **GALoc now.** Sound geometry, but finding room corners by machine is the weak part: 20% against 80% by hand. Look again in a year.
- **LIMAP as a dependency now.** Free to use, and lines would help on blank corridors. But it is a large C++ build. Try it by itself on one walk that COLMAP broke into pieces, before anything else.

## 4. Weights and what they were trained on

| Weights                                    | Licence of the weights                                                                  | Training data                                              | Use here                                 |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------- |
| DINOv2-small, ALIKED, LightGlue            | As in PGMaps now                                                                        | —                                                          | Yes, in use                              |
| PP-OCRv5 mobile                            | Apache-2.0                                                                              | Not stated in what I read                                  | Yes on the server; check before shipping |
| Depth Anything 3 Small, Base, Metric-Large | Apache-2.0                                                                              | Not traced                                                 | Yes on the server; check before shipping |
| Depth Anything 3 Giant                     | CC BY-NC 4.0                                                                            | —                                                          | No                                       |
| MapAnything, Apache version                | Apache-2.0; its authors chose the licence by the data used                              | Sets not listed in what I read                             | Allowed, but 4.9 GB                      |
| MapAnything, main version                  | CC BY-NC 4.0                                                                            | —                                                          | No                                       |
| MoGe-2                                     | CC BY-NC-SA 4.0 on its model page                                                       | —                                                          | No                                       |
| Mask2Former, SegFormer on ADE20K           | "Other"                                                                                 | ADE20K pictures: non-commercial research and teaching only | Avoid; Idea 4 trains its own small layer |
| π³                                         | CC BY-NC 4.0 by its own README (the tag on its model page says BSD-2; go by the README) | Its README gives the training sets as the reason           | No                                       |

## 5. What was and was not checked

- **Code opened, not run:** SPVLoc, BIM-Tracker, PinSolver, MeshLoc and SemRayLoc, each in part. For CADLoc, LIMAP, LoD-Loc, LoD-Loc v2, UnLoc, F3Loc, DisCo-FLoc, SceneAligner and TextInPlace: licence, notes and layout only.
- **Papers:** the method and results of SPVLoc, Z-FLoc, GALoc, SemRayLoc, PALMS+, MeshLoc, CADLoc, LoD-Loc v2, SceneAligner, TextInPlace and the line paper. Only parts of UnLoc, DisCo-FLoc, LIMAP and LDL. BIM-Tracker: abstract only.
- **Figures from different papers do not compare.** Homes are not halls, and some tests give the building or a rough place.
- **Not measured:** anything at UNBC. How many photos show a sign, how alike the halls are in shape, and every figure marked [mine] or \* are guesses until the tests above are run.
- **Provenance.** Methods and equations here come from the papers. Nothing in section 2 comes only from the code of an unlicensed, GPL or academic-only project. The clones were deleted.

## Sources

- SPVLoc: [paper](https://arxiv.org/abs/2404.10527), [code](https://github.com/fraunhoferhhi/spvloc)
- BIM-Tracker: [paper](https://doi.org/10.1016/j.isprsjprs.2019.02.014), [code](https://github.com/debaditya-unimelb/BIM-Tracker). PinSolver: [code](https://github.com/kurono73/PinSolver)
- MeshLoc: [paper](https://arxiv.org/abs/2207.10762), [code](https://github.com/tsattler/meshloc_release). CADLoc: [paper](https://arxiv.org/abs/2304.05947), [code](https://github.com/v-pnk/cadloc)
- LoD-Loc: [paper](https://arxiv.org/abs/2410.12269), [code](https://github.com/VictorZoo/LoD-Loc). v2: [paper](https://arxiv.org/abs/2507.00659), [code](https://github.com/VictorZoo/LoD-Loc-v2)
- LIMAP: [paper](https://arxiv.org/abs/2303.17504), [code](https://github.com/cvg/limap)
- Lines: [Fully Geometric Panoramic Localization](https://arxiv.org/abs/2403.19904), [LDL](https://arxiv.org/abs/2308.13989)
- Plans: [Z-FLoc](https://arxiv.org/abs/2606.04788), [PALMS+](https://arxiv.org/abs/2511.09724), [GALoc](https://arxiv.org/abs/2609.08385), [SemRayLoc](https://arxiv.org/abs/2507.09291), [F3Loc](https://arxiv.org/abs/2403.03370), [UnLoc](https://arxiv.org/abs/2509.11301), [DisCo-FLoc](https://arxiv.org/abs/2601.01822), [SceneAligner](https://arxiv.org/abs/2605.22581)
- Signs: [TextInPlace](https://arxiv.org/abs/2503.06501)
- Data terms: [ADE20K](https://ade20k.csail.mit.edu/terms), [ZInD](https://github.com/zillow/zind), [Structured3D](https://structured3d-dataset.org/)
