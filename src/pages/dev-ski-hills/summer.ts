/**
 * A hill in summer (`docs/ski-hills.md`, Summer): the same ground, boundary, lifts and names, with the walking and bike
 * trails of `scripts/ski-hills/build_summer.py` in place of the ski runs. Everything that draws, lists or measures a run
 * then does the same for a trail, and what is only true in winter is left out here. DOM-free.
 */
import type { SkiHill, SkiRun, TrailUse } from './skiHill'

export interface SummerFile {
  id: string
  osmDate: string
  trails: Array<SkiRun & { use: TrailUse | null; oneWay: boolean }>
  /** The trails near each lift's top. */
  liftTops: Record<string, string[]>
}

/** What a resort's own page says of its lifts in summer (`summer` in `scripts/ski-hills/hills.json`). */
export interface SummerLifts {
  year: number
  lifts: readonly string[]
  source: string
  read: string
}

export function summerHill(
  hill: SkiHill,
  { trails, liftTops, osmDate }: SummerFile,
  open: SummerLifts | null,
): SkiHill {
  return {
    ...hill,
    season: 'summer',
    osmDate,
    summerLifts: open,
    runs: trails,
    lifts: hill.lifts.map((lift) => ({
      ...lift,
      runs: liftTops[lift.id] ?? [],
      summer: open?.lifts.includes(lift.id) ?? false,
    })),
    areas: [],
    nordic: undefined,
    floodlights: undefined,
  }
}
