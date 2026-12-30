import { useId } from 'react'
import { sectionFrame, SectionLayers } from '@/lib/section'
import { clearance, type Frame } from './voyage'

// Elevation in metres relative to the surface. Horizontal positions are
// schematic. Keep the same scale for the water, hull and dimensions.
const section = sectionFrame({ width: 390, height: 154 }, [0, 1], [-30, 0], { top: 28, left: 0, bottom: 0, right: 0 })
const across = (y: number) => [
  { x: 0, y },
  { x: 1, y },
]
const water = across(0)
const surface = section.y(0)
const muted = 'hsl(var(--muted-foreground))'

export function VesselSection({ frame, draught }: { frame: Frame; draught: number }) {
  const id = useId()
  const { level, depth } = frame
  const bottom = across(-level - depth)
  const datum = section.y(-level)
  const keel = section.y(-draught)
  const bed = section.y(-level - depth)
  const gap = clearance(frame, draught)
  const arrow = 'url(#' + id + '-measure)'

  return (
    <svg
      className="voyage-section mx-auto block w-full shrink-0 rounded-md bg-muted/60"
      viewBox="0 0 390 154"
      role="img"
      aria-label={`Water level ${level.toFixed(1)} m above LAT, charted depth ${depth.toFixed(1)} m, draught ${draught.toFixed(1)} m`}
    >
      <defs>
        <pattern id={id + '-silt'} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <rect width="7" height="7" className="fill-stone-200 dark:fill-stone-800" />
          <path d="M0 0V7" className="stroke-stone-300 dark:stroke-stone-700" strokeWidth="2" />
        </pattern>
        <marker id={id + '-measure'} markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto-start-reverse">
          <path d="M0 0L6 3L0 6Z" className="fill-foreground" />
        </marker>
      </defs>
      <g className="text-sky-600 dark:text-sky-400">
        <SectionLayers
          frame={section}
          layers={[
            { kind: 'area', name: 'Water', points: water, color: 'currentColor', opacity: 0.15 },
            { kind: 'line', name: 'Surface', points: water, color: 'currentColor' },
            { kind: 'line', name: 'LAT', points: across(-level), color: muted, dash: [5, 4], size: 1 },
            { kind: 'area', name: 'Silt', points: bottom, color: `url(#${id}-silt)` },
            { kind: 'line', name: 'Riverbed', points: bottom, color: muted, size: 1.5 },
          ]}
        />
      </g>
      <g className="stroke-foreground" markerStart={arrow} markerEnd={arrow}>
        <path d={`M22 ${surface + 2}V${datum - 2}`} />
        <path d={`M22 ${datum + 2}V${bed - 2}`} />
        <path d={`M268 ${surface + 2}V${keel - 2}`} />
      </g>
      <g className="fill-foreground" fontSize="13">
        <text x="12" y="18">
          Water level <tspan fontWeight="600">+{level.toFixed(1)} m</tspan>
        </text>
        <text x="33" y={datum + 15} fontSize="11">
          LAT
        </text>
        <text x="33" y={datum + Math.max(32, (bed - datum) / 2 + 6)}>
          Depth <tspan fontWeight="600">{depth.toFixed(1)} m</tspan>
        </text>
        <text x="376" y="18" textAnchor="end">
          Draught <tspan fontWeight="600">{draught.toFixed(1)} m</tspan>
        </text>
      </g>
      <path
        d={`M153 19H237L228 ${keel - 4}Q227 ${keel} 221 ${keel}H169Q163 ${keel} 162 ${keel - 4}Z`}
        className="fill-orange-500 stroke-background dark:fill-orange-400"
        strokeWidth="1.6"
      />
      <path
        className="fill-slate-700 dark:fill-slate-200"
        d="M153 19H237L234 29H156Z M175 18V8H215V18Z M189 7V1H195V7Z"
      />
      <path className="stroke-background" strokeWidth="4" strokeDasharray="6 3" d="M180 13H211" />
      {gap > 1 && (
        <path
          className="stroke-success"
          strokeWidth="2"
          d={`M195 ${keel + 2}V${bed - 1} M189 ${keel + 2}H201 M189 ${bed - 1}H201`}
        />
      )}
      {gap <= 0 && (
        <text x="210" y={bed + 18} className="fill-danger" fontWeight="600" fontSize="14">
          Keel contact
        </text>
      )}
      {gap > 5 && (
        <text x="210" y={(keel + bed) / 2 + 5} className="fill-success" fontWeight="600" fontSize="14">
          {gap.toFixed(1)} m clear
        </text>
      )}
    </svg>
  )
}
