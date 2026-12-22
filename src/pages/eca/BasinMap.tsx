import { useMemo, useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { timelineWindow, type TimelineWindowSize } from '@pgmaps/geo-toolkit/calculations/timeline'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { InfoTip } from '@/components/ui/info-tip'
import { Map, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { shapeBounds } from '../block-planning/baselineImport'
import type { Basin, Planned, Transfer } from './model'
import {
  colourOf,
  COUNT_BANDS,
  DECADE_BANDS,
  decades,
  KIND_COLOURS,
  stillCounts,
  type ColourBy,
  type Recovery,
} from './past'
import { colourByAtom, showMapAtom } from './state/assessment'

const BASIN = '#087f8c'
const BLOCK = '#713ac5'
const OTHERS = '#c026d3'
const COLOUR_BY: { value: ColourBy; label: string }[] = [
  { value: 'type', label: 'Type' },
  { value: 'decade', label: 'When' },
  { value: 'counts', label: 'Still counts' },
]
const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const ha = (x: number) => (x > 0 && x < 0.5 ? 'under 1' : number.format(x)) + ' ha'
const features = (
  shapes: { geometry: GeoJSON.Geometry; properties: Record<string, unknown> }[],
): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: shapes.map(({ geometry, properties }, id) => ({
    type: 'Feature',
    geometry,
    properties: { id, ...properties },
  })),
})

/** What the map's colours stand for, for the map panel's title bar. */
export function ColourByControl() {
  const [by, set] = useAtom(colourByAtom)
  return (
    <SegmentedControl
      label="Colour the map by"
      size="sm"
      fullWidth={false}
      value={by}
      onChange={set}
      options={COLOUR_BY}
    />
  )
}

export function BasinMap({
  basin,
  block,
  planned,
  year,
  recovery,
}: {
  basin: Basin
  block?: Transfer
  planned: Planned[]
  /** The year the percentages are for. */
  year: number
  recovery: Recovery
}) {
  const showMap = useAtomValue(showMapAtom)
  const by = useAtomValue(colourByAtom)
  const buckets = useMemo(() => decades(basin), [basin])
  // It opens on everything up to today, so no harvest or fire is hidden until someone asks.
  const [at, setAt] = useState(buckets.length - 1)
  const [size, setSize] = useState<TimelineWindowSize>('cumulative')
  const hectares = useMemo(() => {
    const sums: Record<string, number> = {}
    for (const r of basin.rows) {
      const key = String(Math.floor(r.year / 10) * 10)
      sums[key] = (sums[key] ?? 0) + r.ha
    }
    return new globalThis.Map(Object.entries(sums))
  }, [basin])

  const outline = useMemo(() => features([{ geometry: basin.geometry, properties: {} }]), [basin])
  // The shapes stay the same object while colours and decades change, so the map never blanks between them.
  const past = useMemo(
    () => features(basin.rows.map(({ geometry, year, kind, ha }) => ({ geometry, properties: { year, kind, ha } }))),
    [basin],
  )
  const cuts = useMemo(
    () =>
      features([
        ...planned.map((cut) => ({
          geometry: cut.geometry,
          properties: { name: cut.name, year: cut.year, ha: cut.ha, colour: OTHERS },
        })),
        ...(block
          ? [{ geometry: block.geometry, properties: { name: block.name, year: block.year ?? null, colour: BLOCK } }]
          : []),
      ]),
    [block, planned],
  )
  const { years, fire } = recovery
  const colours = useMemo(
    () => Object.fromEntries(basin.rows.map((r, id) => [id, { colour: colourOf(r, by, year, { years, fire }) }])),
    [basin, by, year, years, fire],
  )
  const { start, end } = timelineWindow(buckets.length, at, size)
  const filter = useMemo(() => {
    if (by !== 'decade') return null
    const [from, to] = [buckets[start].start.getFullYear(), buckets[end].end.getFullYear()]
    return ['all', ['>=', ['get', 'year'], from], ['<=', ['get', 'year'], to]]
  }, [by, buckets, start, end])

  const has = (kind: 'harvest' | 'fire') => basin.rows.some((r) => (r.kind === 'fire') === (kind === 'fire'))
  const bands = by === 'decade' ? DECADE_BANDS : COUNT_BANDS
  const used = new Set(Object.values(colours).map((c) => c.colour))
  const key = [
    { label: 'Watershed', colour: BASIN },
    ...(by === 'type'
      ? [
          { label: 'Harvest', colour: KIND_COLOURS.harvest },
          { label: 'Fire', colour: KIND_COLOURS.fire },
        ]
      : bands.filter((band) => used.has(band.colour))),
    ...(block ? [{ label: block.name, colour: BLOCK }] : []),
    ...(planned.length ? [{ label: 'Other blocks in the plan', colour: OTHERS }] : []),
  ]
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
        <Map
          key={basin.name}
          shared={{ ownView: true }}
          styles={basemapStyles(showMap ? 'map' : 'none')}
          bounds={shapeBounds(basin.geometry)}
          fitBoundsOptions={{ padding: 30 }}
          controls={WORKSPACE_MAP_CONTROLS}
        >
          <MapFillLayer
            data={outline}
            layerOrder={0}
            fillColor={BASIN}
            fillOpacity={0.12}
            lineColor={BASIN}
            lineWidth={1}
            interactive={false}
          />
          <MapFillLayer
            data={past}
            layerOrder={1}
            featureState={colours}
            filter={filter}
            fillColor={['coalesce', ['feature-state', 'colour'], KIND_COLOURS.harvest]}
            fillOpacity={0.92}
            // Off the type colours, a red edge is what still tells a fire from a harvest.
            lineColor={['case', ['==', ['get', 'kind'], 'fire'], KIND_COLOURS.fire, '#7d828a']}
            lineWidth={['case', ['==', ['get', 'kind'], 'fire'], 2, 0.5]}
            lineOpacity={0.9}
            hoverHtml={(p) => {
              const row = { year: Number(p.year), kind: String(p.kind) }
              return mapTooltipHtml({
                title: `${row.kind === 'fire' ? 'Burned' : 'Harvested'} in ${row.year}`,
                rows: [
                  ['That year in this watershed', ha(Number(p.ha))],
                  [`Still counts in ${year}`, Math.round(stillCounts(row, year, recovery)) + '%'],
                ],
              })
            }}
          />
          <MapFillLayer
            data={cuts}
            layerOrder={2}
            pickPriority={1}
            fillColor={['get', 'colour']}
            fillOpacity={0.7}
            lineColor={['get', 'colour']}
            lineWidth={1.5}
            lineOpacity={1}
            hoverHtml={(p) =>
              mapTooltipHtml({ title: String(p.name), subtitle: p.year ? `Planned for ${String(p.year)}` : 'Planned' })
            }
          />
        </Map>
      </div>
      {by === 'decade' && basin.rows.length > 0 && (
        <MapTimeline
          placement="inline"
          className="mt-2"
          label="Decade of harvest or fire"
          granularity="decade"
          buckets={buckets}
          value={at}
          onValueChange={setAt}
          values={hectares}
          formatValue={ha}
          valueLabel="harvested or burned"
          summary={ha(buckets.slice(start, end + 1).reduce((sum, b) => sum + (hectares.get(b.key) ?? 0), 0))}
          window={{
            size,
            onSizeChange: setSize,
            options: [
              { value: 1, label: 'One decade' },
              { value: 'cumulative', label: 'Up to' },
            ],
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2 text-xs">
        {key.map(({ label, colour }) => (
          <LegendItem key={label} label={label} color={colour} swatchShape="square" />
        ))}
        {by !== 'type' && has('fire') && (
          <LegendItem
            label="Fire"
            color={KIND_COLOURS.fire}
            swatch={<span className="size-2.5 rounded-sm border-2" style={{ borderColor: KIND_COLOURS.fire }} />}
          />
        )}
        <InfoTip label="About this map">
          <span className="block">
            Where ground was cut or burned more than once, only the latest year is drawn. Earlier decades can look
            emptier than they were.
          </span>
          {by === 'counts' && (
            <span className="block">
              Colours show how much of each harvest or fire still counts as clearcut in {year}, with full recovery in{' '}
              {years} years.
            </span>
          )}
          <span className="block">
            {basin.source ?? 'BC Data Catalogue · 20 Dec 2026 snapshot · simplified outlines'}
          </span>
        </InfoTip>
      </div>
      {basin.rows.length === 0 && (
        <InlineAlert tone="warning">
          No mapped cutblocks or historical fires returned. Other disturbances may exist.
        </InlineAlert>
      )}
    </div>
  )
}
