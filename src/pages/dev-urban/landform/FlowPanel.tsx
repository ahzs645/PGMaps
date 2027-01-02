import { useMemo, useState } from 'react'
import { GitFork, Shapes } from 'lucide-react'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import type { TerrainDisplay } from '@pgmaps/geo-toolkit/grids'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { CollapsibleSection, InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { formatMeasure, formatNumber } from '@/lib/format'
import { panelToggle } from '../panels'
import type { LngLat, StartDraw } from '../types'
import type { Surface } from './sources'
import {
  drainageGeoJson,
  coarseFlowNote,
  flowArea,
  flowNetwork,
  routePreview,
  traceCatchment,
  type FlowNetwork,
  type TracedCatchment,
} from './drainage'

const pathColor = '#0369a1'
const basinColor = '#0f766e'
const catchmentColor = '#7c3aed'
const percentages = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50]
const metres = (n: number) => formatMeasure(n, 'm', { maximumFractionDigits: 2 })

function FlowLayers({ network, selected }: { network: FlowNetwork; selected: TracedCatchment | null }) {
  const points = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: selected ? [...network.outlets.features, selected.point] : network.outlets.features,
    }),
    [network, selected],
  )
  const fill = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: [...(network.basins?.features ?? []), ...(selected ? [selected.result.feature] : [])],
    }),
    [network, selected],
  )
  const highlighted = ['==', ['get', 'role'], 'catchment']
  const picked = ['==', ['get', 'role'], 'pour-point']
  return (
    <>
      {!!fill.features.length && (
        <MapFillLayer
          data={fill}
          interactive={false}
          layerOrder={4.1}
          fillColor={['case', highlighted, catchmentColor, basinColor]}
          fillOpacity={['case', highlighted, 0.32, 0.14]}
          lineColor={['case', highlighted, catchmentColor, basinColor]}
          lineWidth={['case', highlighted, 2, 1.25]}
          lineOpacity={0.95}
        />
      )}
      {!!network.streams.features.length && (
        <MapLineLayer
          data={network.streams}
          layerOrder={4.2}
          interactive={false}
          color={pathColor}
          opacity={0.97}
          width={['interpolate', ['linear'], ['get', 'areaHa'], 0, 1.65, (network.thresholdM2 * 10) / 10000, 3.7]}
        />
      )}
      {!!points.features.length && (
        <MapCircleLayer
          data={points}
          interactive={false}
          layerOrder={4.3}
          radius={['case', picked, 6, 4]}
          color={['case', picked, catchmentColor, pathColor]}
          strokeWidth={1.6}
        />
      )}
    </>
  )
}

function SelectedSummary({ selected, clear }: { selected: TracedCatchment; clear: () => void }) {
  const {
    feature: { properties: basin },
    snappedDistanceM,
  } = selected.result
  return (
    <div className="space-y-1 rounded-lg border bg-muted/25 p-2">
      <div className="flex items-center justify-between gap-2">
        <LegendItem color={catchmentColor} label={`Upstream · ${flowArea(basin.areaHa * 10000)}`} />
        <TextButton tone="muted" onClick={clear}>
          Clear point
        </TextButton>
      </div>
      <p>
        {formatNumber(basin.cells)} cells · {metres(snappedDistanceM)} from the chosen point
      </p>
      {basin.truncated && (
        <p className="text-muted-foreground">
          May be incomplete. The catchment touches{' '}
          {[basin.touchesGridEdge && 'the grid edge', basin.touchesNoData && 'a site mask or data gap']
            .filter(Boolean)
            .join(' and ')}
          .
        </p>
      )}
    </div>
  )
}

interface Props {
  display: TerrainDisplay | undefined
  surface: Surface | undefined
  sourceId: symbol
  siteKey: string
  site: GeoJSON.Polygon
  onDraw: StartDraw
}

export function useDrainage({ display, surface, sourceId, siteKey, site, onDraw }: Props) {
  const [open, setOpen] = useState(false)
  const [percent, setPercent] = useState(1)
  const [basins, setBasins] = useState(false)
  const [radiusCells, setRadius] = useState(0)
  const [point, setPoint] = useState<{ sourceId: symbol; siteKey: string; coordinate: LngLat }>()
  const coordinate = point && point.siteKey === siteKey && point.sourceId === sourceId ? point.coordinate : undefined
  const flow = useMemo(() => (open && display ? routePreview(display) : null), [open, display])
  const cell = display?.resolutionM ?? 0
  const result = useMemo(() => {
    if (!flow) return null
    try {
      const network = flowNetwork(flow, percent, basins)
      const selected = coordinate ? traceCatchment(flow, coordinate, cell * radiusCells) : null
      return { network, selected }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'The drainage network could not be traced.' }
    }
  }, [flow, percent, basins, coordinate, cell, radiusCells])
  const network = result?.network ?? null
  const selected = result?.selected ?? null

  const coarse = surface && display ? coarseFlowNote(surface, display.resolutionM) : ''

  const trace = () =>
    onDraw({
      tool: 'place',
      onFinish: ([position]) => {
        if (!position || !pointInPolygon(site, ...position) || !flow?.upstreamAt(position))
          throw Error('Choose a point on supported terrain inside the site.')
        setPoint({ coordinate: position, sourceId, siteKey })
      },
    })
  const panel = (
    <CollapsibleSection
      icon={GitFork}
      label="Drainage"
      open={open}
      onOpenChange={setOpen}
      toggleProps={{ ...panelToggle('drainage'), 'aria-label': 'Drainage' }}
      summary={open ? 'Hide flow paths' : 'Show flow paths'}
      contentClassName="space-y-3 px-4 pb-4 text-xs"
    >
      {flow && surface && (
        <>
          <p className="leading-5 text-muted-foreground">
            After filling depressions, flow follows the steepest of eight slopes. Cells with no lower neighbour become
            outlets. Flat ground gives uncertain paths. Site edges and gaps can truncate upstream areas.
          </p>
          {coarse && <InlineAlert tone="warning">{coarse}</InlineAlert>}
          <SelectField
            label="Minimum contributing area"
            aria-label="Minimum contributing area"
            description="Filter paths, outlets and basins by their share of covered terrain."
            value={percent}
            onChange={(event) => setPercent(Number(event.target.value))}
          >
            {percentages.map((p) => (
              <option key={p} value={p}>
                {flowArea((flow.totalM2 * p) / 100)} · {p}%
              </option>
            ))}
          </SelectField>
          {network && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <LegendItem
                color={pathColor}
                swatchShape="line"
                label={`Path segments · ${formatNumber(network.streams.features.length)}`}
              />
              <LegendItem color={pathColor} label={`Outlets · ${formatNumber(network.outlets.features.length)}`} />
            </div>
          )}
          {network && !network.streams.features.length && (
            <InlineAlert>Try a smaller minimum area to see more flow paths.</InlineAlert>
          )}
          <ToggleRow
            icon={Shapes}
            label="Outlet basins"
            tone="teal"
            active={basins}
            onClick={() => setBasins(!basins)}
          />
          {network?.basins && (
            <LegendItem
              color={basinColor}
              swatchShape="square"
              label={`Outlet basins · ${formatNumber(network.basins.features.length)}`}
            />
          )}
          <SelectField
            label="Snap radius"
            aria-label="Snap radius"
            description="A wider radius selects the cell with the largest upstream area nearby."
            value={radiusCells}
            onChange={(event) => setRadius(Number(event.target.value))}
          >
            <option value={0}>Containing cell only</option>
            {[1, 2, 5].map((r) => (
              <option key={r} value={r}>
                {metres(r * cell)}
              </option>
            ))}
          </SelectField>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={trace}>
              {selected ? 'Move point' : 'Trace catchment'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!network || (!network.outlets.features.length && !selected)}
              onClick={() =>
                network &&
                downloadText(
                  drainageGeoJson(surface, flow, network, selected),
                  `${surface.kind}-drainage.geojson`,
                  'application/geo+json',
                )
              }
            >
              Drainage GeoJSON
            </Button>
          </div>
          {selected && <SelectedSummary selected={selected} clear={() => setPoint(undefined)} />}
          {result && 'error' in result && (
            <InlineAlert tone="error">
              {result.error} <TextButton onClick={() => setPoint(undefined)}>Clear point</TextButton>
            </InlineAlert>
          )}
          <p className="text-muted-foreground">
            Hover or tap to inspect contributing area. These paths use the preview grid, exclude rainfall and storm
            drains, and cannot predict flooding.
          </p>
        </>
      )}
    </CollapsibleSection>
  )
  return {
    panel,
    layers: network ? <FlowLayers network={network} selected={selected} /> : null,
    upstreamAt: flow?.upstreamAt,
    caption: network
      ? `D8 flow ≥ ${flowArea(network.thresholdM2)}${selected ? ' · Picked catchment ' + flowArea(selected.result.feature.properties.areaHa * 10000) : ''}`
      : '',
  }
}
