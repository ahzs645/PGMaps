import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Bike, Download, Footprints, LocateFixed, MapPin, Maximize2 } from 'lucide-react'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { featureCollectionBounds } from '@pgmaps/geo-toolkit/calculations'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { CollapsibleSection, InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { COLOR_SCALES } from '@/components/ui/map-styles'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { formatLength, formatNumber } from '@/lib/format'
import { panelToggle } from '../panels'
import type { TravelMode } from '../../dev-flatten/engine.js'
import { DestinationRows } from '../services/DestinationRows'
import { COLORS, useDestinationInventory } from '../services/inventory'
import type { ContextData, LngLat, StartDraw, Study } from '../types'
import type { AccessResult, loadNetwork } from './network'

type Network = Awaited<ReturnType<typeof loadNetwork>>
interface AccessOptions {
  study: Study
  active: boolean
  onDraw: StartDraw
  context: ContextData | null
  unavailable: (keyof ContextData)[]
}

const LINK_COLOR = COLOR_SCALES.purple[2]
const START_COLOR = COLOR_SCALES.amber[3]
const DESTINATION_COLOR = [
  'match',
  ['get', 'group'],
  'retail',
  COLORS.retail,
  'education',
  COLORS.education,
  COLORS.stops,
] as const

const AccessLayers = memo(function AccessLayers({ result, fit }: { result: AccessResult; fit: number }) {
  const { map, isLoaded } = useMap()
  const previousFit = useRef(fit)
  useEffect(() => {
    if (!isLoaded || !map || previousFit.current === fit) return
    previousFit.current = fit
    const bounds = featureCollectionBounds({
      type: 'FeatureCollection',
      features: [...result.streets.features, ...result.points.features, ...result.destinations.features],
    })
    if (!bounds) return
    const [w, s, e, n] = bounds
    fitMapToPoints(
      map,
      [
        [w, s],
        [e, n],
      ],
      { minSpan: 0.001, maxZoom: 16, duration: 0 },
    )
  }, [fit, isLoaded, map, result])

  // Context only. Point properties deliberately omit the selection id.
  return (
    <>
      <MapLineLayer
        data={result.streets}
        sourceKey="urban-access-links"
        layerOrder={35}
        color={LINK_COLOR}
        width={3}
        opacity={0.9}
        interactive={false}
      />
      <MapLineLayer
        data={result.connector}
        layerOrder={35}
        color={START_COLOR}
        width={2}
        dashArray={[2, 2]}
        interactive={false}
      />
      <MapCircleLayer
        data={result.points}
        layerOrder={35}
        interactive={false}
        hoverEnabled={false}
        color={['match', ['get', 'kind'], 'origin', START_COLOR, COLOR_SCALES.purple[3]]}
        radius={['match', ['get', 'kind'], 'origin', 7, 'entry', 5, 2.25]}
        strokeWidth={['case', ['==', ['get', 'kind'], 'node'], 0.5, 2]}
      />
      <MapLineLayer
        data={result.finalWalks}
        layerOrder={35}
        color={DESTINATION_COLOR}
        width={1.75}
        dashArray={[2, 2]}
        interactive={false}
      />
      <MapCircleLayer
        data={result.destinations}
        sourceKey="urban-access-destinations"
        layerOrder={35}
        color={DESTINATION_COLOR}
        radius={5.5}
        strokeColor={LINK_COLOR}
        strokeWidth={2}
        interactive={false}
      />
    </>
  )
})

function Results({ result, onFit }: { result: AccessResult; onFit: () => void }) {
  const [failed, setFailed] = useState(false)
  const m = result.metadata
  const save = () => {
    setFailed(false)
    try {
      const data = {
        type: 'FeatureCollection',
        metadata: m,
        features: [
          ...result.streets.features,
          ...result.points.features,
          ...result.connector.features,
          ...result.destinations.features,
          ...result.finalWalks.features,
        ],
      }
      downloadText(JSON.stringify(data), `urban-access-${m.mode}-${m.minutes}min.geojson`, 'application/geo+json')
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <div aria-live="polite">
        <StatGroup
          variant="tiles"
          size="sm"
          columns={3}
          items={[
            { label: 'Full links', value: formatNumber(m.link_count) },
            { label: 'Nodes', value: formatNumber(m.node_count) },
            { label: 'Total length', value: formatLength(m.link_length_m) || '0 m' },
          ]}
        />
      </div>
      {!m.link_count && (
        <InlineAlert tone="warning">
          No complete street link fits. Allow more time or choose a different origin.
        </InlineAlert>
      )}
      <div className="space-y-1 text-muted-foreground">
        <p className="flex items-center gap-2">
          <MapSwatch shape="dot" color={START_COLOR} />
          Origin · {formatNumber(m.origin_gap_m)} m walk to node (max {m.origin_limit_m} m)
        </p>
        <p className="flex items-center gap-2">
          <MapSwatch shape="line" color={LINK_COLOR} />
          Complete links at {m.speed_kmh} km/h
        </p>
      </div>
      <div className="space-y-2">
        <p className="font-medium">Reachable within {m.minutes} min</p>
        <DestinationRows
          counts={m.destination_counts}
          detail={(key) => {
            const fastest = result.groups[key][0]?.properties
            return (
              fastest &&
              `Fastest · ${formatNumber(fastest.arrival_min, { maximumFractionDigits: 1 })} min · ${fastest.name}`
            )
          }}
        />
        <p className="text-muted-foreground">
          Purple outlines mark destinations. Dashed walks count toward the time limit, up to {m.destination_gap_limit_m}{' '}
          m to a service or school and {m.stop_gap_limit_m} m to a stop. Entrances and service are unverified.
        </p>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <TextButton onClick={onFit}>
          <Maximize2 className="size-3.5" />
          Fit streets
        </TextButton>
        <TextButton onClick={save}>
          <Download className="size-3.5" />
          Export access GeoJSON
        </TextButton>
      </div>
      {failed && <InlineAlert tone="error">Could not save access results. Try a shorter travel time.</InlineAlert>}
      <p className="text-muted-foreground">
        Outbound only on the connected Prince George network. Follows mapped mode and direction rules, even beyond the
        site. Assumes straight gaps are walkable at {m.walking_kmh} km/h. Excludes grades, traffic, turn restrictions
        and delays. Destination records come from HealthyPlan PG, BC education data and the City of Prince George.
      </p>
    </>
  )
}

export function useAccess({ study, active, onDraw, context, unavailable }: AccessOptions) {
  const [enabled, setEnabled] = useState(false)
  const [mode, setMode] = useState<TravelMode>('walk')
  const [minutes, setMinutes] = useState(10)
  const [picked, setPicked] = useState<{ site: string; point: LngLat }>()
  const [load, setLoad] = useState<{ network?: Network; error?: string }>()
  const [fit, setFit] = useState(0)
  const show = active && enabled
  const { retail, education, loading: loadingInventory, failures } = useDestinationInventory(show)
  const site = study.bounds.join(',')
  const selected = picked?.site === site ? picked.point : null
  const [west, south, east, north] = study.bounds
  const stops = unavailable.includes('stops') ? undefined : context?.stops

  useEffect(() => {
    if (!show || load) return
    let cancelled = false
    void import('./network')
      .then(({ loadNetwork }) => loadNetwork())
      .then(
        (network) => {
          if (!cancelled) setLoad({ network })
        },
        () => {
          if (!cancelled) setLoad({ error: 'Could not load Prince George streets.' })
        },
      )
    return () => {
      cancelled = true
    }
  }, [show, load])

  const route = useMemo(() => {
    if (!show || !load?.network) return null
    const origin: LngLat = selected ?? [(west + east) / 2, (south + north) / 2]
    try {
      return { prepare: load.network.prepare(origin, mode, minutes) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Cannot estimate access here.' }
    }
  }, [show, load, selected, west, south, east, north, mode, minutes])
  // A source retry reuses the current outbound tree rather than rerouting.
  const result = useMemo(() => {
    if (!route?.prepare || loadingInventory) return null
    return route.prepare(stops, { retail, education })
  }, [route, stops, retail, education, loadingInventory])

  const pickOrigin = () =>
    onDraw({
      tool: 'place',
      onFinish: ([point]) => {
        if (point) setPicked({ site, point })
      },
    })

  return {
    panel: active && (
      <CollapsibleSection
        icon={Footprints}
        label="Travel access"
        toggleProps={{ ...panelToggle('travel'), 'aria-label': 'Travel access' }}
        summary={enabled ? `${minutes} min · ${mode === 'walk' ? 'Walk' : 'Cycle'}` : 'Walk or cycle'}
        summaryWhenCollapsedOnly
        contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
      >
        <ToggleRow label="Show reachable streets" tone="violet" active={enabled} onClick={() => setEnabled(!enabled)} />
        {enabled ? (
          <>
            <SegmentedControl<TravelMode>
              label="Travel mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'walk', label: 'Walk', icon: Footprints },
                { value: 'bike', label: 'Cycle', icon: Bike },
              ]}
            />
            <NumericRangeField
              label="Travel time"
              unit="min"
              min={5}
              max={20}
              step={5}
              value={minutes}
              onChange={setMinutes}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={pickOrigin}>
                <MapPin />
                Set origin
              </Button>
              <Button size="sm" variant="outline" onClick={() => setPicked(undefined)} disabled={!selected}>
                <LocateFixed />
                Site centre
              </Button>
            </div>
            {!load && <InlineAlert loading>Loading local street network…</InlineAlert>}
            {load?.error && (
              <InlineAlert tone="error">
                {load.error} <TextButton onClick={() => setLoad(undefined)}>Retry</TextButton>
              </InlineAlert>
            )}
            {route?.error && <InlineAlert tone="error">{route.error}</InlineAlert>}
            {route?.prepare && loadingInventory && <InlineAlert loading>Loading local destinations…</InlineAlert>}
            {!!failures.length && (
              <InlineAlert tone="warning">
                Unavailable · {failures.map((f) => f.label).join(', ')}.{' '}
                <TextButton onClick={() => failures.forEach(({ source }) => source.retry())}>
                  Retry destinations
                </TextButton>
              </InlineAlert>
            )}
            {result && <Results result={result} onFit={() => setFit((v) => v + 1)} />}
            <ExternalLink href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors · ODbL
            </ExternalLink>
          </>
        ) : (
          <p className="text-muted-foreground">
            Estimate which streets, services, education facilities and stops you can reach from a point in Prince
            George.
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <ExternalLink href="/dev/access">City access by block</ExternalLink>
          <ExternalLink href="/dev/sidewalks">Sidewalk gaps</ExternalLink>
        </div>
      </CollapsibleSection>
    ),
    layers: result && <AccessLayers result={result} fit={fit} />,
  }
}
