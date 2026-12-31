import { ON_OFF, partPrints, type ContentsPart } from '@/lib/documentContents/contents'
import type { SectionReview } from '@/lib/drillholes/drawings'
import type { ReportData } from '@/lib/drillholes/reportData'
import type { PlateOptions } from '@/lib/drillholes/plate'
import type { Sheet } from '@/lib/drillholes/sheets'
import type { ReportChart } from './charts'

export interface ReportSelection {
  data: ReportData
  title: string
  made: string | null
  charts: ReportChart[]
  sheet?: Sheet
  /** Full set of reference sheets, independent of which sheet is selected in the narrative. */
  atlas?: Sheet[]
  /** One plan with its linked sections, or the calculated plan and current projection. */
  series?: Sheet[]
  projection?: SectionReview
  format?: PlateOptions['format']
  labels: boolean
  grid: boolean
  include: Record<string, string>
}

export function reportParts({ data: d, charts, sheet, include }: ReportSelection): ContentsPart[] {
  const parts: ContentsPart[] = [
    {
      key: 'overview',
      label: 'Overview and sources',
      state: 'on',
      locked: 'Always included',
      detail: `${d.holes.length} holes`,
    },
    {
      key: 'sheet',
      label: sheet?.title ?? 'Map or section',
      state: 'on',
      unavailable: sheet ? undefined : 'No drawing available',
      detail: sheet?.source ? `PDF p. ${sheet.source.split('=').at(-1)}` : 'From collars',
    },
    ...charts.map(({ key, label, caption }) => ({ key, label, state: 'on', help: caption })),
    {
      key: 'highlights',
      label: 'Reported gold intersections',
      state: 'on',
      unavailable: d.printed.length ? undefined : 'Requires gold and printed intervals',
      detail: d.printed.length ? `${d.gold.length} recalculated` : undefined,
    },
    {
      key: 'readings',
      label: 'Highest detection per hole',
      state: 'on',
      unavailable: d.measured > d.censored ? undefined : 'No detections',
    },
    {
      key: 'checks',
      label: 'Record checks',
      state: 'on',
      unavailable: d.warnings.length ? undefined : 'No additional notes',
      detail: d.warnings.length ? String(d.warnings.length) : undefined,
    },
  ]
  return parts.map((p) => ({ ...p, state: p.locked ? 'on' : p.unavailable ? 'off' : (include[p.key] ?? p.state) }))
}

export function chosenParts(selection: ReportSelection) {
  return new Set(
    reportParts(selection)
      .filter((p) => partPrints(p, ON_OFF))
      .map((p) => p.key),
  )
}
