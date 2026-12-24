import { X } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import type { ClosedArea } from './campusRules'
import { areaColour, areaLines, areaMiddle, areaWords, hatchLines } from './closedAreaView'
import { belowToolbar } from './mobileToolbar'

/** Metres to a degree here. Only for the distance between the slanted lines. */
const NORTH = 111_320

/** Areas blocked off outdoors, lying on the ground. Those on a floor are drawn with it (`floorOverlay.ts`). */
export function OutdoorAreas({ areas, onArea }: { areas: readonly ClosedArea[]; onArea: (id: string) => void }) {
  const outdoors = useMemo(() => areas.filter((a) => a.floor === 'outdoors'), [areas])
  const data = useMemo(() => {
    const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features,
    })
    const east = NORTH * Math.cos(((outdoors[0]?.ring[0][1] ?? 0) * Math.PI) / 180)
    return {
      fills: collection(
        outdoors.map((area) => ({
          type: 'Feature',
          properties: { id: area.id, colour: areaColour(area) },
          geometry: { type: 'Polygon', coordinates: [[...area.ring, area.ring[0]]] },
        })),
      ),
      lines: collection(
        outdoors.map((area) => ({
          type: 'Feature',
          properties: { colour: areaColour(area) },
          geometry: {
            type: 'MultiLineString',
            coordinates: hatchLines(
              area.ring.map(([x, y]) => [x * east, y * NORTH]),
              1.2,
            ).map((line) => line.map(([x, y]) => [x / east, y / NORTH])),
          },
        })),
      ),
    }
  }, [outdoors])
  if (!outdoors.length) return null
  return (
    <>
      <MapFillLayer
        data={data.fills}
        layerOrder={26}
        fillColor={['get', 'colour']}
        fillOpacity={0.18}
        lineColor={['get', 'colour']}
        lineWidth={2}
        onFeatureClick={(id) => onArea(id)}
      />
      <MapLineLayer
        data={data.lines}
        layerOrder={27}
        color={['get', 'colour']}
        width={1.5}
        opacity={0.8}
        interactive={false}
      />
      {outdoors.map((area) => {
        const [longitude, latitude] = areaMiddle(area.ring)
        return (
          <MapMarker key={area.id} longitude={longitude} latitude={latitude}>
            <MarkerContent>
              <Button
                size="xs"
                className="border border-white text-white shadow"
                style={{ background: areaColour(area) }}
                onClick={() => onArea(area.id)}
              >
                {areaWords(area)} · {area.name}
              </Button>
            </MarkerContent>
          </MapMarker>
        )
      })}
    </>
  )
}

/** The area that was tapped: why it is blocked off, and until when. */
export const AreaCard = ({ area, onClose }: { area: ClosedArea; onClose: () => void }) => (
  <PlaceCard state={areaWords(area)} title={area.name} lines={areaLines(area)} onClose={onClose} />
)

/** What was tapped, how it is now and why. Beside a trip's cards, or over them on a phone. */
export function PlaceCard({
  state,
  title,
  lines,
  onClose,
}: {
  state: string
  title: string
  lines: readonly string[]
  onClose: () => void
}) {
  return (
    <div
      role="status"
      data-map-chrome
      style={belowToolbar}
      className="absolute inset-x-3 top-16 z-40 rounded-lg border bg-background p-3 text-sm shadow-lg md:left-auto md:w-72"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-muted-foreground">{state}</div>
          <div className="font-semibold">{title}</div>
        </div>
        <Button size="icon-xs" variant="ghost" aria-label={'Close ' + title} onClick={onClose}>
          <X />
        </Button>
      </div>
      {lines.map((line) => (
        <p key={line} className="mt-1 text-xs leading-5 text-muted-foreground">
          {line}
        </p>
      ))}
    </div>
  )
}
