import { useMemo } from 'react'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { inks, editions } from './layerModel'
import type { LayerState } from './Layers'

const color = (base: string) => ['match', ['get', 'status'], 'Proposed', '#9333ea', 'Conflict', '#be123c', base]
const tip = (p: Record<string, unknown>) =>
  mapTooltipHtml({
    title: String(p.channel) + ' · ' + p.status,
    subtitle: String(p.method) + ' · ' + p.date,
    footer: 'Planning only · Check signs',
  })
type Props = { state: LayerState; inspect: (id: string) => void }
export function Overlays({ state, inspect }: Props) {
  const { visible, layers, picked } = state
  const { zone, road } = useMemo(
    () => ({
      zone: { type: 'FeatureCollection' as const, features: layers.zone },
      road: { type: 'FeatureCollection' as const, features: layers.road },
    }),
    [layers.zone, layers.road],
  )
  const onFeatureClick = (id: string | number) => inspect(String(id))
  return (
    <>
      {zone.features.length > 0 && (
        <MapFillLayer
          data={zone}
          sourceKey="radio-zone"
          layerOrder={1.2}
          pickPriority={1}
          fillColor={color(inks.zone)}
          fillOpacity={0.26}
          lineColor={color(inks.zone)}
          lineWidth={1.3}
          visible={visible.zone}
          hoverHtml={tip}
          onFeatureClick={onFeatureClick}
          selectedId={picked}
        />
      )}
      {road.features.length > 0 && (
        <MapLineLayer
          data={road}
          sourceKey="radio-road"
          layerOrder={1.6}
          pickPriority={1.5}
          color={color(inks.road)}
          width={3}
          visible={visible.road}
          hoverHtml={tip}
          onFeatureClick={onFeatureClick}
          selectedId={picked}
        />
      )}
      {(['km', 'history', 'field', 'sign'] as const).map(
        (id, i) =>
          visible[id] && (
            <MapCircleLayer
              key={id}
              sourceKey={'radio-' + id}
              layerOrder={5 + i}
              pickPriority={5 + i}
              data={layers.points[id]}
              color={inks[id]}
              radius={id === 'sign' ? 6 : 7}
              strokeWidth={1.3}
              selectedId={picked}
              onFeatureClick={onFeatureClick}
              hoverHtml={(p) => {
                if (id === 'history') {
                  const r = layers.history.find((v) => v.id === p.id)
                  return r
                    ? mapTooltipHtml({
                        title: r.name,
                        subtitle: r.channel + ' · ' + editions[state.edition],
                        footer: 'Printed label · Compare editions',
                      })
                    : null
                }
                return mapTooltipHtml({
                  title: String(p.name),
                  subtitle: String(p.subtitle),
                  footer: id === 'km' ? '© OpenStreetMap contributors' : 'Personal observation · Unverified',
                })
              }}
            />
          ),
      )}
    </>
  )
}
