import { useEffect, useState } from 'react'
import {
  citationIndex,
  sectionKey,
  sectionState,
  type Citing,
  type CoverageReview,
  type SectionState,
} from '@/lib/legal/coverage'
import { catalogueIdForUrl, catalogueSource, lawVersions } from '@/lib/legal/lawLibrary'
import { readsPastText } from '@/lib/legal/lawVersions'
import { defaults } from '@/lib/legal/library'
import { hasOrderText } from '@/lib/legal/sourceKinds'
import ground from '../../../packages/legal-rules/ground/instruments.json'

const reviewFiles = import.meta.glob<CoverageReview>('../../../packages/legal-rules/catalogue/section-review/*.json', {
  import: 'default',
})

export const isOrder = (id: string) => hasOrderText(catalogueSource(id)?.kind)
/** Statutes and regulations first, in the order a planner meets them, then the orders. */
const PRIORITY = ['bc.fppr', 'bc.frpa', 'bc.gar', 'bc.forest-act', 'bc.land-act', 'bc.range-act', 'bc.rppr', 'bc.ipma']

const SHORT: Record<string, string> = {
  'bc.fppr': 'FPPR',
  'bc.frpa': 'FRPA',
  'bc.gar': 'GAR',
  'bc.rppr': 'RPPR',
  'bc.ipma': 'IPMA',
  'bc.forest-act': 'Forest Act',
  'bc.land-act': 'Land Act',
  'bc.range-act': 'Range Act',
  'bc.water-sustainability-act': 'WSA',
  'bc.water-sustainability-regulation': 'WSR',
  'bc.wlppr': 'WLPPR',
  'bc.forestry-revitalization-act': 'Forestry Revitalization Act',
  'bc.mofr-act': 'MoFR Act',
  'bc.fsmf-act': 'FSMF Act',
  'bc.pmfl-regulation': 'PMFL Reg.',
  'bc.pmfl-council-regulation': 'PMFL Council Reg.',
  'bc.pmfl-council-matters-regulation': 'PMFL Council Matters',
  'bc.alc-act': 'ALC Act',
  'bc.alr-use-regulation': 'ALR Use Reg.',
  'bc.park-act': 'Park Act',
  'bc.elua': 'ELUA',
  'bc.ecological-reserve-act': 'Ecol. Reserve Act',
  'bc.mineral-tenure-act': 'Mineral Tenure Act',
  'bc.mines-act': 'Mines Act',
  'bc.pmfla': 'PMFL Act',
}

/** A tab's name for a source: its common abbreviation, else its title before the first comma. */
export function shortName(id: string): string {
  if (SHORT[id]) return SHORT[id]
  const title = catalogueSource(id)?.title ?? id
  const head = title.replace(/,.*$/, '')
  return head.length > 34 ? head.slice(0, 32) + '…' : head
}

export interface CoverageData {
  reviews: CoverageReview[]
  index: Map<string, Citing[]>
}

/** What the rules reach today: a dated release reads a past version of the law, so it is left out. */
function buildIndex() {
  const past = new Set(lawVersions.map((v) => v.url))
  const current = defaults.filter((p) => !readsPastText(p, past))
  return citationIndex(current, ground.instruments as never, catalogueIdForUrl, isOrder)
}

let loading: Promise<CoverageData> | null = null
/** The section-by-section review of every source, read once a session. */
export function loadCoverage(): Promise<CoverageData> {
  loading ??= Promise.all(Object.values(reviewFiles).map((load) => load())).then((all) => ({
    reviews: [...all].sort((a, b) => {
      const pa = PRIORITY.indexOf(a.source)
      const pb = PRIORITY.indexOf(b.source)
      if (pa >= 0 || pb >= 0) return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb)
      if (isOrder(a.source) !== isOrder(b.source)) return isOrder(a.source) ? 1 : -1
      return a.source.localeCompare(b.source)
    }),
    index: buildIndex(),
  }))
  return loading
}

export function useCoverage(enabled = true): CoverageData | null {
  const [data, setData] = useState<CoverageData | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void loadCoverage().then((d) => live && setData(d))
    return () => {
      live = false
    }
  }, [enabled])
  return data
}

export interface SourceCounts {
  source: string
  sections: number
  rule: number
  screen: number
  gap: number
  high: number
  other: number
}

/** Each source's sections by state: gaps are the high and medium ones; the low ones count as other. */
export function sourceCounts(data: CoverageData, review: CoverageReview): SourceCounts {
  const c = { source: review.source, sections: review.sections.length, rule: 0, screen: 0, gap: 0, high: 0, other: 0 }
  for (const entry of review.sections) {
    const s: SectionState = sectionState(data.index.get(sectionKey(review.source, entry.n)), entry)
    if (s === 'rule') c.rule++
    else if (s === 'screen') c.screen++
    else if (s === 'gap-high') {
      c.gap++
      c.high++
    } else if (s === 'gap-medium') c.gap++
    else c.other++
  }
  return c
}
