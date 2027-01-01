import { getScorePaletteOutputColor, type ScorePaletteProfile } from '../constants'
import type { ScoreMethodSettings } from '../types'
import type { ScoreSpread } from './scoreSummaries'

/** Both map renderers stretch only continuous relative palettes, using visible scores. */
export function scoreScale(
  profile: ScorePaletteProfile,
  { visualOutput, mapColorScale }: Pick<ScoreMethodSettings, 'visualOutput' | 'mapColorScale'>,
  spread: ScoreSpread,
) {
  const binned = visualOutput === 'binned'
  const relative = !binned && mapColorScale === 'relative' && spread.max > spread.min
  const min = relative ? spread.min : 0
  const max = relative ? spread.max : 100
  return {
    min,
    max,
    binned,
    color: (score: number) =>
      getScorePaletteOutputColor(relative ? ((score - min) / (max - min)) * 100 : score, profile, visualOutput),
  }
}
