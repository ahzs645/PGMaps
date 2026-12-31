/**
 * The trains, subways, trams and buses of wherever the map is, over any map (docs/openstreetmap-live.md): the lines in
 * their own colours and the stations with their names. The page puts `actions` and `status` in its `MapTableToolbar`
 * and `layers` inside its `Map`. They draw under every layer that has a place in the drawing order.
 */
import type { Map as MapInstance } from 'maplibre-gl'
import { BusFront, TrainFront, type LucideIcon } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { MapCircleLayer, MapLineLayer, MapSymbolLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { transitFeatures, type TransitCell, type TransitKind } from '@/lib/osm/transit'
import { cellsOf, useOsmSquares, type SquaresStatus } from '@/lib/osm/web/useOsmSquares'

const KEY = 'pgmaps-transit-overlay'
const KINDS: { id: TransitKind; label: string; lines: string; title: string; icon: LucideIcon }[] = [
  {
    id: 'rail',
    label: 'Transit',
    lines: 'Trains, subways and trams',
    title: 'Every train, subway and tram line here',
    icon: TrainFront,
  },
  { id: 'bus', label: 'Buses', lines: 'Bus lines', title: 'Every bus line here', icon: BusFront },
]
/** Lines without a colour of their own. */
const PLAIN = { rail: '#64748b', bus: '#0f766e' }
const FONT = ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular']

const byZoom = (...stops: [zoom: number, value: unknown][]) => ['interpolate', ['linear'], ['zoom'], ...stops.flat()]
const WIDTH: [number, number][] = [
  [9, 1],
  [12, 2],
  [15, 3.5],
  [18, 6],
]
const width = (more = 0) => byZoom(...WIDTH.map(([zoom, wide]): [number, number] => [zoom, wide + more]))
/** Lines that share a track lie side by side. */
const SIDE = byZoom(...WIDTH.map(([zoom, wide]): [number, unknown] => [zoom, ['*', ['get', 'side'], wide]]))

function kept(): TransitKind[] {
  try {
    const on = (localStorage.getItem(KEY) ?? '').split(',')
    return KINDS.flatMap(({ id }) => (on.includes(id) ? [id] : []))
  } catch {
    return []
  }
}

const wordsFor = (status: SquaresStatus) =>
  status === 'reading' || status === 'fetching'
    ? 'Loading lines…'
    : typeof status === 'object'
      ? `Zoom in to load ${status.closer === 'bus' ? 'buses' : 'a city’s lines'}`
      : null

export function useTransitOverlay(map: MapInstance | null) {
  const [on, setOn] = useState(kept)
  const { cells, status, get } = useOsmSquares(map, on)
  const rail = useMemo(() => transitFeatures(cellsOf<TransitCell>(cells, 'rail')), [cells])
  const bus = useMemo(() => transitFeatures(cellsOf<TransitCell>(cells, 'bus')), [cells])
  const dark = useTheme().resolvedTheme === 'dark'
  const paper = dark ? '#0f172a' : '#ffffff'

  const actions = KINDS.map(
    ({ id, label, title, icon }): ToolbarAction => ({
      id: `transit-${id}`,
      label,
      title,
      icon,
      pressed: on.includes(id),
      onSelect: () => {
        const next = KINDS.flatMap(({ id: kind }) => ((kind === id) !== on.includes(kind) ? [kind] : []))
        setOn(next)
        try {
          localStorage.setItem(KEY, next.join())
        } catch {
          // Storage refused: it holds until the page closes.
        }
      },
    }),
  )

  /** For a legend: the kinds that are on the map, with some of their colours. */
  const drawn = useMemo(
    () =>
      KINDS.flatMap(({ id, lines: label }) => {
        const { features } = (id === 'rail' ? rail : bus).lines
        if (!on.includes(id) || !features.length) return []
        const colours = [...new Set(features.map(({ properties }) => String(properties?.colour || PLAIN[id])))]
        return [{ id, label, colours: colours.slice(0, 5) }]
      }),
    [on, rail, bus],
  )

  const words = wordsFor(status)
  const note = !on.length ? undefined : status === 'error' || status === 'missing' ? (
    <Button
      size="sm"
      variant="outline"
      className="pointer-events-auto"
      title="Fetched once from OpenStreetMap, then kept in this browser"
      onClick={get}
    >
      {status === 'error' ? 'Lines did not load. Try again' : 'Get the lines of this area'}
    </Button>
  ) : (
    words && (
      <span className="rounded-md bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow-sm">{words}</span>
    )
  )

  const layers = (['bus', 'rail'] as const).map((kind, n) => {
    const { lines, stations } = kind === 'rail' ? rail : bus
    if (!lines.features.length) return null
    const shared = { visible: on.includes(kind), interactive: false, sourceKey: `transit-${kind}` } as const
    const places = { data: stations, sourceKey: 'transit-stations', visible: shared.visible, minZoom: 11 } as const
    return (
      <Fragment key={kind}>
        <MapLineLayer
          {...shared}
          data={lines}
          layerOrder={-20 + n * 4}
          color={paper}
          width={width(2)}
          offset={SIDE}
          opacity={0.7}
        />
        <MapLineLayer
          {...shared}
          data={lines}
          layerOrder={-19 + n * 4}
          color={['to-color', ['get', 'colour'], PLAIN[kind]]}
          width={width()}
          offset={SIDE}
          opacity={0.85}
        />
        <MapLineLayer
          {...shared}
          interactive
          data={lines}
          layerOrder={-18 + n * 4}
          pickPriority={-1}
          color="#000000"
          width={12}
          opacity={0}
          hoverHtml={({ title }) => mapTooltipHtml({ title: String(title) })}
        />
        {kind === 'rail' && (
          <>
            <MapCircleLayer
              {...places}
              layerOrder={-13}
              color={paper}
              radius={byZoom([11, 1.5], [14, 4], [17, 6])}
              strokeColor={dark ? '#e2e8f0' : '#334155'}
              strokeWidth={byZoom([11, 0.75], [14, 1.5])}
              opacity={1}
            />
            <MapSymbolLayer
              {...places}
              minZoom={12.5}
              layerOrder={-12}
              text={['get', 'name']}
              font={FONT}
              textSize={11}
              textColor={dark ? '#e2e8f0' : '#334155'}
              haloColor={paper}
              haloWidth={1.5}
              textVariableAnchor={['left', 'right', 'top', 'bottom']}
              textRadialOffset={0.7}
            />
          </>
        )}
      </Fragment>
    )
  })
  return { actions, status: note, layers, drawn }
}
