import { LiveLine, Point } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Crosshair, ExternalLink, Minus, Plus, X } from 'lucide-react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { MapSidebarShell, SidebarSection, KeyValueRows, MapToolbarButton } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { MapRef } from '@/components/ui/map'
import { CorridorBasemap } from './CorridorMap'
import { ObservationMap } from './ObservationMap'
import { area, fireId, passes, passBuckets, passCounts, poles, spans, tile, wireZ } from './observationData'
import type { ReactNode } from 'react'

const playback = [
  { label: '1×', intervalMs: 2400 },
  { label: '2×', intervalMs: 1200 },
]
const station = (i: number) => `P0${i + 1} – P0${i + 2}`
const cloudURL = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093h/2021/pointcloud/' + tile

function Source({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mt-2 flex items-center gap-1 text-xs underline underline-offset-4"
    >
      {children}
      <ExternalLink size={11} />
    </a>
  )
}
function SpanProfile({ index }: { index: number }) {
  const { terrain, observed, wires } = spans[index]
  const w = wires[1]
  const low = Math.min(...terrain) - 1
  const high = Math.max(w.z0, w.z1) + 1
  const y = (z: number) => 63 - (58 * (z - low)) / (high - low)
  const x = (t: number) => 3 + t * 394
  const ground = terrain.map((z, i) => `${x(i / (terrain.length - 1))},${y(z)}`).join(' ')
  const trace = terrain.map((_, i) => {
    const t = i / (terrain.length - 1)
    return { x: x(t), y: y(wireZ(w, t)) }
  })
  return (
    <>
      <FigureMenu
        build={() =>
          plots.lines('Span profile', 'Position along span (%)', 'm', [
            { name: 'Ground', points: terrain.map((v, i) => [(100 * i) / (terrain.length - 1), v]) },
            {
              name: 'Wire',
              points: terrain.map((_, i) => [(100 * i) / (terrain.length - 1), wireZ(w, i / (terrain.length - 1))]),
            },
            { name: 'Observed', points: observed.map((v, i) => [(100 * (i + 0.5)) / observed.length, v]) },
          ])
        }
      >
        <svg
          className="cw-profile"
          role="img"
          aria-label="Centre wire fit, observed return medians and ground elevation"
          viewBox="0 0 400 68"
          preserveAspectRatio="none"
        >
          <polygon points={`3,68 ${ground} 397,68`} fill="#958978" opacity=".28" />
          <polyline points={ground} stroke="#baae99" strokeWidth="1" fill="none" />
          <LiveLine points={trace} stroke="#66f6da" strokeWidth="1.7" fill="none" />
          {observed.map(
            (z, i) =>
              z !== null && <Point key={i} cx={x((i + 0.5) / observed.length)} cy={y(z)} r="1.8" fill="white" />,
          )}
        </svg>
      </FigureMenu>
    </>
  )
}

function LidarDetails({ index, select }: { index: number; select: (i: number) => void }) {
  const { wires } = spans[index]
  const sag = wires.map((w) => w.sag)
  return (
    <>
      <SidebarSection title="July 29, 2021 · LidarBC">
        <h2 className="text-xl font-medium">{station(index)}</h2>
        <p className="cw-caveat">
          Five possible poles and three upper wire traces are visible in this scan. The poles are numbered here for
          navigation.
        </p>
        <KeyValueRows
          variant="divided"
          rows={[
            { label: 'Span length', value: spans[index].length.toFixed(1) + ' m' },
            { label: 'Fitted sag', value: Math.min(...sag).toFixed(2) + '–' + Math.max(...sag).toFixed(2) + ' m' },
            { label: 'Returns used for fit', value: wires.reduce((n, w) => n + w.training, 0) },
            { label: 'Held for checking', value: wires.reduce((n, w) => n + w.held, 0) },
            { label: 'Offset from public route', value: poles[index].offset + ' m at start' },
          ]}
        />
      </SidebarSection>
      <SidebarSection title="Inspect a span">
        {spans.map((s, i) => (
          <button className="cw-record" key={i} aria-pressed={index === i} onClick={() => select(i)}>
            <span>{station(i)}</span>
            <span>{s.length.toFixed(1)} m</span>
            <ChevronRight size={13} />
          </button>
        ))}
      </SidebarSection>
      <SidebarSection title="Interpretation">
        <p className="cw-caveat">
          The dashed gold line is the provincial route. This nearby line could be a separate circuit. Its ownership,
          voltage and conductor specifications are unverified.
        </p>
        <p className="cw-caveat">
          Map heights follow display terrain. The profile uses survey elevations in CGVD2013 with vertical exaggeration.
          Do not use these estimates for clearance.
        </p>
        <Source href={cloudURL}>Source LAZ · 368 MB</Source>
        <Source href="https://catalogue.data.gov.bc.ca/dataset/bc-hydro-electrical-utility-data">
          BC Hydro inventory access
        </Source>
      </SidebarSection>
    </>
  )
}

function FireDetails({
  index,
  select,
  outline,
  toggle,
}: {
  index: number
  select: (i: number) => void
  outline: boolean
  toggle: () => void
}) {
  const current = passes[index]
  return (
    <>
      <SidebarSection title="May 2023 · Satellite detections">
        <h2 className="text-xl font-medium">{passBuckets[index].label}</h2>
        <p className="cw-caveat">
          {current.satellite} · {current.sensor} · CWFIS archive time
        </p>
        <KeyValueRows
          variant="divided"
          rows={[
            {
              label: 'This pass',
              value: current.points.length + (current.points.length === 1 ? ' hotspot' : ' hotspots'),
            },
            {
              label: 'Total so far',
              value: passes.slice(0, index + 1).reduce((n, p) => n + p.points.length, 0) + ' detections',
            },
          ]}
        />
        <p className="cw-caveat">
          Gold dots show this pass. Rust dots show earlier detections. The dashed line marks the public transmission
          route.
        </p>
      </SidebarSection>
      <SidebarSection title="Satellite passes">
        {passBuckets.map((pass, i) => (
          <button className="cw-record" key={pass.key} aria-pressed={i === index} onClick={() => select(i)}>
            <span>{pass.label}</span>
            <span>{passes[i].satellite}</span>
            <ChevronRight size={13} />
          </button>
        ))}
      </SidebarSection>
      <SidebarSection title={'BC Wildfire Service · ' + fireId}>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={outline} onChange={toggle} />
          Show May 12 perimeter
        </label>
        <p className="cw-caveat">
          The later {area.toLocaleString('en-CA')} ha perimeter is a fixed reference. Dots show heat detections inside
          or within 1 km of the perimeter. They cannot establish the fire front or damage to the line.
        </p>
        <Source href="https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical">
          Historical perimeter
        </Source>
        <Source href="https://cwfis.cfs.nrcan.gc.ca/downloads/hotspots/archive/">
          Canadian Forest Service · Fire M3
        </Source>
      </SidebarSection>
    </>
  )
}

interface Props {
  mode: 'lidar' | 'fire'
  sidebar: number
  compact: boolean
  side: boolean
  close: () => void
  back: () => void
}
export function Observations({ mode, sidebar, compact, side, close, back }: Props) {
  const [map, setMap] = useState<MapRef | null>(null)
  const lidar = mode === 'lidar'
  const [index, setIndex] = useState(lidar ? 2 : 0)
  const [playing, setPlaying] = useState(false)
  const [across, setAcross] = useState(false)
  const [outline, setOutline] = useState(true)
  const [frame, reframe] = useState(0)
  function select(i: number) {
    setPlaying(false)
    setIndex(i)
    if (compact) close()
  }
  return (
    <div className="cw-stage cw-observation">
      <CorridorBasemap compact={compact} onMap={setMap} maxZoom={19}>
        <ObservationMap
          lidar={lidar}
          index={index}
          across={across}
          sidebar={sidebar}
          showOutline={outline}
          frame={frame}
          select={lidar ? setIndex : select}
        />
      </CorridorBasemap>
      <div className="cw-heading">
        <button className="cw-back" onClick={back}>
          <ArrowLeft size={16} />
          McBride
        </button>
        <h1>{lidar ? 'LiDAR spans' : 'Fire ' + fireId}</h1>
        <span className="cw-location">
          {lidar ? 'July 2021 · Inferred geometry' : `May 2023 · ${outline ? 'May 12 outline' : 'Satellite passes'}`}
        </span>
      </div>
      <div className="cw-tools">
        <div className="cw-glass map-pane-controls">
          <MapToolbarButton aria-label="Zoom in" onClick={() => map?.zoomIn()}>
            <Plus size={18} />
          </MapToolbarButton>
          <MapToolbarButton aria-label="Zoom out" onClick={() => map?.zoomOut()}>
            <Minus size={18} />
          </MapToolbarButton>
          <MapToolbarButton aria-label="Reset view" onClick={() => reframe((i) => i + 1)}>
            <Crosshair size={17} />
          </MapToolbarButton>
        </div>
      </div>
      <div className="cw-time">
        {lidar ? (
          <div className="cw-glass cw-survey">
            <div className="cw-survey-controls">
              <button
                className="cw-icon-btn"
                aria-label="Previous span"
                disabled={index === 0}
                onClick={() => select(index - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <strong>{station(index)}</strong>
              <button
                className="cw-icon-btn"
                aria-label="Next span"
                disabled={index === spans.length - 1}
                onClick={() => select(index + 1)}
              >
                <ChevronRight size={16} />
              </button>
              <SegmentedControl
                size="sm"
                label="Survey camera"
                value={across ? 'side' : 'along'}
                fullWidth={false}
                options={[
                  { value: 'along', label: 'Along line' },
                  { value: 'side', label: 'Side view' },
                ]}
                onChange={(v) => setAcross(v === 'side')}
              />
            </div>
            <div className="cw-profile-panel">
              <span>
                <b>Centre wire</b> · {spans[index].length.toFixed(1)} m
              </span>
              <span>
                ● Returns · <b>Fit</b> · <em>Ground</em>
              </span>
              <SpanProfile index={index} />
            </div>
          </div>
        ) : (
          <MapTimeline
            placement="inline"
            className="cw-glass"
            buckets={passBuckets}
            values={passCounts}
            value={index}
            onValueChange={setIndex}
            playing={playing}
            onPlayingChange={setPlaying}
            label="Satellite pass"
            speeds={playback}
            summary={`${passes[index].satellite} · ${passes[index].points.length} ${passes[index].points.length === 1 ? 'detection' : 'detections'}`}
            valueLabel="detections"
            minLabelPx={48}
          />
        )}
      </div>
      {side && (
        <aside>
          <MapSidebarShell
            className="cw-glass cw-sidebar"
            title={lidar ? 'LiDAR interpretation' : 'Fire history'}
            titleClassName="text-[17px] font-medium tracking-tight"
            actions={
              <button className="cw-icon-btn" aria-label="Close sidebar" onClick={close}>
                <X size={17} />
              </button>
            }
          >
            {lidar ? (
              <LidarDetails index={index} select={select} />
            ) : (
              <FireDetails index={index} select={select} outline={outline} toggle={() => setOutline(!outline)} />
            )}
          </MapSidebarShell>
        </aside>
      )}
    </div>
  )
}
