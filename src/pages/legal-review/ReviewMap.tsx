import { InfoTip } from '@/components/ui/info-tip'
import { openingView } from '@/lib/forestry/myDefaults/web'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FeatureCollection } from 'geojson'
import type { StyleSpecification } from 'maplibre-gl'
import { fitMapToPoints, type LngLatPoint } from '@pgmaps/geo-toolkit/map/map-fit'
import { WORKSPACE_MAP_CONTROLS } from '@pgmaps/geo-toolkit/map/map-controls'
import { Map, useMap } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { MapSketch, type MapSketchController } from '@/components/ui/map-sketch'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { CASE_STANDING_WORDS, type CaseStanding } from './colors'
import { useCaseColours } from './state/web'
import { caseScopeLabel, type CaseSummary, type ReviewFile } from './reviewFile'
import { caseStanding } from './standing'
import { MapVolumeTool } from '@/components/forestry-volume/MapVolumeTool'

const offline: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dce5df' } }],
}
const OFFLINE_STYLES = { light: offline, dark: offline }
const PRINCE_GEORGE: [number, number] = [-122.75, 53.92]

const points = (v: unknown, out: LngLatPoint[]) => {
  if (Array.isArray(v) && typeof v[0] === 'number') out.push([v[0] as number, v[1] as number])
  else if (Array.isArray(v)) v.forEach((x) => points(x, out))
}

function FitToCases({ file, fitKey }: { file: ReviewFile; fitKey: number }) {
  const { map, isLoaded } = useMap()
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (!map || !isLoaded || fitted.current === fitKey) return
    const all: LngLatPoint[] = []
    for (const c of file.cases) if (c.shape && 'coordinates' in c.shape) points(c.shape.coordinates, all)
    if (fitMapToPoints(map, all, { padding: 48, maxZoom: 15, duration: 0, minSpan: 0.005 })) fitted.current = fitKey
  }, [map, isLoaded, fitKey, file])
  return null
}

export interface ReviewMapProps {
  file: ReviewFile
  summaries: CaseSummary[]
  selected: string | null
  onSelect: (id: string) => void
  sketch: MapSketchController
  fitKey: number
  /** What drawing a block says and offers (Finish, Cancel), over the top of the map while drawing. */
  drawingBar?: ReactNode
}

/** The cases with a shape, each coloured by its standing; a click chooses the case. */
export function ReviewMap({ file, summaries, selected, onSelect, sketch, fitKey, drawingBar }: ReviewMapProps) {
  const CASE_COLOURS = useCaseColours()
  const data = useMemo<FeatureCollection>(() => {
    const byId = new globalThis.Map(summaries.map((s) => [s.id, s]))
    return {
      type: 'FeatureCollection',
      features: file.cases.flatMap((c) => {
        if (!c.shape) return []
        const s = byId.get(c.id)
        return [
          {
            type: 'Feature' as const,
            id: c.id,
            geometry: c.shape,
            properties: {
              id: c.id,
              name: c.name,
              scope: caseScopeLabel(c),
              standing: s ? caseStanding(s) : 'notAssessed',
            },
          },
        ]
      }),
    }
  }, [file, summaries])
  const drawn = (Object.keys(CASE_STANDING_WORDS) as CaseStanding[]).filter((k) =>
    data.features.some((f) => f.properties?.standing === k),
  )
  const colour = [
    'match',
    ['get', 'standing'],
    ...(Object.keys(CASE_STANDING_WORDS) as CaseStanding[]).flatMap((k) => [k, CASE_COLOURS[k]]),
    CASE_COLOURS.notAssessed,
  ]
  const hover = (p: Record<string, unknown>) =>
    mapTooltipHtml({
      title: String(p.name),
      lines: [String(p.scope), CASE_STANDING_WORDS[p.standing as CaseStanding] ?? ''],
    })
  const polygons = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false]
  const lines = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]
  const [view] = useState(() => openingView({ center: PRINCE_GEORGE, zoom: 9 }))
  const pts = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false]
  return (
    <div className="relative h-full min-h-0 w-full" data-testid="legal-review-map">
      <Map {...view} fallbackStyles={OFFLINE_STYLES} styleTimeoutMs={4000} controls={WORKSPACE_MAP_CONTROLS}>
        <MapFillLayer
          data={data}
          sourceKey="legal-review-areas"
          filter={polygons as never}
          fillColor={colour as never}
          fillOpacity={0.18}
          lineColor={colour as never}
          lineWidth={2.5}
          selectedId={selected}
          selectionColor={CASE_COLOURS.selected}
          onFeatureClick={(id) => onSelect(String(id))}
          hoverHtml={hover}
        />
        <MapLineLayer
          data={data}
          sourceKey="legal-review-lines"
          filter={lines as never}
          color={colour as never}
          width={3}
          selectedId={selected}
          selectionColor={CASE_COLOURS.selected}
          onFeatureClick={(id) => onSelect(String(id))}
          hoverHtml={hover}
        />
        <MapCircleLayer
          data={data}
          sourceKey="legal-review-points"
          filter={pts as never}
          color={colour as never}
          radius={6}
          strokeColor="#ffffff"
          strokeWidth={1.5}
          onFeatureClick={(_, __, p) => onSelect(String(p.id))}
          hoverHtml={hover}
        />
        <MapSketch sketch={sketch} color={CASE_COLOURS.selected} testId="legal-review-sketch" />
        <FitToCases file={file} fitKey={fitKey} />
        <MapVolumeTool />
      </Map>
      {drawingBar && <div className="pointer-events-none absolute left-2 right-14 top-2 z-10">{drawingBar}</div>}
      {/* Only the standings drawn: a colour no case on the map has is left out, and so is the legend with no shape. */}
      {drawn.length > 0 && (
        <MapLegendPanel title="Cases" collapsible defaultCollapsed="mobile" width="md">
          <div className="space-y-1">
            {drawn.map((k) => (
              <LegendItem key={k} color={CASE_COLOURS[k]} label={CASE_STANDING_WORDS[k]} />
            ))}
            <InfoTip label="About the case colours">A standing, never a determination that a case complies.</InfoTip>
          </div>
        </MapLegendPanel>
      )}
    </div>
  )
}
