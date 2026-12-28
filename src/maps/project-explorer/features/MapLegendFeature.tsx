import { researchLegend } from '../adapters/researchMap'
import { Layers } from 'lucide-react'

import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'

import type { ExplorerFeature } from './featureTypes'
import type { LineOverlayState } from './LineOverlaysFeature'

export function MapLegendFeature({
  config,
  feature,
  counts,
  lines,
}: {
  config: ProjectMapExplorerWorkspaceDef
  feature: ExplorerFeature<'map-legend'>
  counts: Array<[string, number]>
  lines: LineOverlayState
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
      {lines.layers.length > 0 && (
        <div className="space-y-1 border-t pt-1">
          {lines.layers.map((layer) => (
            <LegendItem
              key={layer.id}
              color={layer.color}
              swatchShape="line"
              label={layer.label}
              active={lines.visible(layer)}
              onClick={() => lines.toggle(layer)}
              value={lines.errors[layer.id] ? 'Error' : lines.visible(layer) ? 'On' : 'Off'}
            />
          ))}
        </div>
      )}
    </MapLegendPanel>
  )
}
