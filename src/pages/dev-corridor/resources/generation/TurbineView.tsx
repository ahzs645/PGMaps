import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, RotateCw, StepForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { fmt } from '../model'
import { dimensions, projectTurbine, turbineMesh, type Turbine } from './turbine'
import './generation.css'

// The sidebar holds the same 0–200 m ruler for every BC machine. A horizontal
// orbit shows both sides of the housing without foreshortening its height.
const floor = 213
const centre = 130
const degrees = (angle: number) => ((angle % 360) + 360) % 360

export function TurbineView({ turbine }: { turbine: Turbine }) {
  const size = dimensions(turbine)
  if (!size) return <p className="rc-muted">No usable hub height or rotor diameter for this turbine.</p>
  return <View key={turbine.name} size={size} turbine={turbine} />
}

function View({ turbine, size }: { turbine: Turbine; size: NonNullable<ReturnType<typeof dimensions>> }) {
  const { hub, radius, top, area } = size
  const mesh = useMemo(() => turbineMesh({ hub, radius, top, area }), [hub, radius, top, area])
  const [yaw, setYaw] = useState(32)
  const [phase, setPhase] = useState(0)
  const [playing, setPlaying] = useState(false)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const drag = useRef({ x: 0, yaw: 0 })
  const canvas = useRef<SVGSVGElement>(null)
  const { faces, centre: axis, widthRatio } = projectTurbine(mesh, yaw, phase)
  const spinning = playing && !reduced
  if (playing && reduced) setPlaying(false)
  useEffect(() => {
    if (!spinning) return
    let frame = 0
    let last = 0
    const stop = () => setPlaying(false)
    const advance = (time: number) => {
      if (document.hidden) return stop()
      if (last && time - last >= 1000 / 24) {
        // One illustrative turn per 12 seconds. No wind or RPM feed.
        const elapsed = Math.min(time - last, 100)
        setPhase((current) => degrees(current + elapsed * 0.03))
        last = time
      } else if (!last) last = time
      frame = requestAnimationFrame(advance)
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) stop()
          })
    if (canvas.current) observer?.observe(canvas.current)
    document.addEventListener('visibilitychange', stop)
    frame = requestAnimationFrame(advance)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', stop)
    }
  }, [spinning])
  return (
    <figure className="rc-turbine" aria-label={'Turbine model · ' + turbine.name}>
      <figcaption>
        <strong>{turbine.name} · 3D</strong>
        <span>Rotor Ø {fmt(turbine.rotor)} m</span>
      </figcaption>
      <svg
        ref={canvas}
        viewBox="0 0 278 226"
        role="img"
        aria-label={
          'Maximum tip height ' + fmt(top) + ' m. Hub height ' + fmt(hub) + ' m. View ' + Math.round(yaw) + '°.'
        }
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          drag.current = { x: e.clientX, yaw }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          setYaw(degrees(drag.current.yaw + (e.clientX - drag.current.x) * 1.4))
        }}
      >
        {[0, 50, 100, 150, 200].map((m) => (
          <g key={m} transform={'translate(0 ' + (floor - m) + ')'}>
            <text x="33" y="4" textAnchor="end" fill="#95acba">
              {m} m
            </text>
            <path d="M39 0H210" stroke="#96b7c8" opacity={m ? 0.17 : 0.57} />
          </g>
        ))}
        <g transform={'translate(' + centre + ' ' + floor + ') scale(1 -1)'}>
          <ellipse
            cx={axis}
            cy={hub}
            rx={radius * widthRatio}
            ry={radius}
            fill="#68cfdf"
            fillOpacity=".055"
            stroke="#82e6d6"
            strokeWidth=".8"
            strokeDasharray="3 3"
          />
          {faces.map((f, i) => (
            <polygon key={i} points={f.points} fill={f.fill} stroke={f.fill} strokeWidth=".24" />
          ))}
        </g>
        {(
          [
            [top, 'MAX TIP'],
            [hub, 'HUB'],
          ] as const
        ).map(([m, label]) => (
          <g key={label} transform={'translate(0 ' + (floor - m) + ')'}>
            <path d={'M' + (centre + axis + 4) + ' 0H210'} stroke="#82e6d6" strokeWidth=".7" opacity=".6" />
            <circle cx="210" r="1.7" fill="#82e6d6" />
            <text x="218" y="-2" fill="#99b5c3" fontSize="10">
              {label}
            </text>
            <text x="218" y="12" fill="#c5fff5" fontSize="12">
              {fmt(m)} m
            </text>
          </g>
        ))}
      </svg>
      <div>
        <Button size="icon-field" variant="ghost" aria-label="Orbit left" onClick={() => setYaw(degrees(yaw - 30))}>
          <RotateCcw />
        </Button>
        <Button size="field" variant="outline" onClick={() => setYaw(0)}>
          Front
        </Button>
        <Button size="icon-field" variant="ghost" aria-label="Orbit right" onClick={() => setYaw(degrees(yaw + 30))}>
          <RotateCw />
        </Button>
        <Button
          size="icon-field"
          variant="outline"
          aria-label="Step rotor 15 degrees"
          title="Step rotor 15°"
          onClick={() => {
            setPlaying(false)
            setPhase(degrees(phase + 15))
          }}
        >
          <StepForward />
        </Button>
        <Button
          size="field"
          variant="outline"
          disabled={reduced}
          aria-pressed={spinning}
          onClick={() => setPlaying(!playing)}
        >
          {spinning ? <Pause /> : <Play />}
          {spinning ? 'Pause' : 'Spin'}
        </Button>
      </div>
      <p className="rc-muted">
        Drag to orbit. The blades sweep {fmt(Math.round(area))} m². NRCan supplies hub height and rotor diameter. Shape,
        orientation and motion are illustrative.
        {reduced && ' Reduced motion is on. Use the step button.'}
      </p>
    </figure>
  )
}
