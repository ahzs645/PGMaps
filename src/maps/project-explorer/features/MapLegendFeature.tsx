import { researchLegend } from '../adapters/researchMap'
import { Layers } from 'lucide-react'

import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'

import type { ExplorerFeature } from './featureTypes'

export function MapLegendFeature({
  config,
  feature,
  counts,
}: {
  config: ProjectMapExplorerWorkspaceDef
  feature: ExplorerFeature<'map-legend'>
  counts: Array<[string, number]>
}) {
  return (
    <MapLegendPanel
      title={feature.title}
      description={feature.description}
      icon={<Layers className="size-3.5" />}
      collapsible
      defaultCollapsed="mobile"
      width="sm"
      contentClassName="space-y-1"
    >
      {researchLegend(config.data.categories, counts).map((type) => (
        <LegendItem key={type.id} color={type.color} label={type.label} value={type.detail} />
      ))}
    </MapLegendPanel>
  )
}
