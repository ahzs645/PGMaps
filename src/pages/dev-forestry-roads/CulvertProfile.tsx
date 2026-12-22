import { useMemo } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { insetBox } from '@/components/ui/inset-box'
import {
  frameTicks,
  SECTION_TIP,
  sectionFigure,
  SectionPlot,
  textWidth,
  valueAt,
  type AxisInk,
  type AxisSpec,
  type Frame,
  type Layer,
  type LayerPoint,
} from '@/lib/section'
import { formatRoadStation } from './Charts'
import { culvertLongSection, fixed, type CulvertLongSection, type LongSectionPoint } from './culvertLongSection'
import { requiredCoverM } from './culverts/culvertChecks'
import type { Culvert, CulvertAnalysis, RoadStation } from './types'

const COLORS = {
  ground: '#a07845',
  surface: '#d97706',
  barrel: '#2563eb',
  minimumCover: '#e11d48',
  fill: '#d97706',
}
const FONT = 10.5
const INK: AxisInk = {
  text: 'currentColor',
  grid: 'hsl(var(--border))',
  gridDash: '1 3',
  fontSize: FONT,
  halo: 'hsl(var(--background))',
}
const Y_AXIS = (frame: Frame): AxisSpec => ({
  grid: true,
  ticks: frameTicks(frame, 'y').map((value) => ({ value, label: fixed(value, value % 1 ? 1 : 0) })),
})

/** Runs as one line. Each ends in a gap, so nothing is drawn across missing terrain. */
const joined = (
  runs: readonly (readonly LongSectionPoint[])[],
  other?: (run: number, i: number) => number | undefined,
): LayerPoint[] =>
  runs.flatMap((run, r) => [
    ...run.map((p, i) => ({ x: p.distanceM, y: p.elevation, ...(other ? { to: other(r, i) ?? null } : {}) })),
    { x: run[run.length - 1].distanceM, y: null },
  ])

function culvertLayers(drawing: CulvertLongSection, required: number | null): Layer[] {
  const line = (points: LongSectionPoint[][], color: string, size: number): Layer => ({
    kind: 'line',
    color,
    size,
    points: joined(points),
  })
  return [
    {
      kind: 'area',
      name: 'Fill over the barrel',
      span: 'design surface to ground',
      color: COLORS.fill,
      opacity: 0.14,
      points: joined(
        drawing.fill.map((run) => run.top),
        (r, i) => drawing.fill[r].bottom[i]?.elevation,
      ),
    },
    { ...line(drawing.ground, COLORS.ground, 2), name: 'Ground' },
    { ...line(drawing.surface, COLORS.surface, 1.2), name: 'Design surface' },
    line(drawing.formation, COLORS.surface, 3),
    {
      kind: 'area',
      name: 'Barrel',
      span: 'invert to crown',
      color: COLORS.barrel,
      opacity: 0.22,
      points: joined(drawing.invert, (r, i) => drawing.crown[r]?.[i]?.elevation),
    },
    { ...line(drawing.invert, COLORS.barrel, 2), name: 'Invert' },
    { ...line(drawing.crown, COLORS.barrel, 1.4), name: 'Crown', print: '#60a5fa' },
    ...(required === null
      ? []
      : [
          {
            ...line(drawing.minimumCover, COLORS.minimumCover, 1.2),
            name: 'Crown plus minimum cover',
            dash: [5, 3],
            title: `Crown plus the manual's minimum cover of ${fixed(required, 2)} m (EM 3.5.5.2, 5.8.6)`,
          },
        ]),
    ...(drawing.leastCover
      ? [
          {
            kind: 'stems',
            color: 'hsl(var(--foreground))',
            size: 1.2,
            points: [
              { x: drawing.leastCover.distanceM, y: drawing.leastCover.formationM, to: drawing.leastCover.crownM },
            ],
          } satisfies Layer,
        ]
      : []),
  ]
}

/**
 * The culvert's own long section along its barrel, left inlet to right outlet: ground, the road's
 * design surface and fill over the barrel, the barrel, the manual's minimum-cover line and the
 * least-cover point. Every figure is the engine's (`CulvertAnalysis`) or the manual's
 * (`requiredCoverM`); the geometry is `culvertLongSection.ts`.
 */
export function CulvertProfile({
  culvert,
  design,
  stations,
}: {
  culvert: CulvertAnalysis
  design?: Culvert
  stations: readonly RoadStation[]
}) {
  const required = useMemo(() => (design ? requiredCoverM(design) : null), [design])
  const drawing = useMemo(() => {
    // The analysed sections either side of the culvert's station.
    let before: RoadStation | undefined, after: RoadStation | undefined
    for (const s of stations) {
      if (s.chainage <= culvert.chainage && (!before || s.chainage > before.chainage)) before = s
      if (s.chainage >= culvert.chainage && (!after || s.chainage < after.chainage)) after = s
    }
    const bracket = [...new Set([before, after].filter((s): s is RoadStation => !!s))]
    return culvertLongSection(culvert, bracket, required ?? 0)
  }, [culvert, stations, required])
  const layers = useMemo(() => (drawing ? culvertLayers(drawing, required) : []), [drawing, required])
  const read = useMemo(() => {
    const lines = drawing && {
      ground: joined(drawing.ground),
      surface: joined(drawing.surface),
      crown: joined(drawing.crown),
      invert: joined(drawing.invert),
    }
    return (x: number) =>
      (
        [
          ['Design surface', 'surface', COLORS.surface],
          ['Ground', 'ground', COLORS.ground],
          ['Crown', 'crown', COLORS.barrel],
          ['Invert', 'invert', COLORS.barrel],
        ] as const
      ).map(([label, key, color]) => ({ label, color, y: lines ? readRuns(lines[key], x) : null }))
  }, [drawing])
  const stops = useMemo(() => culvert.profile.map((p) => p.distanceM), [culvert])
  if (!drawing) return <p className="text-xs text-muted-foreground">No sampled culvert profile.</p>

  const { fall, leastCover: least, lengthM, inlet, outlet } = drawing
  const fallText = !fall
    ? 'Fall not known: enter both inverts'
    : fall.oneIn === null
      ? 'Level barrel'
      : `${fall.falls ? 'Falls' : 'Rises'} ${fixed(Math.abs(fall.percent), 1)} % · 1 in ${fixed(fall.oneIn, 0)}`
  const invert = (value: number | null) => `Invert ${value === null ? 'not entered' : `${fixed(value, 2)} m`}`
  const ends = {
    left: [`Left inlet · 0 m`, invert(inlet.invertM)],
    right: [`Right outlet · ${fixed(lengthM, 1)} m`, invert(outlet.invertM)],
  }
  const words = (x: number) =>
    read(x)
      .filter((row) => row.y !== null)
      .map((row) => `${row.label.toLowerCase()} ${fixed(row.y!, 2)} m`)
      .join(', ')
  return (
    <FigureMenu
      className={insetBox()}
      data-testid="culvert-profile"
      build={() =>
        sectionFigure({
          title: `${culvert.name}, along-barrel profile`,
          xLabel: 'Distance from the left inlet (m)',
          unit: 'Elevation (m)',
          layers,
          rules: least ? [{ x: least.distanceM, label: `Least cover ${fixed(least.coverM, 2)} m` }] : [],
        })
      }
    >
      <p className="text-xs font-medium">
        {culvert.name} · along-barrel profile · {fallText}
      </p>
      <SectionPlot
        label={`Culvert profile for ${culvert.name}`}
        layers={layers}
        x={[0, Math.max(1e-3, lengthM)]}
        y={[drawing.minM, drawing.maxM]}
        height={(width) => Math.round(Math.min(280, Math.max(190, width * 0.36)))}
        inset={INSET}
        yAxis={Y_AXIS}
        ink={INK}
        notes={
          least && [
            {
              id: 'least-cover',
              x: least.distanceM,
              y: least.formationM,
              dot: 3,
              short: `Cover ${fixed(least.coverM, 2)} m`,
              text: `Least cover ${fixed(least.coverM, 2)} m${required !== null ? ` · needs ${fixed(required, 2)} m` : ''}`,
            },
          ]
        }
        stops={stops}
        readings={read}
        describe={(x) =>
          x === null
            ? `${fallText}${least ? `. Least cover ${fixed(least.coverM, 2)} m` : ''}`
            : `${fixed(x, 1)} m from the left inlet: ${words(x) || 'nothing known'}`
        }
        tipClassName={SECTION_TIP}
        tip={(x) => (
          <>
            <p className="font-medium">{fixed(x, 1)} m from inlet</p>
            {read(x).map(
              (row) =>
                row.y !== null && (
                  <p key={row.label}>
                    {row.label} {fixed(row.y, 2)} m
                  </p>
                ),
            )}
          </>
        )}
      >
        {(frame) => <Ends frame={frame} ends={ends} exaggeration={exaggerationOf(frame)} />}
      </SectionPlot>
      <p className="text-2xs text-muted-foreground">
        Brown: ground (gaps where terrain is missing) · thin orange: the road's design surface at{' '}
        {formatRoadStation(culvert.chainage)}, read across the barrel · thick orange: the formation the cover is
        measured to · blue: the barrel, invert to crown · dashed red: crown plus the manual's minimum cover, over the
        formation. Elevations follow the recorded structure geometry.
      </p>
    </FigureMenu>
  )
}

const INSET = { left: 44, right: 14, top: 22, bottom: 44 }
const exaggerationOf = (f: Frame) =>
  Math.abs(f.y(f.invertY(f.top) - 1) - f.top) / Math.max(1e-9, f.x(f.invertX(f.left) + 1) - f.left)

/** `valueAt` on runs joined by gaps: the gap repeats the run's last distance. */
const readRuns = (points: readonly LayerPoint[], x: number) =>
  points.find((p) => p.y !== null && Math.abs(p.x - x) < 1e-6)?.y ?? valueAt(points, x)

/** What stands at each end of the barrel, and how far the heights are stretched. */
function Ends({
  frame,
  ends,
  exaggeration,
}: {
  frame: Frame
  ends: { left: string[]; right: string[] }
  exaggeration: number
}) {
  const { left, right, bottom } = frame
  const wide = (text: string) => textWidth(text, FONT)
  const stretch = `Vertical ×${fixed(exaggeration, exaggeration < 10 ? 1 : 0)}`
  // Too narrow for both ends on one line: the shorter names.
  const tight = wide(ends.left[0]) + wide(ends.right[0]) + 12 > right - left
  const [startInvert, endInvert] =
    wide(ends.left[1]) + wide(ends.right[1]) + 12 > right - left
      ? ends.right[1].startsWith('Invert not')
        ? [ends.left[1], '']
        : [ends.left[1], ends.right[1].replace('Invert ', '')]
      : [ends.left[1], ends.right[1]]
  const [first, last] = tight
    ? [ends.left[0].replace('Left inlet', 'Inlet'), ends.right[0].replace('Right outlet', 'Outlet')]
    : [ends.left[0], ends.right[0]]
  const middle = (left + right) / 2
  const clear =
    middle - wide(stretch) / 2 > left + wide(ends.left[1]) + 8 &&
    middle + wide(stretch) / 2 < right - wide(ends.right[1]) - 8
  return (
    <g fontSize={FONT} fill="currentColor" pointerEvents="none">
      <path
        d={`M${left} ${frame.top}V${bottom}H${right}`}
        fill="none"
        stroke="hsl(var(--muted-foreground))"
        opacity={0.6}
      />
      <text x={left} y={bottom + 18}>
        {first}
      </text>
      <text x={left} y={bottom + 32}>
        {startInvert}
      </text>
      <text x={right} y={bottom + 18} textAnchor="end">
        {last}
      </text>
      <text x={right} y={bottom + 32} textAnchor="end">
        {endInvert}
      </text>
      <text
        x={clear ? middle : right}
        y={clear ? bottom + 32 : 12}
        textAnchor={clear ? 'middle' : 'end'}
        opacity={0.75}
      >
        {stretch}
      </text>
    </g>
  )
}
