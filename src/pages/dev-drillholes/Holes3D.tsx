import { useEffect, useRef } from 'react'
import { mountHolesScene, type SceneHole } from './holesScene'

export function Holes3D({
  holes,
  selected,
  onSelect,
}: {
  holes: readonly SceneHole[]
  selected: string
  onSelect: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const choose = useRef(onSelect)
  useEffect(() => {
    choose.current = onSelect
  })
  useEffect(() => {
    const element = box.current
    if (!element || !holes.length) return
    try {
      return mountHolesScene(element, holes, selected, (id) => choose.current(id))
    } catch {
      // No WebGL left for another canvas: the log beside it still reads.
      element.textContent = 'This browser could not draw the 3D view.'
      return () => {
        element.textContent = ''
      }
    }
  }, [holes, selected])
  return (
    <div
      ref={box}
      role="img"
      aria-label={`${holes.length} drillholes in 3D`}
      className="min-h-64 flex-1 cursor-grab overflow-hidden text-sm text-muted-foreground [&_canvas]:block"
    />
  )
}
