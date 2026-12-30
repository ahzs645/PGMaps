# Area measures: a page's figures in the labs

Some pages work out a figure for every census area, like the minutes to a clinic. Area measures are one
form for those figures, so the labs can read any of them. In the Index Lab they take a weight in an
equation, in the Density Lab they map on their own, and in the Correlation Lab they compare with
anything else. Four pages use them: [City access](city-access.md), [Sidewalks](sidewalks.md),
[Tree change](tree-change.md) and [Bike parking](bike-parking.md). In the labs they switch on and off as one source, **PGMaps
pages**, and each page has a heading of its own among the metrics.

An index can also go the other way, [from the lab to a page](#using-an-index-on-a-page).

## How it fits together

| Part                                                  | Where                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| The form, and reading and averaging it                | `src/lib/areaMeasures/areaMeasures.ts`                                    |
| Which pages have measures                             | `src/lib/areaMeasures/sets.ts`                                            |
| What a page's measures are: names, units, which way is better | a set beside the page's own code, like `src/lib/cityAccess/areaMeasureSet.ts` |
| Working them out by block, and by area from the blocks | `blockMeasures` in `areaMeasures.ts`; `nearHome.ts` for what lies within a walk |
| Writing the values                                    | `scripts/area-measures/files.ts`: `npm run areas:build` for every page, or `-- sidewalks trees` for some. Each page's builder writes its own too |
| The values                                            | a file under `public/data/`                                               |
| The labs' side, which names no page                   | `constants/areaMeasureMetrics.ts`, `lib/areaMeasureRows.ts` and `hooks/useAreaMeasures.ts` in `src/maps/scorebuilder` |

The set and the file are apart because the labs need every measure's name before any data has loaded.

## Adding a page

1. Write an `AreaMeasureSet`: an id, the levels it has values for, its files and its measures. Say in
   `caveat` what is assumed, and in `requirement` where the values are.
2. Work out each measure for every census block, and give the columns to `blockMeasures`, which averages them into
   dissemination areas by people. Give `null` where there is nothing to measure, never 0.
3. Add a line to `scripts/area-measures/files.ts`, call it from the page's builder, and run `npm run areas:build`.
4. Add the set to the end of `AREA_MEASURE_SETS`. `src/lib/areaMeasures/pages.test.ts` then checks that the file holds
   what the set lists; add there what should be true of the figures.
5. On the page, link to a measure with `<CompareInLab>`.

Nothing in the labs changes. A starting recipe that uses the measures goes in `constants/presets.ts` with its
entry in `lib/indexCatalogue.ts`.

## Near home

A line or a square is not in one census area, and a street between two belongs to both. So Sidewalks and Tree change ask what
is within 400 m of home, about five minutes on foot, as the crow flies. Homes are the street points City access starts
its trips from, up to five for each block, and a block is their average. Streets at the edge of a block count for both sides,
and an empty block gets no figure of its own. The figures are for people, not land: a park nobody lives beside is in none.

After City access is rebuilt, run `npm run areas:build`, since the other pages use its blocks and homes.

## Using an index on a page

A page can take an index from the Index Lab. **Order cycle links by this index**, above the lab's list of regions, opens
City access with it, by dissemination area or block. The scores travel in the link, one byte for each area, with
the index's name and the lab's address for its equation, so a shared link shows what its sender saw and leads back to the
equation. `src/lib/areaMeasures/areaScores.ts` packs and reads them; `AREA_SCORE_USES` there lists the pages the lab offers.

To add a page, give it a line in `AREA_SCORE_USES`, naming an area measures file that has its areas, and read the link with
`readAreaScores`. The scores are in the order of that file's codes, so they are lost if the areas change: the page then ignores
them. An area with no score has none on the page either. Let the reader choose whether high or low scores count, since
many indices score the best-served places highest.

## Rules

- **Never rename an id or a key, or reorder the measures.** Shared links hold them, and `w=` counts places.
  New measures go at the end of the last set. For an earlier set, that moves the sets after it, so start a new set
  instead.
- **Keep both levels from one source.** Dissemination areas are needed to compare with deprivation, which is
  not published by block. Work them out from the blocks in the builder, not in the lab.
- **Set `cap` on a measure that stops counting.** Its longest value then reads as "90+ min".
- **List `parts`** when a measure is made of others in its set, so an equation with both says it counts them twice.
- These are PGMaps' own figures. An index somebody else published stays in `publishedIndexMetrics.ts`, on the
  areas it was published for.
