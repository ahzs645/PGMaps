/**
 * Every line of the trip in one source: rides in the colour of their line, walks dotted. They thicken as the map comes
 * closer, so a line stays easy to follow along its street, and what a list points at only changes their paint.
 */
import { useMemo } from 'react'
import { MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { Line } from './mapContent'
import { usePicked, usePointed } from './Pointing'
import { isMarked } from './marks'

const WALKS = ['get', 'walk'] as const
const RIDES = ['!', WALKS] as const
const DOTS = [0.1, 1.8]
/** Wide enough for a finger, and drawn with nothing. */
const REACH = 18

/** A width by zoom, `more` times as wide where the line is lit. */
const widths = (stops: [zoom: number, width: number][], lit: unknown, more = 1.7) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops.flatMap(([zoom, width]) => [zoom, ['case', lit, width * more, width]]),
]
const RIDE: [number, number][] = [
  [5, 2.5],
  [11, 4],
  [15, 6],
  [18, 10],
]
const WALK: [number, number][] = [
  [11, 2.5],
  [15, 4],
  [18, 7],
]
/** To the right of the way it goes, for rides that share a track in both directions. */
const BESIDE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...RIDE.flatMap(([zoom, width]) => [zoom, ['case', ['get', 'beside'], width * 0.8, 0]]),
]
const EDGE = RIDE.map(([zoom, width]): [number, number] => [zoom, width + 3])

export function TripLines({
  lines,
  faint,
  onLine,
}: {
  lines: Line[]
  /** They are only a backdrop to the options. */
  faint: boolean
  onLine: (line: Line) => void
}) {
  const picked = usePicked()?.mark
  const pointed = usePointed()
  const data = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: lines.map(({ id, coordinates, colour, walk, faint: back, beside, title, words }) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: { id, colour, walk: !!walk, back: !!back, beside: !!beside, title, words },
      })),
    }),
    [lines],
  )
  const { lit, opacity, edge } = useMemo(() => {
    const of = (mark: Parameters<typeof isMarked>[0]) =>
      lines.filter((line) => isMarked(mark, line)).map(({ id }) => id)
    const chosen = of(picked)
    const bright = [...chosen, ...of(pointed)]
    const lit = ['in', ['get', 'id'], ['literal', bright]]
    // With one stretch picked, the others step back.
    const rest = chosen.length || faint ? 0.3 : ['case', ['get', 'back'], 0.35, 0.9]
    return {
      lit,
      opacity: ['case', lit, 1, rest],
      edge: ['case', lit, 0.95, faint || chosen.length ? 0 : ['case', ['get', 'back'], 0, 0.6]],
    }
  }, [lines, picked, pointed, faint])
  const shared = { data, sourceKey: 'trip-lines', sourceTolerance: 0.2, interactive: false } as const
  return (
    <>
      <MapLineLayer
        {...shared}
        layerOrder={0}
        filter={RIDES}
        color="#ffffff"
        width={widths(EDGE, lit, 1.5)}
        offset={BESIDE}
        opacity={edge}
      />
      <MapLineLayer
        {...shared}
        layerOrder={1}
        filter={WALKS}
        color={['get', 'colour']}
        width={widths(WALK, lit)}
        opacity={opacity}
        dashArray={DOTS}
      />
      <MapLineLayer
        {...shared}
        layerOrder={2}
        filter={RIDES}
        color={['get', 'colour']}
        width={widths(RIDE, lit)}
        offset={BESIDE}
        opacity={opacity}
      />
      <MapLineLayer
        {...shared}
        interactive
        layerOrder={3}
        color="#000000"
        width={REACH}
        opacity={0}
        hoverHtml={({ title, words }) =>
          mapTooltipHtml({ title: String(title), subtitle: words ? String(words) : undefined })
        }
        onFeatureClick={(id) => {
          const line = lines.find((item) => item.id === id)
          if (line) onLine(line)
        }}
      />
    </>
  )
}
