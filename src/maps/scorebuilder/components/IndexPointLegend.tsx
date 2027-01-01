import { LegendSections } from '@/components/ui/legend-sections'
import { foodRiskLegend, type FoodRiskPoints } from '../lib/foodRiskPoints'
import { monitorLegend } from '../lib/indexMonitors'

export function IndexPointLegend({
  counts,
  monitors,
}: {
  counts?: FoodRiskPoints['counts'] | null
  monitors: boolean
}) {
  if (!counts && !monitors) return null
  return (
    <div className="mt-2 space-y-2 border-t border-border pt-2">
      <LegendSections sections={[...(counts ? [foodRiskLegend(counts)] : []), ...(monitors ? [monitorLegend] : [])]} />
    </div>
  )
}
