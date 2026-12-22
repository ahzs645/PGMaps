import { moonLitPath } from './skyGeometry'
import { cn } from '@/lib/utils'

/** The Moon's disc with its lit part turned to the Sun, centred on `x`, `y`. */
export function SkyMoon({
  x,
  y,
  radius,
  litFraction,
  /** Which way the bright edge faces on the drawing, degrees clockwise from up. */
  tilt,
  stretch = 1,
  className,
}: {
  x: number
  y: number
  radius: number
  litFraction: number
  tilt: number
  /** Width over height, on a chart whose altitude scale is stretched. */
  stretch?: number
  className?: string
}) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${stretch.toFixed(3)} 1)`}>
      <circle
        r={radius}
        className={cn('fill-slate-700', className)}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={moonLitPath(radius, litFraction)}
        transform={`rotate(${(tilt - 90).toFixed(1)})`}
        className="fill-slate-100"
      />
    </g>
  )
}
