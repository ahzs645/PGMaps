import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useRef, useState } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { useElementSize } from '@/hooks/useElementSize'
import type { SpanProfile, TwinSupports } from './model'
import { Section } from './parts'

const least = (profile: SpanProfile) => Math.min(...profile.trees.map((tree) => tree.gap))

/** One scanned span from the side: its middle wire, the ground, and what the laser found between them. */
export function SpanChart({ profile, name }: { profile: SpanProfile; name: string }) {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box, { initial: { width: 320, height: 190 } })
  const height = 190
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
  const x = (t: number) => 4 + t * (width - 8)
  const y = (z: number) => 6 + (1 - (z - low) / (high - low)) * (height - 12)
  const curve = (drop: number) =>
    Array.from(
      { length: 41 },
      (_, i) => `${i ? 'L' : 'M'}${x(i / 40).toFixed(1)} ${y(wire(i / 40) - drop).toFixed(1)}`,
    ).join('')
  const tight = gaps.reduce((a, b) => (b.gap < a.gap ? b : a))
  const read = hover === null ? tight : gaps.reduce((a, b) => (Math.abs(b.t - hover) < Math.abs(a.t - hover) ? b : a))
  const under = trees.length ? 'the tallest tree' : 'the ground'
  return (
    <>
      <FigureMenu
        build={() => {
          const metres = (t: number) => t * profile.length
          return plots.lines(
            `${name}, ${profile.trees.length ? 'clearance' : 'wire'} profile`,
            'Along the span (m)',
            'm',
            [
              {
                name: 'Wire',
                color: '#b45309',
                points: Array.from({ length: 41 }, (_, i) => [metres(i / 40), wire(i / 40)]),
              },
              { name: 'Ground', color: '#57534e', points: ground.map((row) => [metres(row.t), row.z]) },
              ...(trees.length
                ? [
                    {
                      name: 'Tallest tree',
                      color: '#4d7c0f',
                      points: trees.map((tree) => [metres(tree.t), tree.z] as const),
                    },
                  ]
                : []),
            ],
          )
        }}
      >
        <div
          ref={box}
          className="tw-cross"
          style={{ height }}
          onPointerMove={(event) => {
            const { left, width: wide } = event.currentTarget.getBoundingClientRect()
            setHover((event.clientX - left) / wide)
          }}
          onPointerLeave={() => setHover(null)}
        >
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${name}: least clearance ${tight.gap.toFixed(1)} m between the wire and ${under}`}
          >
            {trees.length > 0 && (
              <>
                <path
                  d={`${curve(0)}${Array.from({ length: 41 }, (_, i) => `L${x(1 - i / 40).toFixed(1)} ${y(wire(1 - i / 40) - 6).toFixed(1)}`).join('')}Z`}
                  fill="#ff5a4d"
                  opacity={0.14}
                />
                <path d={curve(6)} fill="none" stroke="#ff5a4d" strokeDasharray="2 4" />
              </>
            )}
            <path
              d={`M${ground.map((row) => `${x(row.t).toFixed(1)} ${y(row.z).toFixed(1)}`).join('L')}L${x(1)} ${height}L${x(0)} ${height}Z`}
              fill="#2a2d2c"
            />
            {trees.map((tree) => (
              // A crown drawn from the measured top down to the ground.
              <g key={tree.t} fill="#7fb07a">
                <path d={`M${x(tree.t)} ${y(tree.z)}V${y(groundAt(tree.t))}`} stroke="#4c6b4a" />
                <circle cx={x(tree.t)} cy={y(tree.z)} r={3} opacity={0.95} />
                <circle cx={x(tree.t) - 2.5} cy={y(tree.z) + 5} r={3.4} opacity={0.6} />
                <circle cx={x(tree.t) + 2.5} cy={y(tree.z) + 7} r={3.4} opacity={0.6} />
              </g>
            ))}
            <path d={curve(0)} fill="none" stroke="#fff6de" strokeWidth={2} />
            {returns.map((point) => (
              <circle key={point.t} cx={x(point.t)} cy={y(point.z)} r={2.4} fill="#7fc4ff" />
            ))}
            <path d={`M${x(read.t)} ${y(read.z)}V${y(read.z + read.gap)}`} stroke="#fff" strokeWidth={1.4} />
          </svg>
        </div>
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
