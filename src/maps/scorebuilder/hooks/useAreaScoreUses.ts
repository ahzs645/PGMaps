import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AreaMeasureFile } from '@/lib/areaMeasures/areaMeasures'
import { AREA_SCORE_USES, areaScoreHref, type AreaScoreUse } from '@/lib/areaMeasures/areaScores'
import { withBase } from '@/lib/dataUrl'
import { fetchJson } from '@/lib/fetchJson'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import type { ScoredBoundaryRegion } from '../types'

type Options = {
  title: string
  regions: ScoredBoundaryRegion[]
  boundarySource: BoundarySource
  regionLevel: RegionLevel
  /** The lab's address for the equation as it is now, without the question mark. */
  labQuery: () => Promise<string>
  onError: (message: string) => void
}

/** What a reader can do with the index on another page. None unless it is scored by census area. */
export function useAreaScoreUses({ title, regions, boundarySource, regionLevel, labQuery, onError }: Options) {
  const navigate = useNavigate()
  return useMemo(() => {
    const level = regionLevel
    if (boundarySource !== 'census' || (level !== 'da' && level !== 'db') || !regions.length) return []
    const open = async (use: AreaScoreUse) => {
      try {
        const { levels } = (await fetchJson(withBase(use.areas))) as AreaMeasureFile
        const scores = new Map(regions.map(({ region, score }) => [region.code, score]))
        void navigate(
          areaScoreHref(use, {
            title,
            level,
            scores: levels[level]!.codes.map((code) => scores.get(code) ?? null),
            low: false,
            lab: await labQuery(),
          }),
        )
      } catch {
        onError('The other page’s areas could not be loaded. Try again.')
      }
    }
    return AREA_SCORE_USES.map((use) => ({ id: use.id, label: use.label, onSelect: () => void open(use) }))
  }, [boundarySource, labQuery, navigate, onError, regionLevel, regions, title])
}
