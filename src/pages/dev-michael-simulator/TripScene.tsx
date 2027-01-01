import type { DrylandBank } from '@/lib/trees/dryland'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import type { EnginePreference } from '@/lib/engines/chooseEngine'
import { Button } from '@/components/ui/button'
import { useAtomValue } from '@effect/atom-react'
import { hudAtom } from './state/trip'
import type { TripController } from './controller'
import type { Elevations } from './relief'
import { drawInset } from './chart'
import { position } from './core/drive'
import { replayAt } from './core/route'
import { createView, type RendererStatus } from './scene/view'

export interface LiveProps {
  driver: TripController
  grid: Elevations | null
}

export function TripScene({
  driver,
  grid,
  plants,
  loading,
  preference,
  report,
  retry,
}: LiveProps & {
  plants: DrylandBank | null
  loading: boolean
  preference: EnginePreference
  report: (r: RendererStatus) => void
  retry: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (loading || !box.current) return
    const host = box.current
    let view: ReturnType<typeof createView> | undefined
    let frame = 0
    let at = -1e4,
      revision = -1,
      awake = 0
    let width = 0,
      height = 0
    const failure = (error: unknown) => {
      setDrawn(true)
      report({
        name: 'Route only',
        reason: error instanceof Error ? error.message : 'Unable to draw the 3D view.',
        failure: true,
      })
      view?.dispose()
      view = undefined
    }
    const animate = () => {
      const now = performance.now()
      driver.frame(now)
      frame = requestAnimationFrame(animate)
      if (document.hidden || !view) return
      const resized = width !== host.clientWidth || height !== host.clientHeight
      width = host.clientWidth
      height = host.clientHeight
      if (driver.paused && !resized && at > 0) return
      const motion = driver.animating || resized || revision !== driver.revision
      if (motion) awake = now + 600
      if (now > awake && now - at < view.idleMs) return
      try {
        revision = driver.revision
        view.update(driver.rendering, now, driver.animating)
        if (at < 0) setDrawn(true)
        at = now
      } catch (error) {
        failure(error)
      }
    }
    try {
      view = createView(host, grid, plants, preference, report)
    } catch (error) {
      failure(error)
    }
    frame = requestAnimationFrame(animate)
    return () => {
      cancelAnimationFrame(frame)
      view?.dispose()
    }
  }, [driver, grid, plants, loading, preference, report, retry])
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const last = drag.current
    if (!last || last.id !== e.pointerId) return
    driver.look(e.clientX - last.x, e.clientY - last.y)
    last.x = e.clientX
    last.y = e.clientY
  }
  return (
    <>
      <div
        ref={box}
        className="ms-scene"
        aria-hidden="true"
        onPointerDown={down}
        onPointerMove={move}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onDoubleClick={driver.resetCamera}
      />
      {!drawn && (
        <div role="status" className="ms-boot">
          Loading Nevada…
        </div>
      )}
    </>
  )
}

export function DashMap({ driver, grid, full = false }: LiveProps & { full?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useAtomValue(hudAtom)
  const { width, height } = useElementSize(canvas)
  useEffect(() => {
    if (canvas.current) drawInset(canvas.current, grid, state.replay ? replayAt(state.time) : position(state.run), full)
  }, [width, height, state, grid, full])
  if (full) return <canvas ref={canvas} className="ms-full-chart" aria-label="Nevada trip overview" />
  return (
    <Button
      variant="ghost"
      className="ms-map"
      aria-label="Open route map"
      title="Route map (M)"
      onClick={() => driver.map()}
    >
      <canvas ref={canvas} aria-hidden="true" />
      <span className="ms-north" aria-hidden="true">
        N
      </span>
      <span className="ms-inset-caption">
        Route map <kbd>M</kbd>
      </span>
    </Button>
  )
}
