import { useMemo } from 'react'
import type { KeyItem } from '@/components/ui/map-key'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { Study } from '@/lib/goldflow/study'
import { pointFeatures } from './look'

const KINDS = {
  stones: { label: 'Stones described', color: '#0891b2' },
  flow: { label: 'Flow read with a meter', color: '#1e3a8a' },
} as const
const HOLLOW = '#ffffff'

/** What the marks mean, for the map's legend. Only what this study has. */
export function evidenceKey({ evidence }: Study): KeyItem[] {
  return [
    ...(['stones', 'flow'] as const)
      .filter((kind) => evidence.some((each) => each.kind === kind))
      .map((kind) => ({ ...KINDS[kind], shape: 'dot' as const })),
  ]
}

/** What people saw or measured at the creek. A place that is a guess is drawn hollow. */
export function EvidenceLayer({ study, radius = 5 }: { study: Study; radius?: number }) {
  const { evidence, toLonLat } = study
  const data = useMemo(
    () =>
      pointFeatures(
        evidence.map(({ x, y, id, kind, sure }) => ({
          place: toLonLat(x, y),
          properties: { id, color: KINDS[kind].color, fill: sure ? KINDS[kind].color : HOLLOW },
        })),
      ),
    [evidence, toLonLat],
  )
  if (!evidence.length) return null
  return (
    <MapCircleLayer
      data={data}
      color={['get', 'fill']}
      strokeColor={['get', 'color']}
      strokeWidth={radius / 2}
      radius={radius}
      layerOrder={6}
      pickPriority={2}
      hoverHtml={({ id }) => {
        const found = evidence.find((each) => each.id === id)
        return found
          ? mapTooltipHtml({
              title: found.title,
              rows: [
                ['Date', found.date || 'Not given'],
                ...found.rows,
                ['Place', found.place],
                ['Source', found.source],
              ],
            })
          : ''
      }}
    />
  )
}
