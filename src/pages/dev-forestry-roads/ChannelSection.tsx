import { useMemo } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { SECTION_TIP, sectionFigure, SectionPlot, valueAt, type Layer } from '@/lib/section'
import type { BankfullReading } from './culverts/naturalChannel'

const trim = (value: number, digits = 2) => String(Number(value.toFixed(digits)))
const HOW = 'Left bank (looking downstream) on the left; vertical scale exaggerated'

/** The sampled section, gaps left open, with the bankfull waterline. */
export function ChannelSection({ reading }: { reading: BankfullReading }) {
  const { stageM: stage, leftBankOffsetM: left, rightBankOffsetM: right, thalweg, widthM } = reading
  const { samples } = reading.section
  const section = useMemo(() => {
    const heights = samples.flatMap((s) => (s.elevationM === null ? [] : [s.elevationM]))
    if (heights.length < 2) return null
    const ground = samples.map((s) => ({ x: s.offsetM, y: s.elevationM }))
    const layers: Layer[] = [
      ...(stage !== null && left !== null && right !== null
        ? [
            {
              kind: 'line',
              name: 'Candidate bankfull',
              color: 'hsl(var(--primary))',
              print: '#0d9488',
              size: 1.5,
              points: [left, right].map((x) => ({ x, y: stage })),
            } satisfies Layer,
          ]
        : []),
      {
        kind: 'line',
        name: 'Ground',
        color: 'hsl(var(--foreground))',
        print: '#a07845',
        size: 1.25,
        points: ground,
        title: HOW,
      },
      ...(thalweg
        ? [
            {
              kind: 'dots',
              name: 'Lowest point',
              color: 'hsl(var(--primary))',
              print: '#be123c',
              size: 2.5,
              points: [{ x: thalweg.offsetM, y: thalweg.elevationM }],
            } satisfies Layer,
          ]
        : []),
    ]
    const low = Math.min(...heights),
      high = Math.max(...heights, stage ?? -Infinity)
    // A little room, so the lowest and highest ground keep their full line width.
    const pad = (high - low) * 0.03
    const y: [number, number] = [low - pad, high + pad]
    return { ground, layers, stops: samples.map((s) => s.offsetM), x: spanOf(samples.map((s) => s.offsetM)), y }
  }, [samples, stage, left, right, thalweg])
  if (!section) return null
  const label =
    stage === null
      ? 'Sampled channel section'
      : `Sampled channel section with the candidate bankfull line ${trim(widthM!, 1)} m wide`
  const read = (x: number) => {
    const y = valueAt(section.ground, x)
    if (y === null) return ['No terrain sample']
    const inside = stage !== null && left !== null && right !== null && x >= left && x <= right && y < stage
    return [`${trim(y)} m`, ...(inside ? [`${trim(stage - y)} m below bankfull`] : [])]
  }
  const place = (x: number) =>
    Math.abs(x) < 0.005 ? 'Centre' : `${trim(Math.abs(x), 1)} m ${x < 0 ? 'left' : 'right'}`
  return (
    <FigureMenu
      build={() =>
        sectionFigure({
          title: 'Channel section',
          xLabel: 'Offset looking downstream (m)',
          unit: 'Elevation (m)',
          description: 'Sampled from the terrain. Missing samples leave gaps.',
          layers: section.layers,
        })
      }
    >
      <SectionPlot
        label={label}
        layers={section.layers}
        x={section.x}
        y={section.y}
        height={(width) => Math.round(Math.min(130, Math.max(72, width * 0.3)))}
        inset={INSET}
        stops={section.stops}
        readings={(x) => [{ y: valueAt(section.ground, x), color: 'hsl(var(--foreground))' }]}
        describe={(x) => (x === null ? HOW : `${place(x)}: ${read(x).join(', ')}`)}
        tipClassName={SECTION_TIP}
        tip={(x) => (
          <>
            <p className="font-medium">{place(x)}</p>
            {read(x).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </>
        )}
      />
    </FigureMenu>
  )
}

const INSET = { top: 5, right: 5, bottom: 5, left: 5 }
const spanOf = (xs: readonly number[]): [number, number] => [xs[0], xs[xs.length - 1]]
