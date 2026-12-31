import { FigureMenu } from '@/components/FigureMenu'
import { sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { levelColors, type TwinCondition } from './model'
import { Section } from './parts'
import { slopeGround } from './slope'
import { useTwin } from './store'

/** The slope a condition is about: the ground across the pipe, and the part of it that would move. */
export function SlopeSection({ condition }: { condition: TwinCondition }) {
  const { site, live } = useTwin()
  const ground = slopeGround(site, condition)
  if (!ground) return null
  const { section, crest, toe, fall, steepness, km } = ground
  const color = levelColors[live(condition).level]
  const heights = section.map(({ height }) => height)
  const [low, high] = [Math.min(...heights) - 12, Math.max(...heights) + 10]
  const [left, right] = [Math.min(crest, toe), Math.max(crest, toe)]
  const surface = section.map(({ offset, height }) => ({ x: offset, y: height }))
  const moving = surface.filter(({ x }) => x >= left && x <= right)
  const pipe = section.find(({ offset }) => offset === 0)!
  const layers: Layer[] = [
    { kind: 'area', color: '#1d2021', points: surface },
    { kind: 'line', name: 'Ground', color: '#8c9196', print: '#57534e', size: 1.4, points: surface },
    { kind: 'line', name: 'The slope in question', color, print: '#b45309', size: 3, points: moving },
    { kind: 'dots', name: 'Pipe', color: '#ffc4d8', print: '#be185d', size: 5, points: [{ x: 0, y: pipe.height }] },
  ]
  const title = `Ground across ${condition.place}`
  const side = (offset: number) =>
    offset === 0 ? 'At the pipe' : `${Math.abs(offset)} m ${offset < 0 ? 'left' : 'right'}`
  return (
    <Section title="The slope in question" detail={`${Math.round(steepness)}° at the pipe`}>
      <FigureMenu
        build={() =>
          sectionFigure({ title, xLabel: 'Offset from the pipe (m, left is negative)', unit: 'Elevation (m)', layers })
        }
      >
        <CorridorPlot
          label={`${title}, falling ${Math.round(fall)} m`}
          layers={layers}
          x={[-200, 200]}
          y={[low, high]}
          height={120}
          inset={{ left: 0, right: 0, bottom: 18 }}
          xAxis={{
            ticks: [
              { value: -200, label: '200 m left', anchor: 'start' },
              { value: 0, label: 'Pipe' },
              { value: 200, label: '200 m right', anchor: 'end' },
            ],
          }}
          stops={section.map(({ offset }) => offset)}
          describe={(at) => {
            const row = section.find(({ offset }) => offset === (at ?? 0)) ?? pipe
            return `${side(row.offset)}: ${row.height.toFixed(0)} m up`
          }}
        />
      </FigureMenu>
      <p>
        The ground falls {Math.round(fall)} m, from {Math.abs(crest)} m uphill of the pipe to {Math.abs(toe)} m below
        it. If it slides, it takes the pipe with it. The factor of safety is its strength over the pull on it: below 1,
        it slides.
      </p>
      <p className="tw-legend">
        Outlined on the map, with arrows downhill. Heights are from the terrain tiles, read across the line at km{' '}
        {km.toFixed(1)}. How far the slope runs along the line is assumed.
      </p>
    </Section>
  )
}
