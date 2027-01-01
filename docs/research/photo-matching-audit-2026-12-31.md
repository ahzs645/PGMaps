# Photo matching: an audit, tested

An outside review of the campus photo map proposed several changes to how a photo's camera is found. Each was tried on photos whose camera is already
known, 31 December 2026, before anything was changed. How the matching works now is in [indoor-maps.md](../indoor-maps.md) and
[photo-library-server.md](../photo-library-server.md); this page is why.

In every trial of finding a camera, the photos compared with were only those of **other days**. Photos taken seconds apart find each other whatever the
method, and say nothing about a new visitor's photo.

"Right" is within 1 m sideways and in height, and 5 degrees. "Wrong" is more than 3 m, 2 m in height or 10 degrees off. The few between are neither.

## What held up

| Said                                                     | Found                                                                                                                                                                                    | Done                                                      |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Taking the 40 nearest photos leaves out the right ones   | Yes. With the phone 10 m off, two good photos were among the 40 for 70% of indoor photos. By nearness, floor and likeness together: 99%, and 92% (from 72%) with other days' photos only | `worthComparing` in `photos/alike.ts`                     |
| A cap of 300 points favours one busy corner              | Yes: the points kept were the most certain, which crowd together                                                                                                                         | One to each part of the picture, before the cap           |
| Photos of different floors should not be solved together | In the browser, yes. In the batch it made no difference (below)                                                                                                                          | A camera for each floor, and the one most points agree on |
| The public map calls every place a rough match           | Yes, also those that a person had checked                                                                                                                                                | It says which                                             |

Slots kept for the noted floor, as proposed, did worse than a score wherever the noted floor was wrong. The floor counts as much as 10 m does, and no more.

## What a better shortlist did not do

Comparing with better photos did not find more cameras by itself: 1 of 75, where it had been 2. What refused them was the last step, which wanted nine in ten
of the points to suit one camera, and between two days at least half are wrong. `cameraAmid` finds the camera most points agree on (Fischler and Bolles,
1981; the score of Torr and Zisserman, 2000), and judges it by those: how many, what share, and whether the two halves of the picture give the same camera.

| Photos                                        | Cameras found before | Now | Right | Wrong |
| --------------------------------------------- | -------------------- | --- | ----- | ----- |
| 75 the limits were chosen on                  | 2                    | 12  | 11    | 0     |
| 82 others                                     | 4                    | 8   | 6     | 0     |
| 38 with every photo of their place taken away | 0                    | 0   |       | 0     |

The second row is the one to expect. Most photos are still not placed in the browser: they share points with the right place, but photos there have no depth
for those points, and the browser does not use the model's depth indoors.

## What did not hold up

- **Refuse an answer when the photos and the model disagree.** Of 31 answers where they were more than 10 m apart, 26 were right: 84%, against 87% of all.
  Refusing over 5 m would have lost 31 right answers to be rid of 7 wrong. It is now a reason to look at an answer first (`doubts`), not to refuse it.
- **Solve floors apart in the batch.** 75 photos: 28 right, 20 taken, 18 of those right and 2 wrong, both before and after. Its solver already copes with
  wrong points. It is kept because it costs nothing and says when a second floor fits nearly as well.

## Which photos look like the same place

The batch compares a photo with the 24 that look most like it. MegaLoc (Berton and Masone, 2025; MIT) was made to know a place again; DINOv2 small, used until
now, was not. Of 142 photos, the share with a photo of the same place, of another day, among the first:

|              | 5   | 12  | 24  |
| ------------ | --- | --- | --- |
| DINOv2 small | 75% | 82% | 86% |
| MegaLoc      | 90% | 92% | 94% |

In whole runs of the batch that is worth little, as its solver needs only a few of the 24 to be right: of 75 photos held against those of other days it took 20
right answers, where it had been 18, and lost none. 2 were wrong both times. Of 56 with photos of their own day all were right both times.

## Street panoramas

Tried on 88 outdoor photos, with a last fit to the model as the batch does. An answer was taken if it scored 40 and that fit moved it less than 6 m.
"Wrong" is here more than 5 m or 10 degrees off. The stored cameras of many of these photos are rough themselves.

| Compared with     | Taken | Middle | Wrong |
| ----------------- | ----- | ------ | ----- |
| Other flat photos | 21    | 1.7 m  | 1     |
| Panoramas         | 30    | 2.1 m  | 5     |
| Both              | 31    | 1.4 m  | 3     |

They are an option of the batch, `--panoramas`. The same 88 photos were then run through the batch itself, with and without them, from a place some 10 m off and with
no photo of their own set to compare with:

| Batch                                       | Taken | Middle | Wrong |
| ------------------------------------------- | ----- | ------ | ----- |
| Without panoramas                           | 46    | 1.7 m  | 5     |
| With panoramas                              | 57    | 1.3 m  | 4     |
| Without, the 49 whose phone's lens is known | 20    | 2.6 m  | 1     |
| With, the same 49                           | 26    | 1.2 m  | 0     |

Of 51 photos that nothing had placed and that have a panorama within 45 m it took ten. Beside the model six were right, two were under the ground, one showed what
the photo has not, and one may be the twin of its building. The rest of the 51 show mostly trees, snow or a sign. An answer under the ground is refused since, in every
batch: that was three of these 67 answers, all of them bad, and none of 67 photos that a person trusts stands there.

A photo takes 12 seconds instead of 9. The browser's matcher gets too little from panoramas, so its search does not use them.

The panoramas' own cameras are about 1.75 m out, 0.85 m too low and up to 4 degrees from level. One move for all of them leaves 0.7 m.

## Room numbers

Read by macOS Vision in 1,218 photos. A room that exists was read in 23, and in **none** of the 327 with no camera, so numbers place nothing here. In 19 of 22
the floor agreed with the one stored; signs with arrows name rooms of other floors, and the first digit of a room is its floor in some buildings only. Not built.

## The projects it listed

- **Already used:** LightGlue, XFeat, PoseLib, COLMAP and WebSfM.
- **No licence, so not opened:** sfm-disambiguation-colmap, InLoc_demo and TextInPlace.
- **Not for commercial use:** Doppelgangers++ and SPVLoc.
- **Free to use, not tried:** limap, DeepLSD, GeoCalib, VP-Estimation, hloc, tmcl, lamar, PaddleOCR and py360convert.
