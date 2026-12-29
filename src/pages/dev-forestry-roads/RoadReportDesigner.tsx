import { useMemo } from 'react'
import { PlanningReportDesigner } from '@/components/report-designer/PlanningReportDesigner'
import { documentTitle } from '@/lib/documentTitle'
import type { IssueStamp } from './projectIssue'
import { roadReportContext, roadReportData, transportReportData } from './roadReportData'
import { TransportEditor } from './TransportEditor'
import { evaluateTransport, type TransportPlan } from './transportPlan'
import type { Alignment, RoadAnalysis, RoadProject } from './types'

export interface RoadDesignerInput {
  project: RoadProject
  alignment: Alignment
  analysis: RoadAnalysis
  analyses: ReadonlyMap<string, RoadAnalysis>
  onStation: (chainage: number) => void
  onPlan: (next: TransportPlan | undefined) => void
}

/** An unfinished schedule never supplies stale data or prevents work on engineering reports. */
export default function RoadReportDesigner({
  project,
  alignment,
  analysis,
  analyses,
  stamp,
  onStation,
  onPlan,
}: RoadDesignerInput & { stamp: IssueStamp }) {
  const { datasets, error } = useMemo(() => {
    const base = roadReportData(project, alignment, analysis)
    const plan = project.transportPlan
    if (!plan) return { datasets: base }
    try {
      const transport = transportReportData(evaluateTransport(project, analyses, plan), plan.currency)
      return { datasets: [...base, ...transport] }
    } catch (e) {
      return { datasets: base, error: e instanceof Error ? e.message : 'Check transport inputs.' }
    }
  }, [project, alignment, analysis, analyses])
  return (
    <PlanningReportDesigner
      datasets={datasets}
      storageKey="pgmaps-road-report-presets"
      title={documentTitle(project.issue?.title, project.name)}
      context={roadReportContext(project, alignment, analysis, stamp)}
      canInspect={(id) => id === 'road-stations'}
      onInspect={(id, row) => {
        if (id === 'road-stations' && typeof row.Chainage === 'number') onStation(row.Chainage)
      }}
      settings={
        <TransportEditor
          project={project}
          firstRoad={alignment.id}
          year={Number(stamp.date.slice(0, 4))}
          error={error}
          onPlan={onPlan}
        />
      }
    />
  )
}
