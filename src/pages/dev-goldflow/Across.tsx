import { useMemo, useRef } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { CartesianChart } from '@/components/CartesianChart'
import { Button } from '@/components/ui/button'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { MapPaneLegend } from '@/components/ui/map-key'
import { MapLineLayer } from '@/components/ui/map-layers'
import { LegendList } from '@/components/ui/legend-list'
import { InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import type { Network } from '@/lib/goldflow/network'
import { boxIn, sectionAt, waterAcross, type Section } from '@/lib/goldflow/section'
import type { Study } from '@/lib/goldflow/study'
import { normalFlow } from '@/lib/goldflow/water'
import type { SurfaceGrid } from '@/lib/watershed/surfaceGrid'
import { SectionPlot } from '../../../vendor/graph-kit/src/react/SectionPlot'
import type { Layer } from '../../../vendor/graph-kit/src/section'
import { CreekMap, type ReachLook } from './CreekMap'
import { AXIS_INK, digits, FIELD, flowText, NONE, RAMP, rampColor, roundTicks } from './look'
import type { useGround } from './useGround'
import { ACROSS, ACROSS_COLUMNS } from './workspaces'

const GROUND_COLOR = '#78716c'
const WATER = '#2563eb'
const BOX = '#c2410c'
const wide = (metres: number) => `${digits(metres, 1)} m`

const waterIn = (section: Section, { reaches }: Network, discharge: number, roughness: number) => {
  const { share, slope, manning } = reaches[section.reach]
  return waterAcross(section, { discharge: discharge * share, slope, manning: manning * roughness })
}

/** The ground cut square across the creek, to hold the model's plain box of a channel up against. */
export function Across({
  study,
  ground: { source, ground, error, busy, load },
  scenario,
  onScenario,
  roughness,
  place,
  onPlace,
}: {
  study: Study
  ground: ReturnType<typeof useGround>
  scenario: number
  onScenario: (index: number) => void
  roughness: number
  /** Which reach of the main creek, counted from the top, or null for the middle one. */
  place: number | null
  onPlace: (place: number) => void
}) {
  const layout = useDashboardLayout(ACROSS)
  const { network } = study
  const { stem } = network
  const at = Math.max(0, Math.min(place ?? stem.length >> 1, stem.length - 1))
  const elsewhere = !!ground && study.epsg !== null && ground.epsg !== study.epsg
  const sections = useMemo(
    () =>
      ground && !elsewhere
        ? stem.map((reach) =>
            sectionAt(network, ground.grid, network.station[reach] + network.reaches[reach].length / 2),
          )
        : null,
    [ground, elsewhere, stem, network],
  )
  const bare = sections?.filter(({ lowest }) => lowest < 0).length ?? 0
  const problem =
    error ??
    (elsewhere
      ? 'The terrain and the creek are in different map projections, so one cannot be laid on the other.'
      : sections && bare === sections.length
        ? 'The terrain does not lie under this creek.'
        : null)
  return (
    <>
      <DashboardActions width={480}>
        <StyledSelect
          aria-label="Flow"
          value={String(scenario)}
          onChange={(event) => onScenario(Number(event.target.value))}
          className={`${FIELD} w-56`}
        >
          {study.scenarios.map(({ id, label, discharge }, index) => (
            <option key={id} value={String(index)}>
              {label}, {flowText(discharge)}
            </option>
          ))}
        </StyledSelect>
        <DashboardLayoutPicker config={ACROSS} layout={layout} label="Across the creek layout" />
      </DashboardActions>
      {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
      {!source ? (
        <InlineAlert>
          This study has no terrain to cut across. Add an elevation.tif of the bare ground to it, in the same map
          projection as its creek.
        </InlineAlert>
      ) : !ground ? (
        busy || !(source.ask || error) ? (
          <p className="p-4 text-sm text-muted-foreground">Reading the terrain…</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
            <p className="text-sm">
              {source.label}
              {source.ask && ` is a ${source.ask} download`}.
            </p>
            <Button size="sm" onClick={() => void load()}>
              <Download className="mr-1.5 size-4" aria-hidden />
              {error ? 'Try again' : 'Load the terrain'}
            </Button>
          </div>
        )
      ) : (
        sections &&
        !problem && (
          <>
            {bare > 0 && (
              <InlineAlert>
                {digits(bare)} of {digits(sections.length)} reaches have no terrain under them.
              </InlineAlert>
            )}
            <Panes
              {...{ study, sections, scenario, roughness, at, layout }}
              grid={ground.grid}
              label={source.label}
              onPlace={onPlace}
            />
          </>
        )
      )}
    </>
  )
}

function Panes({
  study,
  sections,
  grid,
  label,
  scenario,
  roughness,
  at,
  onPlace,
  layout,
}: {
  study: Study
  sections: Section[]
  grid: SurfaceGrid
  label: string
  scenario: number
  roughness: number
  at: number
  onPlace: (place: number) => void
  layout: ReturnType<typeof useDashboardLayout<'map' | 'section' | 'along' | 'table', 'all' | 'section'>>
}) {
  const { network, scenarios } = study
  const { stem, reaches, station } = network
  const { discharge } = scenarios[scenario]
  const section = sections[at]
  const reach = reaches[section.reach]
  const model = useMemo(
    () => scenarios.map((each) => normalFlow(network, each.discharge, roughness)),
    [scenarios, network, roughness],
  )
  const wets = useMemo(
    () => sections.map((each) => waterIn(each, network, discharge, roughness)),
    [sections, network, discharge, roughness],
  )
  const here = useMemo(
    () => scenarios.map((each) => waterIn(section, network, each.discharge, roughness)),
    [scenarios, section, network, roughness],
  )
  // Water that runs off the end of the section has no width to give.
  const widths = useMemo(() => wets.map((wet) => (wet && !wet.spills ? wet.width : null)), [wets])
  const widest = widths.reduce<number>((most, width) => Math.max(most, width ?? 0), 0)
  const look = useMemo<ReachLook>(
    () => (index) => {
      const place = stem.indexOf(index)
      if (place < 0) return { color: NONE, rows: [['Not cut', 'Side stream']] }
      const width = widths[place]
      return {
        color: width === null ? NONE : rampColor(width / (widest * 1.0001)),
        rows: [
          ['Water across the ground', width === null ? 'Not known' : wide(width)],
          ['The model’s channel', wide(reaches[index].width)],
        ],
      }
    },
    [stem, widths, widest, reaches],
  )
  const line = useMemo<GeoJSON.FeatureCollection>(() => {
    const { x, y, right, offsets } = section
    const end = (off: number) => study.toLonLat(x + right[0] * off, y + right[1] * off)
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { id: 'cut' },
          geometry: { type: 'LineString', coordinates: [end(offsets[0]), end(offsets.at(-1)!)] },
        },
      ],
    }
  }, [section, study])
  const middles = useMemo(() => sections.map(({ along }) => along), [sections])
  const from = station[section.reach]
  return (
    <DashboardWorkspace
      columns={ACROSS_COLUMNS}
      layout={layout}
      contents={{
        map: (
          <TilePane title="Map" className="p-2" aside="Choose a reach to cut across">
            {() => (
              <CreekMap study={study} look={look} onReach={(index) => onPlace(Math.max(0, stem.indexOf(index)))}>
                <MapLineLayer data={line} color="#c026d3" width={3} layerOrder={5} />
                <MapPaneLegend
                  legend={{
                    title: 'Water across the ground',
                    items: [{ label: 'The cut', color: '#c026d3', shape: 'line' }],
                    scale: {
                      colors: RAMP,
                      minLabel: '0 m',
                      maxLabel: wide(widest),
                      description: `Width of water across the ground, from 0 to ${wide(widest)}`,
                    },
                  }}
                />
              </CreekMap>
            )}
          </TilePane>
        ),
        section: (
          <SectionPane
            {...{ section, network, discharge }}
            label={label}
            cell={grid.cellM}
            place={`${digits(from)} to ${digits(from + reach.length)} m along`}
            wet={wets[at]}
            depth={model[scenario].depth[section.reach]}
            at={at}
            last={sections.length - 1}
            onPlace={onPlace}
          />
        ),
        along: (
          <TilePane
            title="Width along the creek"
            className="p-2"
            aside={flowText(discharge)}
            help="How wide the water would lie on the ground, reach by reach, beside the width the model gives its channel. Where they differ much, the model’s depth and pull on the bed there are off too. A gap is water running past the end of the cut, 45 m from the creek."
          >
            {() => (
              <div className="min-h-0 flex-1">
                <CartesianChart
                  label="Width of the water on the ground and in the model, along the creek"
                  labels={middles.map((metres) => digits(metres))}
                  labelForRow={(index) => `${digits(middles[index])} m along`}
                  x={middles}
                  xTitle="Metres along the creek"
                  selectedIndex={at}
                  onSelect={onPlace}
                  series={[
                    { id: 'ground', label: 'On the ground', color: WATER, kind: 'line', values: widths },
                    {
                      id: 'model',
                      label: 'The model’s channel',
                      color: BOX,
                      kind: 'line',
                      values: stem.map((index) => reaches[index].width),
                    },
                  ]}
                  formatValue={wide}
                />
              </div>
            )}
          </TilePane>
        ),
        table: (
          <TilePane title="Each flow here" className="p-2">
            {() => (
              <div className="min-h-0 flex-1 overflow-auto">
                <EngineeringTable rowHeaders>
                  <thead className="sticky top-0">
                    <tr>
                      <ColumnHeader label="Flow" className="text-left" />
                      <ColumnHeader label="Width" unit="ground" />
                      <ColumnHeader label="Width" unit="model" />
                      <ColumnHeader label="Deepest" unit="ground" />
                      <ColumnHeader label="Depth" unit="model" />
                      <ColumnHeader label="Speed" unit="ground" />
                      <ColumnHeader label="Speed" unit="model" />
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.map(({ id, discharge: each }, index) => {
                      const wet = here[index]
                      return (
                        <tr key={id}>
                          <th scope="row">{flowText(each)}</th>
                          <td>{!wet ? '–' : wet.spills ? `over ${wide(wet.width)}` : wide(wet.width)}</td>
                          <td>{wide(reach.width)}</td>
                          <td>{wet ? `${digits(wet.depth, 2)} m` : '–'}</td>
                          <td>{digits(model[index].depth[section.reach], 2)} m</td>
                          <td>{wet ? `${digits(wet.speed, 2)} m/s` : '–'}</td>
                          <td>{digits(model[index].speed[section.reach], 2)} m/s</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </EngineeringTable>
              </div>
            )}
          </TilePane>
        ),
      }}
    />
  )
}

function SectionPane({
  section,
  network,
  discharge,
  label,
  cell,
  place,
  wet,
  depth,
  at,
  last,
  onPlace,
}: {
  section: Section
  network: Network
  discharge: number
  label: string
  cell: number
  place: string
  wet: ReturnType<typeof waterAcross>
  depth: number
  at: number
  last: number
  onPlace: (place: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(box)
  const { offsets, levels, lowest } = section
  const { layers, low, high } = useMemo(() => {
    const points = offsets.map((x, index) => ({ x, y: levels[index] }))
    const channel = boxIn(network, section, depth)
    const known = [...levels.filter((level) => level !== null), ...(wet ? [wet.level] : []), channel?.level ?? null]
    const seen = known.filter((level) => level !== null)
    const [bottom, top] = seen.length ? [Math.min(...seen), Math.max(...seen)] : [0, 1]
    const room = (top - bottom || 1) * 0.08
    const floor = bottom - room
    const under = wet
      ? points
          .filter(({ x, y }) => y !== null && x > wet.from && x < wet.to)
          .map(({ x, y }) => ({ x, y: wet.level, to: Math.min(y!, wet.level) }))
      : []
    const drawn: Layer[] = [
      ...(wet
        ? [
            {
              kind: 'area' as const,
              color: WATER,
              opacity: 0.35,
              points: [
                { x: wet.from, y: wet.level, to: wet.level },
                ...under,
                { x: wet.to, y: wet.level, to: wet.level },
              ],
            },
          ]
        : []),
      { kind: 'area', color: GROUND_COLOR, opacity: 0.25, points },
      { kind: 'line', color: GROUND_COLOR, size: 1.75, points },
      ...(channel
        ? [
            {
              kind: 'line' as const,
              color: BOX,
              size: 1.5,
              dash: [5, 4],
              points: [
                { x: channel.from, y: channel.level },
                { x: channel.from, y: channel.floor },
                { x: channel.to, y: channel.floor },
                { x: channel.to, y: channel.level },
                { x: channel.from, y: channel.level },
              ],
            },
          ]
        : []),
    ]
    return { layers: drawn, low: floor, high: top + room }
  }, [section, offsets, levels, network, depth, wet])
  const describe = (stop: number | null) => {
    if (stop === null) return `The ground across the creek, ${place}`
    const level = levels[offsets.indexOf(stop)]
    const side = stop === 0 ? 'On the creek’s line' : `${digits(Math.abs(stop), 1)} m ${stop < 0 ? 'left' : 'right'}`
    if (level === null) return `${side}: no terrain`
    const under = wet && stop > wet.from && stop < wet.to ? wet.level - level : 0
    return `${side}: ${digits(level, 1)} m above sea level${under > 0 ? `, ${digits(under, 2)} m under water` : ''}`
  }
  return (
    <TilePane
      title="Across the creek"
      className="p-2"
      aside={place}
      help={`Looking downstream: the left bank is on the left. The ground is ${label}, in ${digits(cell, 1)} m cells. Blue is where ${flowText(discharge)} would lie on it; the dashed box is the channel the model runs the same flow through, set on the lowest ground. Airborne laser stops at the water, so where the creek ran when it was flown the ground shown is the water’s surface and the bed is lower. Heights are stretched.`}
      actions={
        <>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="One reach upstream"
            disabled={at === 0}
            onClick={() => onPlace(at - 1)}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="One reach downstream"
            disabled={at === last}
            onClick={() => onPlace(at + 1)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </>
      }
    >
      {() => (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <div ref={box} className="min-h-0 flex-1">
            {lowest < 0 ? (
              <p className="p-2 text-xs text-muted-foreground">The terrain has no ground here.</p>
            ) : (
              <SectionPlot
                label={`The ground across the creek, ${place}`}
                layers={layers}
                x={[offsets[0], offsets.at(-1)!]}
                y={[low, high]}
                height={Math.max(120, height)}
                inset={{ left: 48, bottom: 34, top: 10, right: 12 }}
                ink={AXIS_INK}
                xAxis={(frame) => ({
                  title: 'Metres left and right of the creek, looking downstream',
                  ticks: roundTicks(offsets[0], offsets.at(-1)!, (frame.right - frame.left) / 70).map((value) => ({
                    value,
                    label: digits(Math.abs(value)),
                  })),
                })}
                yAxis={(frame) => ({
                  grid: true,
                  ticks: roundTicks(low, high, (frame.bottom - frame.top) / 36).map((value) => ({
                    value,
                    label: digits(value, 1),
                  })),
                })}
                stops={offsets}
                describe={describe}
                tip={describe}
                tipClassName="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
              />
            )}
          </div>
          <LegendList order="given" className="flex flex-wrap gap-x-4 space-y-0 px-1 text-xs">
            <LegendItem swatchShape="line" color={GROUND_COLOR} label="Ground" />
            <LegendItem swatchShape="square" color={WATER} label={`Water at ${flowText(discharge)}`} />
            <LegendItem swatchShape="dashed-line" color={BOX} label="The model’s channel" />
          </LegendList>
        </div>
      )}
    </TilePane>
  )
}
