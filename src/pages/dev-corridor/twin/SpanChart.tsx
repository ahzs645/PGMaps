import { FigureMenu } from '@/components/FigureMenu'
import { sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { useState } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import type { SpanProfile, TwinSupports } from './model'
import { Section } from './parts'

const least = (profile: SpanProfile) => Math.min(...profile.trees.map((tree) => tree.gap))

/** One scanned span from the side: its middle wire, the ground, and what the laser found between them. */
export function SpanChart({ profile, name }: { profile: SpanProfile; name: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const band = profile.wires[profile.middle]
  const wire = (t: number) => wireElevation(band.start, band.end, band.sag, t)
  const ground = profile.ground
    .map((z, i) => ({ t: i / (profile.ground.length - 1), z }))
    .filter((row): row is { t: number; z: number } => row.z !== null)
  const { trees, returns } = profile
  const groundAt = (t: number) =>
    valueAt(
      ground.map((row) => [row.t, row.z] as const),
      t,
    )
  // Where the scan has no trees the wire is read against the ground.
  const gaps = trees.length
    ? trees
    : Array.from({ length: 41 }, (_, i) => ({ t: i / 40, z: groundAt(i / 40), gap: wire(i / 40) - groundAt(i / 40) }))
  const low = Math.min(...ground.map((row) => row.z)) - 1
  const high = Math.max(band.start, band.end) + 2
  const tight = gaps.reduce((a, b) => (b.gap < a.gap ? b : a))
  const read = hover === null ? tight : gaps.reduce((a, b) => (Math.abs(b.t - hover) < Math.abs(a.t - hover) ? b : a))
  const under = trees.length ? 'the tallest tree' : 'the ground'
  const metres = (t: number) => t * profile.length
  const steps = Array.from({ length: 41 }, (_, i) => i / 40)
  const curve = (drop = 0) => steps.map((t) => ({ x: metres(t), y: wire(t) - drop }))
  const layers: Layer[] = [
    ...(trees.length
      ? ([
          {
            kind: 'area',
            name: 'Example envelope',
            span: '6 m below the wire',
            color: '#ff5a4d',
            opacity: 0.14,
            points: steps.map((t) => ({ x: metres(t), y: wire(t), to: wire(t) - 6 })),
          },
          { kind: 'line', color: '#ff5a4d', size: 1, dash: [2, 4], points: curve(6) },
        ] satisfies Layer[])
      : []),
    {
      kind: 'area',
      name: 'Ground',
      color: '#2a2d2c',
      print: '#57534e',
      points: ground.map((row) => ({ x: metres(row.t), y: row.z })),
    },
    {
      kind: 'trees',
      name: 'Tallest tree',
      span: 'top to ground',
      color: '#7fb07a',
      print: '#4d7c0f',
      points: trees.map((tree) => ({ x: metres(tree.t), y: tree.z, to: groundAt(tree.t) })),
    },
    { kind: 'line', name: 'Wire', color: '#fff6de', print: '#b45309', points: curve() },
    {
      kind: 'dots',
      name: 'Laser returns',
      color: '#7fc4ff',
      print: '#2563eb',
      size: 2.4,
      points: returns.map((point) => ({ x: metres(point.t), y: point.z })),
    },
    {
      kind: 'stems',
      color: '#ffffff',
      size: 1.4,
      points: [{ x: metres(read.t), y: read.z, to: read.z + read.gap }],
    },
  ]
  const words = (row: (typeof gaps)[number]) => `${row.gap.toFixed(1)} m from the wire to ${under}`
  return (
    <>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: `${name}, ${trees.length ? 'clearance' : 'wire'} profile`,
            xLabel: 'Along the span (m)',
            unit: 'Elevation (m)',
            layers,
          })
        }
      >
        <CorridorPlot
          label={`${name}: least clearance ${tight.gap.toFixed(1)} m between the wire and ${under}`}
          layers={layers}
          x={[0, profile.length]}
          y={[low, high]}
          height={190}
          stops={gaps.map((row) => metres(row.t))}
          cursorRule={false}
          onCursor={(at) => setHover(at === null ? null : at / profile.length)}
          describe={(at) => {
            const row = gaps.find((row) => metres(row.t) === at)
            return row ? `${Math.round(row.t * 100)}% along: ${words(row)}` : `Tightest point: ${words(tight)}`
          }}
        />
      </FigureMenu>

      <p className="tw-legend">
        {hover === null ? 'Tightest point' : `${Math.round(read.t * 100)}% along`}: {read.gap.toFixed(1)} m from the
        wire to {under}.{' '}
        {trees.length
          ? 'The red band is a 6 m envelope, an example value. Tree stems are drawn for reading, not scanned.'
          : 'Blue dots are laser returns on the wire; the line is the curve fitted to them.'}
      </p>
    </>
  )
}

/** Every scanned span of a line side by side. */
export function Clearance({ supports }: { supports: TwinSupports }) {
  const spans = supports.route.flatMap((_, index) => {
    const profile = supports.profile?.(index)
    return profile ? [{ index, profile }] : []
  })
  const [at, setAt] = useState(() =>
    spans.reduce((best, span, i) => (least(span.profile) < least(spans[best].profile) ? i : best), 0),
  )
  const { profile } = spans[at]
  return (
    <Section title={profile.trees.length ? 'Clearance profile' : 'Wire profile'} detail={`measured, ${profile.taken}`}>
      <div className="tw-spanpick" role="group" aria-label="Span">
        {spans.map((span, i) => (
          <button key={span.index} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>
            Span {span.index + 1}
            <small>
              {span.profile.trees.length
                ? `${least(span.profile).toFixed(1)} m`
                : `${span.profile.length.toFixed(0)} m`}
            </small>
          </button>
        ))}
      </div>
      <SpanChart key={at} profile={profile} name={`Span ${spans[at].index + 1}`} />
    </Section>
  )
}
