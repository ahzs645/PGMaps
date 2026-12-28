import { useCallback, useEffect, useRef, type CSSProperties } from 'react'
import { type Options, type View, type Command } from '@/lib/cloudburst/model'
import { tilt } from '@/lib/cloudburst/navigation'
import { mount, type Report } from './scene'

export type { Report }
export type Request = { id: number; action: Command }
export const paper = 'radial-gradient(ellipse at 48% 40%, #fff9e8 0%, #f2e9d3 67%, #e3d8c1 100%)'
const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }
export function CloudCanvas({
  options,
  initial,
  request,
  onReport,
}: {
  options: Options
  initial: View
  request?: Request
  onReport: (report: Report) => void
}) {
  const surface = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const compass = useRef<HTMLButtonElement>(null)
  const handle = useRef<ReturnType<typeof mount> | null>(null)
  const latest = useRef({ options, initial, onReport })
  const drag = useRef<{ start: number; angle: number } | null>(null)
  const angle = useRef(0)
  useEffect(() => {
    latest.current = { options, initial, onReport }
  })
  const connect = useCallback(() => {
    try {
      handle.current = mount(
        surface.current!,
        overlay.current!,
        latest.current.initial,
        latest.current.options,
        (status) => {
          if (status.reading && compass.current) {
            angle.current = status.reading.angle
            compass.current.style.transform =
              'rotate(' + Math.atan2(-Math.sin(angle.current), tilt * Math.cos(angle.current)) + 'rad)'
          }
          latest.current.onReport(status)
        },
      )
    } catch {
      latest.current.onReport({ loading: false, error: '3D terrain requires WebGL 2. Check hardware acceleration.' })
    }
  }, [])
  useEffect(() => {
    connect()
    return () => {
      handle.current?.dispose()
      handle.current = null
    }
  }, [connect])
  useEffect(() => {
    handle.current?.configure(options)
  }, [options])
  const sent = useRef(0)
  useEffect(() => {
    if (request && sent.current !== request.id) {
      sent.current = request.id
      if (!handle.current && request.action === 'retry') connect()
      else handle.current?.command(request.action)
    }
  }, [request, connect])
  return (
    <>
      <canvas
        ref={surface}
        tabIndex={0}
        data-cloud-terrain
        aria-label="3D rain map. Drag to pan. Hold still for rain or use Space. Arrow keys pan, plus and minus zoom, N faces north."
        style={{
          ...fill,
          touchAction: 'none',
          cursor: 'grab',
          filter: 'drop-shadow(0 18px 15px #694c2333)',
          WebkitTouchCallout: 'none',
        }}
      />
      <canvas ref={overlay} aria-hidden style={{ ...fill, pointerEvents: 'none' }} />
      <button
        ref={compass}
        type="button"
        aria-label="Face north"
        title="Drag to rotate · Press for north"
        style={{
          position: 'absolute',
          right: 'var(--cloud-compass-right, 2%)',
          top: 'var(--cloud-compass-top, 8%)',
          border: 0,
          background: 'none',
          padding: 0,
          color: '#344e46',
          width: 54,
          height: 54,
          cursor: 'grab',
          touchAction: 'none',
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { start: e.clientX, angle: angle.current }
        }}
        onPointerMove={(e) => {
          if (drag.current) handle.current?.turn(drag.current.angle - (e.clientX - drag.current.start) / 85)
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onPointerUp={(e) => {
          if (drag.current && Math.abs(e.clientX - drag.current.start) < 4) handle.current?.turn(0)
          drag.current = null
        }}
        onClick={(e) => {
          if (!e.detail) handle.current?.turn(0)
        }}
      >
        <svg viewBox="-27 -27 54 54" width="54" height="54" fill="currentColor" aria-hidden>
          <circle r="19" fill="none" stroke="currentColor" strokeOpacity=".35" strokeDasharray="1 4" />
          <path d="M0 -15 5 4 0 1 -5 4Z" />
          <path d="M0 16 4 5 0 3 -4 5Z" opacity=".36" />
          <text y="-17" fontFamily="system-ui" fontWeight="bold" fontSize="11" textAnchor="middle">
            N
          </text>
        </svg>
      </button>
    </>
  )
}
