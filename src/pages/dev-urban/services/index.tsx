import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Download, LocateFixed, MapPin, Maximize2, Store } from 'lucide-react'
import { boundsCenter } from '@pgmaps/geo-toolkit/calculations'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { CollapsibleSection, InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { NULL_COLOR } from '@/components/ui/map-styles'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useFetchData } from '@/hooks/useFetchData'
import { downloadText } from '@/lib/download'
import { formatLength, formatNumber } from '@/lib/format'
import { GTFS_SUMMARY_PATH } from '@/maps/scorebuilder/hooks/useTransitData'
import { panelToggle } from '../panels'
import type { ContextData, LngLat, StartDraw, Study } from '../types'
import { DestinationRows } from './DestinationRows'
import { COLORS, useDestinationInventory } from './inventory'
import { LABELS, MIN_RADIUS_M, MAX_RADIUS_M, callCounts, nearbyServices, type Services } from './model'

function tooltip(p: Record<string, unknown>) {
  const kind = p.kind as keyof typeof LABELS
  if (kind === 'origin') return mapTooltipHtml({ title: LABELS.origin })
  return mapTooltipHtml({
    title: String(p.name),
    subtitle: kind === 'stops' ? `Bus stop ${p.record}` : String(p.category).replace(/_/g, ' '),
    rows: [
      ['Straight line', `${formatNumber(Number(p.distance_m))} m`],
      [
        'Busiest weekday calls',
        kind === 'stops' ? formatNumber(p.weekday_calls as number | null, { fallback: 'Unknown' }) : null,
      ],
    ],
  })
}

interface LayerProps {
  result: Services
  fit: number
  drawing: boolean
}

const ServiceLayers = memo(function ServiceLayers({ result, fit, drawing }: LayerProps) {
  const { map, isLoaded } = useMap()
  const previousFit = useRef(fit)
  useEffect(() => {
    if (!isLoaded || !map || previousFit.current === fit) return
    previousFit.current = fit
    fitMapToPoints(map, result.ring, { minSpan: 0.001, maxZoom: 16, duration: 0 })
  }, [fit, isLoaded, map, result])
  const ring = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: result.ring },
        },
      ],
    }),
    [result],
  )
  // No property named 'id'. A point must not take a building selection or a drawing click.
  return (
    <>
      <MapLineLayer
        sourceKey="urban-service-radius"
        layerOrder={26}
        data={ring}
        color={COLORS.origin}
        width={2}
        dashArray={[4, 3]}
        interactive={false}
      />
      <MapCircleLayer
        sourceKey="urban-nearby-services"
        layerOrder={36}
        data={result.points}
        interactive={!drawing}
        hoverHtml={tooltip}
        color={[
          'match',
          ['get', 'kind'],
          'retail',
          COLORS.retail,
          'education',
          COLORS.education,
          'stops',
          ['case', ['==', ['get', 'weekday_calls'], null], NULL_COLOR, COLORS.stops],
          COLORS.origin,
        ]}
        radius={[
          'match',
          ['get', 'kind'],
          'origin',
          7,
          'stops',
          ['step', ['coalesce', ['get', 'weekday_calls'], 0], 5, 20, 6, 40, 7.5, 80, 9],
          4.5,
        ]}
      />
    </>
  )
})

function Summary({ result, onFit }: { result: Services; onFit: () => void }) {
  const [failed, setFailed] = useState(false)
  const { metadata: m, groups } = result
  function save() {
    setFailed(false)
    try {
      downloadText(
        JSON.stringify({ ...result.points, metadata: m }),
        `urban-services-${m.radius_m}m.geojson`,
        'application/geo+json',
      )
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <DestinationRows
        counts={m}
        detail={(key) => {
          const nearest = groups[key][0]?.properties
          return nearest && `Closest · ${formatLength(nearest.distance_m) || '0 m'} · ${nearest.name}`
        }}
      />
      {m.matched_stops !== null && (
        <p>
          GTFS matched {m.matched_stops} of {m.stops} nearby stops and {m.city_matched_stops} of {m.city_stops}{' '}
          citywide.
          {m.busiest_stop_calls !== null && ` Maximum at one stop · ${formatNumber(m.busiest_stop_calls)} calls.`}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <TextButton onClick={onFit}>
          <Maximize2 className="size-3.5" />
          Fit radius
        </TextButton>
        <TextButton onClick={save}>
          <Download className="size-3.5" />
          Export services GeoJSON
        </TextButton>
      </div>
      {failed && <InlineAlert tone="error">Could not save nearby services.</InlineAlert>}
    </>
  )
}

interface ServiceOptions {
  study: Study
  active: boolean
  context: ContextData | null
  unavailable: (keyof ContextData)[]
  onDraw: StartDraw
  drawing?: boolean
}

export function useServices({ study, active, context, unavailable, onDraw, drawing = false }: ServiceOptions) {
  const [enabled, setEnabled] = useState(false)
  const [radius, setRadius] = useState(1000)
  const [picked, setPicked] = useState<{ site: string; point: LngLat }>()
  const [fit, setFit] = useState(0)
  const site = study.bounds.join(',')
  const chosen = picked?.site === site ? picked.point : null
  const show = active && enabled
  const noStops = unavailable.includes('stops')
  const stops = noStops ? null : (context?.stops ?? null)
  const { retail, education, loading: loadingInventory, failures: inventoryErrors } = useDestinationInventory(show)
  const gtfs = useFetchData(GTFS_SUMMARY_PATH, { enabled: show && !!stops, transform: callCounts })
  const loading = loadingInventory || gtfs.loading || (!context && !noStops)
  const failures = [...inventoryErrors, { label: 'GTFS calls', source: gtfs }].filter(({ source }) => source.error)
  const result = useMemo(() => {
    if (!show || loading) return null
    const origin = chosen ?? boundsCenter(study.site)
    return origin ? nearbyServices(origin, radius, { retail, education, stops, gtfs: gtfs.data }) : null
  }, [show, loading, chosen, study.site, radius, retail, education, stops, gtfs.data])
  const choose = () =>
    onDraw({
      tool: 'place',
      onFinish: ([point]) => {
        if (point) setPicked({ site, point })
      },
    })
  return {
    panel: active && (
      <CollapsibleSection
        icon={Store}
        label="Nearby services"
        toggleProps={{ ...panelToggle('services'), 'aria-label': 'Nearby services' }}
        summary={
          enabled ? `${formatLength(radius)} · ${chosen ? 'Picked point' : 'Site centre'}` : 'Destinations and transit'
        }
        summaryWhenCollapsedOnly
        contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
      >
        <ToggleRow
          label="Show nearby services"
          icon={Store}
          tone="teal"
          active={enabled}
          onClick={() => setEnabled(!enabled)}
        />
        {enabled ? (
          <>
            <NumericRangeField
              label="Search radius"
              min={MIN_RADIUS_M}
              max={MAX_RADIUS_M}
              step={100}
              value={radius}
              display={formatLength(radius)}
              onChange={setRadius}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={choose}>
                <MapPin />
                Pick centre
              </Button>
              <Button size="sm" variant="outline" onClick={() => setPicked(undefined)} disabled={!chosen}>
                <LocateFixed />
                Use site centre
              </Button>
            </div>
            <LegendItem
              label={chosen ? 'Picked point' : 'Site bounds centre'}
              color={COLORS.origin}
              swatchShape="dashed-line"
              value="Straight-line distance"
            />
            {loading && <InlineAlert loading>Loading nearby services…</InlineAlert>}
            {!!failures.length && (
              <InlineAlert tone="warning">
                Unavailable · {failures.map((f) => f.label).join(', ')}.{' '}
                <TextButton onClick={() => failures.forEach(({ source }) => source.retry())}>Retry services</TextButton>
              </InlineAlert>
            )}
            {noStops && (
              <InlineAlert tone="warning">City stop records are unavailable. Retry the city layers.</InlineAlert>
            )}
            {!loading && !result && (stops || retail || education) && (
              <InlineAlert tone="warning">
                Outside the mapped records. Pick a centre closer to Prince George.
              </InlineAlert>
            )}
            {result && <Summary result={result} onFit={() => setFit((n) => n + 1)} />}
            <div className="space-y-1 text-muted-foreground">
              <p>
                HealthyPlan PG · BC education data, City of Prince George and{' '}
                <ExternalLink href="https://www.openstreetmap.org/copyright">
                  © OpenStreetMap contributors · ODbL
                </ExternalLink>
                . Coverage varies. Multiple records may share a location.
              </p>
              <p>
                BC Transit GTFS snapshot. Larger dots mean more calls on each stop’s busiest weekday schedule. Grey
                means unknown. Stops can share trips and schedules can change.
              </p>
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">
            Count mapped shops, services, education facilities and bus stops within a straight-line radius.
          </p>
        )}
      </CollapsibleSection>
    ),
    layers: result && <ServiceLayers result={result} fit={fit} drawing={drawing} />,
  }
}
