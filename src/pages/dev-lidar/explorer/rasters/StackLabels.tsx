import { useLayoutEffect, useRef } from 'react'
import type { PointSceneHandle, SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { gridBounds } from './products'
import { shortLabel } from './StackReading'
import type { RasterStack } from './useRasterStack'

/** Name each sheet beside its leftmost visible corner, using the projection of the scene itself. */
export function StackLabels({
  scene,
  camera,
  rasters,
  shift,
}: {
  scene: ReadonlyRef<PointSceneHandle>
  camera: SceneCamera
  rasters: RasterStack
  shift: [number, number, number]
}) {
  const holder = useRef<HTMLDivElement>(null)
  const refresh = useRef<(() => void) | undefined>(undefined)
  const { frame, stack, sheets, active } = rasters
  useLayoutEffect(() => {
    const container = holder.current
    if (!container || !frame || !stack) return
    const place = () => {
      // Read every position and width before writing styles, so a drag lays out once.
      const height = container.clientHeight
      const tags = container.querySelectorAll<HTMLElement>('[data-sheet]')
      const transforms = new Map<HTMLElement, string>()
      const used: number[] = []
      for (const tag of tags) {
        const sheet = sheets.find(({ id }) => id === tag.dataset.sheet)
        const base = sheet && stack.bases.get(sheet.id)
        if (base === undefined || Math.abs(camera.elevation) > 74) continue
        const { left, right, bottom, top: north } = gridBounds(frame, sheet?.grid)
        const visible = [
          [left, bottom],
          [right, bottom],
          [left, north],
          [right, north],
        ].flatMap(([x, y]) => {
          const at = scene.current?.project([x + shift[0], y + shift[1], base + shift[2]])
          return at ? [at] : []
        })
        if (!visible.length) continue
        const [x, y] = visible.sort((a, b) => a[0] - b[0])[0]
        const top = Math.max(4, Math.min(height - 24, y - 12))
        if (used.some((v) => Math.abs(v - top) < 24)) continue
        used.push(top)
        transforms.set(tag, `translate(${Math.max(6, x - tag.offsetWidth - 6)}px,${top}px)`)
      }
      for (const tag of tags) {
        const transform = transforms.get(tag)
        tag.style.visibility = transform ? 'visible' : 'hidden'
        if (transform) tag.style.transform = transform
      }
    }
    refresh.current = place
    place()
  }, [camera, frame, scene, sheets, stack, shift])
  useLayoutEffect(() => {
    if (!holder.current) return
    const observer = new ResizeObserver(() => refresh.current?.())
    observer.observe(holder.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={holder} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {sheets
        .filter((sheet) => sheet.visible)
        .map((sheet) => (
          <span
            key={sheet.id}
            data-sheet={sheet.id}
            className={
              'absolute left-0 top-0 max-w-[80px] truncate rounded px-2 py-1 text-[10px] font-semibold tracking-wide shadow ' +
              (sheet === active ? 'bg-teal-200 text-teal-950' : 'bg-[#142d40] text-slate-100 ring-1 ring-slate-400/40')
            }
          >
            {shortLabel(sheet)}
          </span>
        ))}
    </div>
  )
}
