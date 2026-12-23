import { describe, expect, it } from 'vitest'
import type { BcerWellDetail } from '@/lib/bcer/types'
import { RECORD_LAYOUTS, RECORD_SECTIONS, recordColumns, type RecordSection } from './recordWorkspace'
import type { BcerNav } from './nav'
import { overviewViews } from './wellRecord/overviewViews'
import { peerFigures, peerViews } from './wellRecord/peerViews'
import { productionViews } from './wellRecord/productionViews'
import { gasViews, sourceViews } from './wellRecord/sourceViews'

const well = {
  overview: { waNum: 42, gasProd3Yr: 0, gasProd5Yr: 0 },
  activityLocations: [],
  productionSeries: [],
  calendarYearSeries: [],
  fiscalYearSeries: [],
  fracSummary: [],
  fracDescriptions: [],
  gasAnalysis: [],
  recentGasAnalysis: [],
  directionalSurvey: [],
  drillingEvents: [],
  casings: [],
  payZones: [],
  abandonment: [],
} as unknown as BcerWellDetail

function viewsOf(section: RecordSection) {
  switch (section) {
    case 'overview':
      return overviewViews(well, 'km3')
    case 'production':
      return productionViews(well, 'km3')
    case 'analytics':
      return peerViews(well, peerFigures(well, []), {} as BcerNav)
    case 'gas':
      return gasViews(well)
    default:
      return sourceViews(section, well)
  }
}

describe('BCER well record workspace', () => {
  it.each(RECORD_SECTIONS.map((section) => section.value))(
    'offers every %s panel once in each arrangement',
    (section) => {
      const views = Object.keys(viewsOf(section)).sort()
      for (const arrangement of Object.values(RECORD_LAYOUTS[section])) {
        const offered = arrangement.flat().flatMap((pane: { views: readonly string[] }) => [...pane.views])
        expect([...offered].sort()).toEqual(views)
        const ids = recordColumns(section, arrangement).flatMap((column) => column.panes.map((pane) => pane.id))
        expect(new Set(ids).size).toBe(ids.length)
      }
    },
  )
})
