import { useEffect, useMemo } from 'react'
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { useMap } from '@/components/ui/map'
import { ExternalLink } from '@/components/ui/text-button'
import {
  FIRST_YEAR,
  historySteps,
  LAST_YEAR,
  openedIn,
  openings,
  PLANNED,
  risingOutlines,
  type CampusHistory,
  type Opening,
} from './campusHistory'
import { historyGround } from './campusHistoryGround'
import { historyColours } from './historyColours'
import type { HistoryRead } from './state/history'

/** The years along the bottom of the map. Closing it goes back to the campus of today. */
export function HistoryTimeline({
  history,
  year,
  onYear,
  onClose,
}: {
  history: CampusHistory
  year: number
  onYear: (year: number) => void
  onClose: () => void
}) {
  const values = useMemo(() => openings(history), [history])
  const opened = openedIn(history, year)
  return (
    <section aria-label="Campus through the years" className="contents" data-testid="campus-years">
      <MapTimeline
        label="Year"
        buckets={historySteps}
        value={year - FIRST_YEAR}
        onValueChange={(index) => onYear(FIRST_YEAR + index)}
        granularity="year"
        values={values}
        valueLabel="opened"
        summary={
          year === PLANNED ? 'Proposed to 2040' : opened.length ? opened.map(({ name }) => name).join(', ') : undefined
        }
        onClose={onClose}
      />
    </section>
  )
}

function Entries({ items }: { items: readonly Pick<Opening, 'id' | 'name' | 'note' | 'source'>[] }) {
  return (
    <ul className="space-y-2 text-sm">
      {items.map(({ id, name, note, source }) => (
        <li key={id}>
          <div className="font-medium">{name}</div>
          {note && <p className="text-xs leading-5 text-muted-foreground">{note}</p>}
          {source && (
            <ExternalLink href={source.url} className="text-xs">
              {source.title}
            </ExternalLink>
          )}
        </li>
      ))}
    </ul>
  )
}

/** What opened in the year on the map, with where each date comes from. */
export function HistoryPanel({ history, year }: { history: CampusHistory; year: number }) {
  const opened = openedIn(history, year)
  const next = history.opened.find((item) => item.year > year)?.year
  if (year === PLANNED)
    return (
      <div className="space-y-3" data-testid="campus-year">
        <h3 className="text-sm font-semibold">Planned</h3>
        <InlineAlert tone="info" title="Proposed sites are in orange">
          They are from UNBC’s Campus Master Plan to 2040. It gives a direction, not a schedule.
        </InlineAlert>
        <Entries items={history.planned} />
      </div>
    )
  return (
    <div className="space-y-3" data-testid="campus-year">
      <h3 className="text-sm font-semibold">{year}</h3>
      {opened.length ? (
        <Entries items={opened} />
      ) : (
        <p className="text-xs leading-5 text-muted-foreground">
          Nothing new this year.{' '}
          {next ? `The next opening was in ${next}.` : year < LAST_YEAR || 'This is the campus of today.'}
        </p>
      )}
    </div>
  )
}

const BUILDINGS = 'building'
const SOURCE = 'campus-history'
/** Pixels at a zoom for a width in metres on the ground here, which doubles with each zoom. */
const across = (extra = 0): ExpressionSpecification => {
  const at = (zoom: number): ExpressionSpecification => ['+', ['*', ['get', 'width'], 2 ** zoom / 46_125], extra]
  return ['interpolate', ['exponential', 2], ['zoom'], 13, at(13), 21, at(21)]
}

type Tones = ReturnType<typeof historyColours>
const round = { 'line-cap': 'round', 'line-join': 'round' } as const
const line = (color: string, width: ExpressionSpecification | number, layout: object = round) => ({
  type: 'line',
  layout,
  paint: { 'line-color': color, 'line-width': width },
})
const area = (color: string | ExpressionSpecification) => ({ type: 'fill', paint: { 'fill-color': color } })
/** From the lowest up: what each layer draws, and how. */
const groundLayers: readonly [id: string, kinds: readonly string[], look: (tones: Tones) => object][] = [
  ['area', ['area'], (t) => area(t.ground)],
  ['soft', ['cleared', 'gravel', 'pond'], (t) => area(['match', ['get', 'kind'], 'pond', t.water, t.gravel])],
  ['road-edge', ['road'], (t) => line(t.edge, across(1.5))],
  ['lot-edge', ['lot', 'paved'], (t) => line(t.edge, 1.5)],
  ['lot', ['lot', 'paved'], (t) => area(t.road)],
  ['path', ['path'], (t) => line(t.path, across(0.6))],
  ['walk', ['walk'], (t) => area(t.path)],
  [
    'trail',
    ['trail'],
    (t) => ({ type: 'line', paint: { 'line-color': t.trail, 'line-width': 1.6, 'line-dasharray': [2, 1.4] } }),
  ],
  ['road', ['road'], (t) => line(t.road, across())],
  ['structure', ['structure'], (t) => area(t.structure)],
]

/** Leaves out the basemap's names of the roads and gardens of today where the ground covers them. */
function useQuietNames() {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    const cover = historyGround.features.find(({ properties }) => properties?.kind === 'area')?.geometry
    if (!map || !isLoaded || cover?.type !== 'Polygon') return
    const restore = map.getStyle().layers.flatMap((layer) => {
      if (layer.type !== 'symbol' || layer.source !== 'protomaps') return []
      const filter = map.getFilter(layer.id)
      map.setFilter(layer.id, [
        'all',
        (filter ?? true) as ExpressionSpecification,
        ['!', ['within', cover]],
      ] as FilterSpecification)
      return () => {
        if (map.getLayer(layer.id)?.source === 'protomaps') map.setFilter(layer.id, filter ?? null)
      }
    })
    return () => restore.forEach((reset) => reset())
  }, [map, isLoaded])
}

/** Roads, lots, paths and trails as they were, over plain ground that covers the basemap's own of today. */
function useGround(year: number, dark: boolean) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || map.getSource(SOURCE)) return
    const tones = historyColours(dark)
    map.addSource(SOURCE, { type: 'geojson', data: historyGround, tolerance: 0 })
    const before = map.getLayer(BUILDINGS) ? BUILDINGS : undefined
    for (const [id, , look] of groundLayers)
      map.addLayer({ id: `${SOURCE}-${id}`, source: SOURCE, ...look(tones) } as LayerSpecification, before)
    return () => {
      for (const [id] of groundLayers) if (map.getLayer(`${SOURCE}-${id}`)) map.removeLayer(`${SOURCE}-${id}`)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, isLoaded, dark])
  // The layers stay from one year to the next. Only what they show of the same data changes.
  useEffect(() => {
    if (!map || !isLoaded) return
    const then = Math.min(year, LAST_YEAR)
    for (const [id, kinds] of groundLayers)
      if (map.getLayer(`${SOURCE}-${id}`))
        map.setFilter(`${SOURCE}-${id}`, [
          'all',
          ['in', ['get', 'kind'], ['literal', kinds]],
          ['<=', ['coalesce', ['get', 'from'], 0], then],
          ['>', ['coalesce', ['get', 'until'], PLANNED], then],
        ] as FilterSpecification)
  }, [map, isLoaded, dark, year])
}

/** The ground of that year, the buildings going up in it, and after the last one what is proposed. */
export function HistoryLayers({
  read: { history, site, proposed },
  year,
  dark,
}: {
  read: HistoryRead
  year: number
  dark: boolean
}) {
  useGround(year, dark)
  useQuietNames()
  const tones = historyColours(dark)
  const rising = useMemo(() => risingOutlines(history, site, year), [history, site, year])
  const planned = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
    () => ({
      type: 'FeatureCollection',
      features: proposed.flatMap(({ id, kind, shape }) =>
        // The expansion south of the Power Plant was built as Building 20.
        'area' in shape && (kind === 'building' || kind === 'building-expansion') && id !== 'expansion-power-south'
          ? [{ type: 'Feature', properties: { id }, geometry: { type: 'Polygon', coordinates: shape.area } }]
          : [],
      ),
    }),
    [proposed],
  )
  return (
    <>
      {rising.features.length > 0 && (
        <MapLineLayer
          data={rising}
          layerOrder={11}
          color={tones.rising}
          width={2}
          dashArray={[2, 1.5]}
          interactive={false}
        />
      )}
      {year === PLANNED && (
        <MapFillLayer
          data={planned}
          layerOrder={11}
          fillColor={tones.planned}
          fillOpacity={0.35}
          lineColor={tones.planned}
          lineWidth={2}
          lineOpacity={1}
          interactive={false}
        />
      )}
    </>
  )
}
