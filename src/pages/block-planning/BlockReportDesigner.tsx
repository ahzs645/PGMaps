import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { wholeUnit } from './targetReading'
import { hectaresFigure, targetFigure, trendFigure } from './trendFigure'
import { useMemo } from 'react'
import { PlanningReportDesigner } from '@/components/report-designer/PlanningReportDesigner'
import { documentTitle } from '@/lib/documentTitle'
import { SUMMARY_HEADING } from './exports'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import type { PatchMethods } from './patchMethods/usePatchMethods'
import { planningReportData } from './reportData'

export default function BlockReportDesigner({
  plan,
  result,
  methods,
  onShow,
}: {
  plan: Plan
  result?: PlanAnalysis
  methods?: PatchMethods
  onShow?: (schedule: string, year: number) => void
}) {
  const datasets = useMemo(() => planningReportData(plan, result, methods), [plan, result, methods])
  const { district, ndu, source, snapshotDate, unit, patchExtent } = plan.area
  return (
    <>
      {result?.runs.length && !wholeUnit(plan) ? (
        <AnalysisFigureButton label="Young forest by patch size" build={() => hectaresFigure(plan, result)} />
      ) : null}
      {result?.runs.length && wholeUnit(plan) ? (
        <div className="flex flex-wrap gap-2">
          <AnalysisFigureButton label="Over or under target" build={() => targetFigure(plan, result)} />
          <AnalysisFigureButton label="Patch trends · overall" build={() => trendFigure(plan, result, 'overall')} />
          <AnalysisFigureButton
            label="Patch trends · four classes"
            build={() => trendFigure(plan, result, 'classes')}
          />
        </div>
      ) : null}
      <PlanningReportDesigner
        datasets={datasets}
        title={documentTitle(plan.title, SUMMARY_HEADING)}
        context={[
          district,
          ndu,
          unit ? (patchExtent === 'clipped' ? 'Clipped at boundary' : 'Whole patches') : 'No reporting boundary',
          snapshotDate,
          source,
        ]
          .filter(Boolean)
          .join(' · ')}
        storageKey="pgmaps-block-report-presets"
        canInspect={(id) => !!onShow && (id === 'schedules' || id === 'classes' || id === 'standGrowth')}
        onInspect={(_, row) => {
          if (typeof row.ScheduleId === 'string' && typeof row.Year === 'number') onShow?.(row.ScheduleId, row.Year)
        }}
      />
    </>
  )
}
