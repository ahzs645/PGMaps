# Area measures: a page's figures in the labs

Some pages work out a figure for every census area, like the minutes to a clinic. Area measures are one
form for those figures, so the labs can read any of them. In the Index Lab they take a weight in an
equation, in the Density Lab they map on their own, and in the Correlation Lab they compare with
anything else. [City access](city-access.md) is the first page to use them.

## How it fits together

| Part                                                  | Where                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| The form, and reading and averaging it                | `src/lib/areaMeasures/areaMeasures.ts`                                    |
| Which pages have measures                             | `src/lib/areaMeasures/sets.ts`                                            |
| What a page's measures are: names, units, which way is better | a set beside the page's own code, like `src/lib/cityAccess/areaMeasureSet.ts` |
| The values                                            | a file under `public/data/`, written by the page's builder                |
| The labs' side, which names no page                   | `constants/areaMeasureMetrics.ts`, `lib/areaMeasureRows.ts` and `hooks/useAreaMeasures.ts` in `src/maps/scorebuilder` |

The set and the file are apart because the labs need every measure's name before any data has loaded.

## Adding a page

1. Write an `AreaMeasureSet`: an id, the levels it has values for, its files and its measures. Say in
   `caveat` what is assumed, and in `requirement` where the values are.
2. Have the page's builder write an `AreaMeasureFile`: for each level, the area codes and one list of values
   for each measure. Give `null` where there is nothing to measure, never 0. `weightedMeans` averages small
   areas into larger ones by their people.
3. Add the set to the end of `AREA_MEASURE_SETS`.
4. Copy `src/lib/cityAccess/areaMeasures.test.ts`, which checks that the file holds what the set lists.
5. On the page, link to a measure with `compareInLabHref`.

Nothing in the labs changes. A starting recipe that uses the measures goes in `constants/presets.ts` with its
entry in `lib/indexCatalogue.ts`.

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
