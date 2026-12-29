import { useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { fitCampus, original } from '../alignment'
import type { Campus } from '../campus'
import { venueFrame, venueOf, type DoorDisplay, type Storey } from '../mapFloors'
import { cameraStudio, crowdAt, walkersIn } from './cameraPicture'
import { during, emptied, type Story } from './scenario'
import { clockText, type Minutes } from './day'
import { witness, type Device } from './simulate'
import { useFloorScene } from './useFloorScene'

const doors: DoorDisplay = { showRooms: true, framePassages: false }
/** The time between pictures: about as many a second as a security camera takes. */
const GAP = 90
const SIZE = [640, 360] as const

/** The made-up pictures of one floor's cameras. The chosen one is large and the others are buttons under it. */
export function CameraWall({
  campus,
  storey,
  cameras,
  chosen,
  at,
  story,
  onChoose,
}: {
  campus: Campus
  storey: Storey
  cameras: readonly Device[]
  chosen?: string
  at: Minutes
  story: Story
  onChoose?: (id: string) => void
}) {
  const frame = useMemo(() => venueFrame(venueOf(storey), fitCampus(original)), [storey])
  const { scene, error } = useFloorScene(storey, true, { campus, frame, dark: false, doors })
  const still = useReducedMotion()
  const pictures = useRef(new Map<string, HTMLCanvasElement>())
  const studio = useRef<{ canvas: HTMLCanvasElement; take: NonNullable<ReturnType<typeof cameraStudio>> }>(undefined)

  const paint = useEffectEvent((id: string, seconds: number) => {
    const camera = cameras.find((c) => c.id === id)
    const canvas = pictures.current.get(id)
    const context = canvas?.getContext('2d')
    if (!camera?.sight || !canvas || !context) return
    const [w, h] = SIZE
    context.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    const lit = at >= 7 * 60 && at < 21 * 60
    if (camera.online && studio.current) {
      const leaving = story.id === 'fire' && at >= story.from && at < story.from + 8
      const called = story.id === 'fire' ? at >= story.from + 11 : at >= story.from + 12
      const there = during(story, at) && camera === witness(cameras, story)
      const intruder = story.id === 'forced' && there
      const responders = there && called && (story.id === 'fire' || story.id === 'forced')
      const count = responders ? 2 : intruder ? 1 : crowdAt(id, at, emptied(story, at), leaving, story.id === 'busy')
      studio.current.take.draw(camera.sight, walkersIn(id, camera.sight, count, seconds, { leaving, responders }))
      context.drawImage(studio.current.canvas, 0, 0, w, h)
      // Less colour by day, and none and less light at night. Not with `filter`, which Safari's canvas leaves out.
      const wash = (blend: GlobalCompositeOperation, ink: string) => {
        context.globalCompositeOperation = blend
        context.fillStyle = ink
        context.fillRect(0, 0, w, h)
        context.globalCompositeOperation = 'source-over'
      }
      wash('saturation', lit ? 'rgba(128,128,128,.25)' : '#808080')
      if (!lit) wash('multiply', '#8f8f8f')
      const dim = context.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.62)
      dim.addColorStop(0, 'rgba(0,0,0,0)')
      dim.addColorStop(1, 'rgba(0,0,0,.42)')
      context.fillStyle = dim
      context.fillRect(0, 0, w, h)
    } else {
      context.fillStyle = '#15191c'
      context.fillRect(0, 0, w, h)
    }
    const large = id === chosen
    const size = large ? 17 : 30
    context.font = `600 ${size}px ui-monospace, Menlo, monospace`
    context.textBaseline = 'middle'
    const line = (text: string, y: number, align: CanvasTextAlign = 'left') => {
      context.textAlign = align
      const x = align === 'left' ? 14 : align === 'right' ? w - 14 : w / 2
      context.lineWidth = 4
      context.strokeStyle = 'rgba(0,0,0,.65)'
      context.strokeText(text, x, y)
      context.fillStyle = '#fff'
      context.fillText(text, x, y)
    }
    if (!camera.online) line('NO PICTURE', h / 2, 'center')
    line(large ? `${camera.name.toUpperCase()}  ${clockText(at)}` : camera.name.replace('Camera ', ''), size)
    line('SIMULATED', h - size, large ? 'right' : 'left')
  })
  useEffect(() => {
    if (!scene) return
    const canvas = document.createElement('canvas')
    ;[canvas.width, canvas.height] = SIZE
    const take = cameraStudio(canvas, scene)
    if (!take) return
    studio.current = { canvas, take }
    const start = performance.now()
    let [frame, last, turn] = [0, -Infinity, 0]
    const step = (now: number) => {
      frame = requestAnimationFrame(step)
      if (now - last < (still ? 1000 : GAP)) return
      last = now
      const seconds = still ? 0 : (now - start) / 1000
      const ids = [...pictures.current.keys()]
      // The large picture every time, and the small ones two at a time.
      const large = ids.filter((id) => pictures.current.get(id)!.dataset.large)
      const small = ids.filter((id) => !large.includes(id))
      const some = still || turn === 0 ? small : [0, 1].flatMap((i) => small[(turn * 2 + i) % small.length] ?? [])
      turn++
      for (const id of new Set([...large, ...some])) paint(id, seconds)
    }
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      studio.current = undefined
      take.dispose()
    }
  }, [scene, still])

  const picture = (camera: Device, large: boolean) => (
    <canvas
      ref={(canvas) => {
        if (canvas) pictures.current.set(camera.id, canvas)
        return () => {
          if (pictures.current.get(camera.id) === canvas) pictures.current.delete(camera.id)
        }
      }}
      width={large ? SIZE[0] : SIZE[0] / 2}
      height={large ? SIZE[1] : SIZE[1] / 2}
      data-large={large || undefined}
      role="img"
      aria-label={`${camera.name}, simulated${camera.online ? '' : ', no picture'}`}
      className="block aspect-video w-full rounded-md bg-muted"
    />
  )
  if (error) return <p className="text-xs text-muted-foreground">{error}</p>
  const large = cameras.find(({ id }) => id === chosen)
  const others = onChoose ? cameras.filter((c) => c !== large) : []
  return (
    <div className="space-y-2">
      {large && <div key={large.id}>{picture(large, true)}</div>}
      {others.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {others.map((camera) => (
            <button
              key={camera.id}
              type="button"
              aria-label={'Show ' + camera.name}
              onClick={() => onChoose?.(camera.id)}
              className="rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
            >
              {picture(camera, false)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
