---
name: pgmaps-campus-model-review
description: Compare the UNBC campus 3D model with the photos on the campus photo map, measure what differs, and fix the model or the photos' cameras. Use when someone asks to go through the campus model or its photos, find what the model misses, line photos up with it, or when several agents share that work. For corrections that people wrote on photos, use pgmaps-campus-photo-corrections as well.
---

# Campus model review

How to hold the campus model against its photos without building the tools again. It comes from the logs of 22 agents that did this work in
December 2026: half of them wrote their own camera arithmetic, 13 their own side-by-side sheets and 10 their own browser driver.

`docs/indoor-maps.md`, **From photos to a better model**, says which file holds what. The ground rules of
[pgmaps-campus-photo-corrections](../pgmaps-campus-photo-corrections/SKILL.md) hold here too: nothing private in this public repository, only a person
marks a place checked, and no wall is moved to suit one photo.

## 1. Set up once

```sh
F=<a folder outside the repository>
node scripts/photo-library-server/review/model.mjs $F --floor 1,outdoors   # 20 to 40 s a floor; no browser
L="uv run scripts/photo-library-server/review/look.py"
```

`uv` brings numpy and Pillow, so nothing is installed here. Export again after an edit, into another folder with `--no-pictures`, link `pictures` of the
first there, and keep the first as **before**.

## 2. Pick the way to compare

| Question                                         | Use                                                                                    | Mind                                                                                                                                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What differs here?                               | `look.py $F sheet out.jpg id …`: photo, photo with edges, model                        | About 1 s a photo. No glass, seats, light or textures: one colour a material, so `pick` before you call one wrong. Outdoors no ground, trees or lamps, but the Sport Centre and the Forestry Laboratory are there |
| Did my edit help?                                | the same with `--before <first folder>`                                                | Look at photos from other sides as well, not only the one you worked from                                                                                                                                         |
| Does a new camera fit?                           | `model.mjs $F --cameras moves.json`, then `look.py $F sheet … --cameras $F/moved.json` | `moves.json` as `photo-corrections move` takes it                                                                                                                                                                 |
| How does it look from where nobody took a photo? | `look.py $F view out.jpg x,h,z:x,h,z`                                                  | Finds stray frames and holes behind windows                                                                                                                                                                       |
| What is that thing in the model?                 | `look.py $F pick id u,v`                                                               | Gives part, material and place                                                                                                                                                                                    |
| Where is it, how high, how wide?                 | `point`, `at` and `wall`; read u and v off `grid`                                      | `point` with three photos from different sides. A miss of 1 to 5 cm is good; over 15 cm is another thing or a wrong camera                                                                                        |
| Where was this taken, from far off or the air?   | `place.py`: `look`, `fit`, `snap`                                                      | See section 5. It says how sure the distance is, and whether the lens bends or the picture is mirrored                                                                                                            |
| Which photos show this spot?                     | `look.py $F where x,height,z`                                                          | It does not know of walls between                                                                                                                                                                                 |
| What does a floor or a wall look like as a plan? | `flat`, from a few photos at once                                                      | A sharp mean says the cameras agree; a smeared one says that they do not                                                                                                                                          |
| Where should I look at all?                      | `npm run photo-corrections -- check` (`docs/indoor-maps.md`)                           | A list of places to look, not of faults. Many are snow, chairs or glass                                                                                                                                           |
| How does it look with light, glass, or outdoors? | the page, **Beside the model**, or `check` with ids                                    | Slow, needs a browser and a dev server. Outdoors `sheet` is enough for shapes                                                                                                                                     |

**The share of lines on an edge** (`views.json`) compares a photo with itself, before and after. It does not rank photos or floors: the
middle photo has about 45 % outdoors and 26 to 33 % indoors, where plain walls show few edges. Indoors the walls' lines
meet edges hardly more often than chance does, so there **look at the picture**, and let doors, frames, signs and lamps decide. It also falls when you take away
something that hid lines, or add true lines that a dark photo cannot show. Dusk photos do not see 0.1 to 0.25 m. Do not tune on it.

**The floor plan drawing** is the best second witness for walls, columns, doors and steps, better than four photos from one spot: those are one witness, not four.
On the page: **Floor plan drawing → Differences** in the basemap menu, where the photo server has it. It is cut at one height, tells nothing of heights and
materials, and is older than the photos: where good photos from two sides disagree with it, they win.

**An aerial photo** is a witness that no camera here can bend. It settled the length of a canopy that the survey and the photos gave differently, and the place of beds and
trees. Lay it on the drawing's metres (`drawnSpot` and `campusSpot`), hold a path or a roof edge against the model first, and take off what those are out by. It shows roofs, not walls.

**What the pictures leave out.** `sheet` outdoors has no ground, outdoor steps, garden pieces, signs, lamps, trees or marks: look in `campus-marks.json` and the notes before you draw something that seems missing. Two OFFICE
signs were drawn a second time that way. Ledges of the same colour as the wall do not show either; the edges beside the photo do.

**`check` with `--nearby`** needs a dev server on port 5173 and the toolkit built for this commit (`npm run toolkit:build`). It gave 62 new outdoor photos a move of 0.5 m or less; 20 were worth writing.

## 3. Camera or model?

Decide this before changing anything. It is the mistake that costs most.

- Everything is off the same way → the camera. One thing is off and the rest fits → the model.
- Several photos in a row are off by the same amount → they were solved together, and moved together. Do not move a wall for them.
- **Photos that agree with each other prove nothing about their place.** One run of `good` photos agreed to a centimetre and stood 0.4 m off. Test a door that photos of
  another day fit.
- Measure something the plan places for certain (a door, a column) in the same photos first. A steady offset of 0.1 to 0.2 m is the cameras'. Take it off.
- Outdoors the buildings are drawn 0.5 to 0.9 m north-east of the survey, and the cameras follow the buildings. Things placed by the survey (lamps, paths) look shifted, and are not.
- Before you place a small thing from a photo, look where the nearest pier of the model falls in that same photo. Beside the glass of the main hall `good` cameras were 0.3 to 0.6 m off.
- `good` cameras still miss corners by some 10 to 20 pixels in a picture 600 wide. Do not read centimetres from one photo.
- A whole run can fit its far end or its near end, and not both. Then a wall between them is off. Leave the cameras and write it down.
- `how` that starts with _Recorded by the phone_, _Set between_, _Turned from_ or _The phone's direction_ is a guess, and proves nothing about the model.
- **The building changes over the years.** Look at the date of each photo first (`taken`; many old ones have none). Photos of 2017 and 2018 show signs, furniture and roofs that have changed since.
  The model shows the campus as it is now, so the newest photo that shows a place decides what stands there. An older one still gives sizes, and places what has not changed. Where two photos
  disagree, suspect the years between them before the model or a camera: the library's glass doors are gone, and the red pipes by the pyramid were bent over. Write down in `docs/indoor-maps.md` what
  changed and by when, so that nobody draws the old state again, and fit an old photo on what is still there.

## 4. Work in rounds

1. **What is already there.** To-do entries and older notes run behind the model. Seven agents met entries that were built long before. `pick` it first.
2. **Look at every good photo of the part**, in sheets, before measuring one thing. Write down what nobody listed.
3. **Measure**, then edit the things that most photos show first. One shape or material used in many places gives more than ten small parts.
4. **Export, compare, undo** what did not get better.
5. Stop when a round brings nothing you would show somebody. Say what is assumed.

Before drawing a part, see what draws the wrong thing now: `pick` names it. Strange walls and floating glass indoors mostly come from the closed building
(`clears` of the hall), from another floor's list, or from a drawing's older shape, and not from the hall you are in.

## 5. Lining up photos

| Way                                                          | Where it worked                                                                                                         | Where it did not                                                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Snap to the lines**                                        | From within about 0.3 m and 1°                                                                                          | From 1.5 m or 4° away it stays wrong                                                                   |
| Wide search on the lines, two starts                         | Outdoors: 379 of 1,332 rough photos better, 1 of 117 seen was wrong                                                     | Indoors: 21 of 404 taken, 2 of them wrong. Only with a look at each                                    |
| Photos beside it that are placed well (points of both)       | Other days, indoors and outdoors                                                                                        | Fewer than two photos that agree; corridors that look alike                                            |
| The batch (`npm run photo-matching`, `--panoramas` outdoors) | Many unplaced photos at once                                                                                            | Costs units on a rented machine: ask first when it is over the limit in `colab-jobs.md`                |
| Points paired by hand                                        | Clear landmarks: roof corners, door frames, signs                                                                       | Slow. Five to eight over the whole picture, the eye held at its height over the ground, then the lines |
| The correction of the photo next to it                       | Nowhere                                                                                                                 | It leaves 1.0° against 1.1° for doing nothing                                                          |
| One move for a whole run that was solved together            | A hall on level 3: five photos, each solved alone from the corners of two door frames, gave the same move within 0.15 m | When only one photo of the run was solved                                                              |
| A whole room solved together, then laid on the plan          | A room with 31 marks in 12 photos: to 0.1 to 0.3 m                                                                      | Only weak marks: 0.9 to 1.5 m off. One blank wall: nothing to tie to                                   |

### A photo that nothing places: from far off, from the air, or beside photos that are placed

`place.py` in the same folder solves one photo from points that you pair with the model. In January 2027 it placed six views from the air and from across the valley that
the matcher had given up on, to 2 to 5 pixels of 1,600. Look up what was tried before you write arithmetic of your own.

```sh
node scripts/photo-library-server/review/model.mjs $F --floor outdoors --no-pictures --full <id,…>   # the model, and these photos in full
P="uv run scripts/photo-library-server/review/place.py"
$P $F look <id> x,h,z:x,h,z --lens 40         # photo over model, from a first guess, both with a grid. Read the picture it names
$P $F fit <id> u,v:u,v …                      # photo:model, six pairs at least, better ten to eighteen
$P $F look <id> --solved --part u,v,u,v       # the same part of both, larger: find the next pairs
$P $F fit <id> --more u,v:u,v …               # adds them to the first ones
$P $F snap <id>                               # onto the lines of the photo. Look at <id>-snap.jpg
$P $F near <id> <id,id,…> --floor 3           # instead: from photos beside it that are placed well
$P $F look <id> x,h,z:x,h,z --lens 40 --keep  # instead: this guess is the answer, where there are too few pairs to solve
node scripts/photo-library-server/review/model.mjs $F --solved    # solved-moves.json for `photo-corrections move`; write each `text`
```

1. **Name the buildings first**, by what stands beside what. Then guess the eye from which walls you see and which roof hides which.
2. **Pair roof and wall corners**, over the whole width, and as near and as far as there are. Not the foot of a wall: the model's go 2 m into the ground. Not trees, snow edges or the ends of shadows.
3. **Zoom and distance trade off.** A long lens from far away and a short one from nearby look nearly the same. Only depth tells them apart, so a near building is worth more than
   ten more corners of the far ones: in one aerial, seven corners of the Northern Sport Centre moved the eye 140 m and brought the doubt from about 150 m to 31. `fit` prints what other lenses would give. When two fit about as well,
   the distance is not known: say so in the `text`, in metres.
4. **Bending of the lens** is measured by every `fit`, at the corners of the picture. So far it never stood clear of its own doubt (most, from the air: 4 % ± 2), so it is left
   out. The record holds the shift of a lens and not its bending: with a bent one (action cameras, stitched panoramas) hold the middle of the picture and expect the edges
   to miss.
5. **A mirrored picture** fits nowhere until it is turned over. `fit` says so. Such a photo is not placed: tell the person.
6. **`snap` only after a good `fit`.** Lines alone pull a camera onto trees and rows of windows; the pairs hold it.
7. **The level of a hall that repeats itself** is the easiest thing to get wrong. Four photos of an atrium, one of them `good`, agreed with each other and all stood 1.4 m too high. Work out where an eye can
   be first: the floor plus 1.0 to 2.1 m. Put one right by hand, and the others follow with `near`: 752 of 788 shared points agreed.
8. **No building in the picture** (a city at night, trees, sky): there is nothing to solve. Ask for a dot where it was taken.
9. **Inside the Northern Sport Centre** use `--floor 14-1,14-2,14-3` (its floors are 2.0, 6.0 and 10.0 m over Floor 1). The lines of the courts in the model are 1 to 3 m off in the gym: `fit`
   on them alone put the eye 13 m up. Hold the height of the eye, and count baskets, doors and balconies to tell the ends apart.

Four kinds of answer, and say which one it is: **solved** (`fit`, `snap` or `near`), **set by eye** (`--keep`, with how far out it may be), **only the area** (`spot`), or **cannot be
placed** with why. Each goes through `photo-corrections move`.

For many at once, **tell the matcher what you can see**: `spot` in the middle of the building, `error` its size in metres, and `inside` and `floor` in `photos.json`
(`docs/photo-library-server.md`). That gave about 115 of 211 photos something to look at, where earlier runs without it had found nothing for most of them. A look at each left 27 of them. What was wrong with the others:

- a camera facing the other way in a hall that looks the same from both ends;
- a neighbour that was itself in the wrong place (see 7: put that right first);
- a grey picture of the model: the camera stands just behind a wall or pier. It may still be right to 2 or 3 m. Draw it with the first metres cut away before you give it up;
- a phone's GPS dot 90 or 170 m off. Work out what the buildings would look like from the dot: there they were 50 to 60 pixels out, so the dot was wrong.

### When to believe it

Believe an answer only when two independent starts or groups of photos end in the same place, the eye is 1.0 to 2.1 m over the floor (or you can name the window, roof or older ground), it is not in or behind
a wall, a person could have walked there from the photo before, no other place fits nearly as well, **and you looked at it**. Long rows of equal windows
and doors fool all of these: a camera one bay along fits almost as well. So do equal doors on two floors: 250 shared points, on the wrong floor. Try your rule on good photos that you moved on purpose, and report the wrong ones.

## 6. What cost the others time

- **zsh does not split a variable.** `look.py $IDS` passes one long word. Write the ids out, use `$(cat ids.txt)`, or run it in `bash`. A pattern without a match stops
  the command (`no matches found`): use `find`.
- **One flat wall** can place a camera far off and still fit. Take points on two walls that meet, and a likely height of the eye.
- **Moving an entrance** also needs `GRADE=write npx vitest run groundGrade.test.ts` and its value in `door-heights.json`. Changed room windows, doors or plan fixes need
  `wall_posts.py` and `route_obstacles.py` (`docs/indoor-maps.md`), once, at the end.
- **Repeats.** Lockers and steps fit one whole locker or step off. Count from something that is there once: a notice, an end panel, a window.
- **Four photos along one line** put a column 0.9 m wrong, each within 5 cm. One from the side shows it.
- **One wall, three sources**: the drawing, a cut group, a part of another group. When an edit "does nothing", `pick` the surface.
- **Materials**: `indoorMaterials.test.ts` limits the rows, for all agents together. Reuse one. Search `indoor-halls.json` before taking one away: a missing one breaks every floor.
- **Frames.** Hall files and plans are in the drawing's metres, x east and z south. The map, the to-do list and `campus-paths.json` are turned about 1° from them: 1.7 m
  over 100 m. `look.py` works in the drawing's; convert with `campusSpot` and `drawnSpot` in `walk/venueFrames.ts`.
- **An edit under a ceiling or beside a wall** brings out what it hid: a flat roof plate, a white strip round a stair well. Look again after each.
- **Lens shift.** A few straightened photos have `shiftX` and `shiftY`. Do not write a projection: use the cameras of `model.mjs`, which come from the page.
- **A command that reads from nothing** (`python` or `cat` without a file) waits for the full two minutes. So does a `find` or `grep` over the home folder.
- **Reading a picture in the same step that makes it** fails. Make it, then read it.
- **The dev server reloads pages** when anybody edits a file. Use pictures without the page, or a server with `hmr: false`.
- **Tests fail over 5 s on a busy computer.** Run that file alone before looking for a fault.
- **`check` says the model did not open** when the first photo of the list has no floor: put a placed one first.
- **Groups of `outside/*.json` have different frames.** Some count z the other way from the drawing. Hold one known corner with `pick` before you move anything.
- **Large JSON**: replace a few lines in one read-and-write. Others may have changed the file since you read it.

## 7. Several agents at once

- One part of the building each, with the files it owns. Parts that meet (a stair, a lobby) go to one agent by name.
- One shared folder with the records as they were, the first export and one brief. One agent commits, checks and writes to the photo server.
- At most two browsers and one heavy job at a time on a computer with 16 GB. Work without the page needs no turn.
- Agents that place photos give a list of cameras; whoever leads holds it with `check --cameras`, looks at the pictures, and only then runs `move … --go`.
- A second agent, that has not seen the first one's reasons, looks at the finished part from other photos.

## 8. Hand back

For each change: what, the file, how many photos show it, measured or assumed, and what the pictures say before and after. For the to-do list: done, was there
already, or open and why. What did not work, and what nobody looked at. Then follow `AGENTS.md` to land it.

Something here was wrong or missing? Change this file in the same commit.
