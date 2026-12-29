import { useMemo, useState } from 'react'
import { Layers } from 'lucide-react'
import { FieldLayer } from '@/components/raster-data/FieldLayer'
import { MapPaneLegend, type KeyItem } from '@/components/ui/map-key'
import { MapCircleLayer, MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import type { Study } from '@/lib/goldflow/study'
import { GeophysicsButton, useGeophysics } from '../dev-drillholes/Geophysics'
import { CreekMap } from './CreekMap'
import { digits, FIELD, SURVEY_RAMP } from './look'

const CREEK = () => ({ color: '#2563eb', rows: [] })
const KINDS = {
  hole: { label: 'Drillhole', color: '#db2777' },
  short: { label: 'No rock depth given', color: '#f59e0b' },
  tunnel: { label: 'Drilled from a tunnel', color: '#7c3aed' },
  report: { label: 'Assessment report', color: '#0f766e' },
  station: { label: 'Field station', color: '#65a30d' },
} as const
const FORMATION_COLORS = ['#a3b18a', '#e5989b', '#b5a7d6', '#e9c46a', '#8ecae6', '#cdb4a0', '#94d2bd', '#f4a261']
const UNNAMED = 'Not named'
const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
const nameOf = (properties: Record<string, unknown> | null) =>
  text(properties?.STRATIGRAPHIC_NAME ?? properties?.name) || UNNAMED

const points = (
  features: { place: [number, number]; properties: Record<string, unknown> }[],
): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: features.map(({ place, properties }) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates: place },
  })),
})

export function GroundMap({
  study,
  selected,
  onSelect,
}: {
  study: Study
  selected: string | null
  onSelect: (id: string) => void
}) {
  const geophysics = useGeophysics()
  const [survey, setSurvey] = useState('none')
  const [off, setOff] = useState<readonly string[]>([])
  const shows = (id: string) => !off.includes(id)
  const { toLonLat } = study
  const holes = useMemo(
    () =>
      points(
        study.holes.map(({ site, x, y, rock, level }) => ({
          place: toLonLat(x, y),
          properties: {
            id: site.id,
            length: site.length,
            rock,
            color: KINDS[level ? 'tunnel' : rock === null ? 'short' : 'hole'].color,
          },
        })),
      ),
    [study, toLonLat],
  )
  const reports = useMemo(
    () => points(study.reports.map(({ x, y, ...properties }) => ({ place: toLonLat(x, y), properties }))),
    [study, toLonLat],
  )
  const stations = useMemo(
    () => points(study.stations.map(({ x, y, ...properties }) => ({ place: toLonLat(x, y), properties }))),
    [study, toLonLat],
  )
  const { formations, names } = useMemo(() => {
    const found = [...new Set(study.formations?.features.map(({ properties }) => nameOf(properties)))].sort()
    const colorOf = (name: string) => FORMATION_COLORS[found.indexOf(name) % FORMATION_COLORS.length]
    return {
      names: found.map((label): KeyItem => ({ label, color: colorOf(label), shape: 'square' })),
      formations: study.formations && {
        ...study.formations,
        features: study.formations.features.map((feature) => ({
          ...feature,
          properties: { ...feature.properties, color: colorOf(nameOf(feature.properties)) },
        })),
      },
    }
  }, [study])
  const shown = study.surveys.find(({ id }) => id === survey) ?? null
  const readings = useMemo(() => {
    if (!shown) return null
    const sorted = shown.points.map(({ value }) => value).sort((a, b) => a - b)
    // The middle 96%, so a spike does not wash out the rest.
    const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))]
    const [low, high] = [at(0.02), at(0.98)]
    return {
      low,
      high,
      data: points(shown.points.map(({ x, y, value }, id) => ({ place: toLonLat(x, y), properties: { id, value } }))),
    }
  }, [shown, toLonLat])
  const layers = [
    { id: 'rock', label: 'Mapped rock', there: names.length > 0 },
    { id: 'faults', label: 'Faults', there: !!study.faults?.features.length },
    { id: 'reports', label: 'Assessment reports', there: study.reports.length > 0 },
    { id: 'stations', label: 'Field stations', there: study.stations.length > 0 },
  ].filter(({ there }) => there)
  const kinds = [
    ...(['hole', 'short', 'tunnel'] as const).filter((kind) =>
      holes.features.some(({ properties }) => properties?.color === KINDS[kind].color),
    ),
    ...(study.reports.length && shows('reports') ? (['report'] as const) : []),
    ...(study.stations.length && shows('stations') ? (['station'] as const) : []),
  ]
  return (
    <TilePane
      title="Map"
      className="p-2"
      heading={
        study.surveys.length > 0 && (
          <StyledSelect
            aria-label="Survey shown on the map"
            value={survey}
            onChange={(event) => setSurvey(event.target.value)}
            className={`${FIELD} w-44`}
          >
            <option value="none">No survey</option>
            {study.surveys.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </StyledSelect>
        )
      }
      actions={
        <>
          {layers.length > 0 && (
            <ToolbarPopover
              label="Layers"
              icon={<Layers className="size-4" aria-hidden />}
              align="end"
              width={240}
              buttonSize="sm"
            >
              <div className="space-y-1.5 p-2.5">
                {layers.map(({ id, label }) => (
                  <ToggleRow
                    key={id}
                    label={label}
                    active={shows(id)}
                    onClick={() => setOff(shows(id) ? [...off, id] : off.filter((each) => each !== id))}
                  />
                ))}
              </div>
            </ToolbarPopover>
          )}
          {study.located && <GeophysicsButton {...geophysics} />}
        </>
      }
    >
      {() => (
        <CreekMap study={study} look={CREEK}>
          {formations && shows('rock') && (
            <MapFillLayer
              data={formations}
              fillColor={['get', 'color']}
              fillOpacity={0.35}
              layerOrder={0}
              pickPriority={-1}
              hoverHtml={(properties) =>
                mapTooltipHtml({
                  title: nameOf(properties),
                  rows: [['Rock', text(properties.ROCK_TYPE_DESCRIPTION) || 'Not given']],
                })
              }
            />
          )}
          {study.faults && shows('faults') && (
            <MapLineLayer
              data={study.faults}
              color="#7f1d1d"
              width={2}
              dashArray={[3, 2]}
              layerOrder={1}
              hoverHtml={(properties) => mapTooltipHtml({ title: text(properties.FAULT_TYPE) || 'Fault', rows: [] })}
            />
          )}
          {readings && shown && (
            <MapCircleLayer
              data={readings.data}
              radius={3}
              strokeWidth={0}
              layerOrder={3}
              color={
                [
                  'interpolate',
                  ['linear'],
                  ['get', 'value'],
                  ...SURVEY_RAMP.flatMap((color, index) => [
                    readings.low + ((readings.high - readings.low || 1) * index) / (SURVEY_RAMP.length - 1),
                    color,
                  ]),
                ] as unknown as string
              }
              hoverHtml={({ value }) =>
                mapTooltipHtml({ title: shown.label, rows: [['Reading', `${digits(Number(value), 1)} ${shown.unit}`]] })
              }
            />
          )}
          {study.reports.length > 0 && shows('reports') && (
            <MapCircleLayer
              data={reports}
              color={KINDS.report.color}
              radius={5}
              layerOrder={4}
              hoverHtml={(properties) =>
                mapTooltipHtml({
                  title: `Report ${text(properties.id)}`,
                  rows: [
                    ['Year', text(properties.year) || 'Not given'],
                    ['Property', text(properties.property) || 'Not given'],
                    ['Work', text(properties.work) || 'Not given'],
                  ],
                })
              }
            />
          )}
          {study.stations.length > 0 && shows('stations') && (
            <MapCircleLayer
              data={stations}
              color={KINDS.station.color}
              radius={5}
              layerOrder={4}
              hoverHtml={(properties) =>
                mapTooltipHtml({
                  title: text(properties.id),
                  rows: [
                    ['Rock seen', text(properties.exposure) || 'Not given'],
                    ['Quartz veins', properties.veining ? 'Reported' : 'Not reported'],
                  ],
                })
              }
            />
          )}
          <MapCircleLayer
            data={holes}
            color={['get', 'color']}
            radius={6}
            strokeWidth={1.25}
            layerOrder={5}
            pickPriority={1}
            selectedId={selected}
            onFeatureClick={(id) => onSelect(String(id))}
            hoverHtml={({ id, length, rock }) =>
              mapTooltipHtml({
                title: text(id),
                rows: [
                  ['Length', length === null || length === undefined ? 'Not given' : `${digits(Number(length), 1)} m`],
                  ['Rock at', rock === null || rock === undefined ? 'Not given' : `${digits(Number(rock), 1)} m`],
                ],
              })
            }
          />
          <FieldLayer id="goldflow-geophysics" shown={geophysics.shown} look={geophysics.look} layerOrder={1}>
            {(scale) => (
              <MapPaneLegend
                legend={{
                  title: 'Ground',
                  items: [
                    ...kinds.map((kind) => ({ ...KINDS[kind], shape: 'dot' as const })),
                    ...(shows('rock') ? names : []),
                  ],
                  scale:
                    readings && shown
                      ? {
                          colors: SURVEY_RAMP,
                          label: `${shown.label} (${shown.unit})`,
                          minLabel: digits(readings.low),
                          maxLabel: digits(readings.high),
                          description: `${shown.label} from ${digits(readings.low)} to ${digits(readings.high)} ${shown.unit}`,
                        }
                      : scale,
                }}
              />
            )}
          </FieldLayer>
        </CreekMap>
      )}
    </TilePane>
  )
}
