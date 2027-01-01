import { useId, useMemo } from 'react'
import { LiveLine, Point, Rect } from '@/lib/chartMarks'
import { clippedPath } from '../../../../vendor/graph-kit/src/report-core'
import type { FloorLine, XY } from '../indoorLevels'
import { turnColour, walkFrame } from './walkShapesData'

/** A plan view of the network line. Floor changes interrupt the drawing, never adding a diagonal shortcut. */
export function WalkDiagram({
  line,
  colour,
  chord,
  metresAcross,
  gridStep,
  links,
  turns,
}: {
  line: readonly FloorLine[]
  colour: string
  chord?: boolean
  metresAcross?: number
  gridStep?: number
  links?: readonly (readonly XY[])[]
  turns?: FloorLine['points']
}) {
  const grid = useId()
  const frame = useMemo(() => walkFrame(line), [line])
  const scale = frame ? 200 / Math.max(frame.metresAcross, metresAcross ?? 0) : 1
  const network = useMemo(() => {
    if (!links || !frame) return
    // Clip in metres so the drawing only carries nearby paths, even on a campus-wide floor.
    const { x, z } = frame
    const box = { left: x - 112 / scale, right: x + 112 / scale, top: z - 82 / scale, bottom: z + 82 / scale }
    return links.map((points) => clippedPath(points, box, String)).join('')
  }, [links, frame, scale])
  if (!frame) return null
  const xy = ([x, z]: number[]) => ({ x: 112 + (x - frame.x) * scale, y: 82 + (z - frame.z) * scale })
  const start = xy(frame.start)
  const end = xy(frame.end)
  const step = gridStep && gridStep * scale
  return (
    <svg aria-hidden="true" viewBox="0 0 224 164" className="block w-full">
      {step && (
        <>
          <defs>
            <pattern id={grid} width={step} height={step} patternUnits="userSpaceOnUse">
              <path
                d={`M0 ${step}V0H${step}`}
                fill="none"
                stroke="currentColor"
                strokeOpacity={0.09}
                strokeWidth={1.5}
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${grid})`} />
        </>
      )}
      {network && (
        <path
          d={network}
          fill="none"
          transform={`translate(112 82) scale(${scale}) translate(${-frame.x} ${-frame.z})`}
          vectorEffect="non-scaling-stroke"
          stroke="currentColor"
          strokeOpacity={0.22}
        />
      )}
      {chord && (
        <LiveLine
          points={[start, end]}
          className="stroke-muted-foreground [vector-effect:non-scaling-stroke]"
          strokeWidth={1.5}
          strokeDasharray="4 4"
        />
      )}
      {line.map((leg, i) => (
        <LiveLine
          key={i}
          points={leg.points.map(xy)}
          stroke={colour}
          strokeDasharray={leg.storey !== line[0].storey ? '4 5' : undefined}
          strokeWidth={3}
          className="[vector-effect:non-scaling-stroke]"
        />
      ))}
      <g fill="currentColor" className="stroke-card" strokeWidth={1.5}>
        <Point cx={start.x} cy={start.y} r={5} />
        <Rect x={end.x - 5} y={end.y - 5} width={10} height={10} />
        {/* A turn can be less than a metre from the door. Keep its marker visible over the start. */}
        {turns?.map((point, i) => {
          const { x, y } = xy(point)
          return <Point key={i} cx={x} cy={y} r={3.3} fill={turnColour} strokeWidth={1} />
        })}
      </g>
    </svg>
  )
}
