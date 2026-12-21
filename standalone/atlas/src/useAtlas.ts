import { useEffect, useMemo, useRef, useState } from 'react'
import {
  anchored,
  atlasZoom,
  bounds,
  clamp,
  home,
  screen,
  type AtlasModel,
  world,
  type Frame,
  type Camera,
} from './model'
import type { Control } from './gestures'

export function useAtlas(frame: Frame, { startPoint, startZoom = 1, makeScene }: AtlasModel) {
  const initial = useMemo(
    () => ({ cam: { ...home, zoom: startZoom }, point: startPoint, pinned: false }),
    [startPoint, startZoom],
  )
  const { w, h } = frame
  const live = useRef(initial)
  const [state, setState] = useState(initial)
  const raf = useRef<number | undefined>(undefined)
  const { cam, point } = state
  const control = useMemo<Control>(() => {
    const f = { w, h }
    // Process the latest gesture sample once per frame, independent of the card count.
    function commit(next: typeof initial) {
      live.current = next
      if (raf.current === undefined)
        raf.current = requestAnimationFrame(() => {
          raf.current = undefined
          setState(live.current)
        })
    }
    return {
      frame: f,
      camera: () => live.current.cam,
      point: () => live.current.point,
      move(next: Camera) {
        const prev = live.current,
          newCam = bounds(next, f)
        const p = screen(prev.point, newCam, f)
        const off = p.x < 0 || p.x > w || p.y < 0 || p.y > h
        // Follow the screen position during a pan unless the user has pinned a tract.
        const pos = screen(prev.point, prev.cam, f)
        const sameZoom = Math.abs(prev.cam.zoom - newCam.zoom) < 0.00001
        const nextPoint = !prev.pinned && (off || sameZoom) ? world(pos, newCam, f) : prev.point
        commit({ ...prev, cam: newCam, point: nextPoint })
      },
      inspect(p, action) {
        const prev = live.current
        if (action === 'hover' && prev.pinned) return
        const pixel = screen(p, prev.cam, f)
        const point = world({ x: clamp(pixel.x, 0, w), y: clamp(pixel.y, 0, h) }, prev.cam, f)
        const pinned = action === 'pin' && !prev.pinned
        commit({ ...prev, point, pinned })
      },
      reset: () => commit(initial),
      release: () => {
        const prev = live.current,
          p = screen(prev.point, prev.cam, f)
        const outside = p.x < 0 || p.x > w || p.y < 0 || p.y > h
        commit({ ...prev, point: outside ? { x: prev.cam.x, y: prev.cam.y } : prev.point, pinned: false })
      },
    }
  }, [w, h, initial])
  useEffect(
    () => () => {
      if (raf.current !== undefined) cancelAnimationFrame(raf.current)
    },
    [],
  )
  useEffect(() => {
    const prev = live.current
    const c = bounds(prev.cam, control.frame)
    const p = screen(prev.point, c, control.frame)
    const outside = p.x < 0 || p.x > w || p.y < 0 || p.y > h
    const next = outside ? bounds({ ...prev.point, zoom: c.zoom }, control.frame) : c
    if (next.x !== prev.cam.x || next.y !== prev.cam.y) {
      live.current = { ...prev, cam: next }
      setState(live.current)
    }
  }, [control, w, h])
  // Use a buffered image while the camera moves. Rebuild at rest or before its edge appears.
  const [base, setBase] = useState(cam)
  const ratio = cam.zoom / base.zoom
  const offset = screen(base, cam, frame)
  const outside =
    Math.abs(offset.x - w / 2) > w * (ratio * 0.76 - 0.51) || Math.abs(offset.y - h / 2) > h * (ratio * 0.76 - 0.51)
  const rendered = outside || ratio > 1.6 ? cam : base
  useEffect(() => {
    if (rendered !== base) {
      setBase(rendered)
      return
    }
    if (cam !== base) {
      const t = setTimeout(() => setBase(cam), 140)
      return () => clearTimeout(t)
    }
  }, [base, rendered, cam])
  const scene = useMemo(() => makeScene(rendered, { w, h }), [rendered, w, h, makeScene])
  // Read the live camera on every press. Two taps can arrive before
  // the next rendered frame, and both must keep the selected point fixed.
  function step(factor: number) {
    const a = control.point()
    const c = control.camera()
    control.move(anchored(a, screen(a, c, frame), c.zoom * factor, frame))
  }
  const zoom = {
    label: Math.round((cam.zoom * 100) / startZoom) + '%',
    canZoomOut: cam.zoom > atlasZoom.min,
    canZoomIn: cam.zoom < atlasZoom.max,
    out: () => step(1 / atlasZoom.step),
    in: () => step(atlasZoom.step),
  }
  return { ...state, control, scene, zoom, spot: screen(point, cam, frame) }
}
