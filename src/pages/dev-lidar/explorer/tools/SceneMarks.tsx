import { useRef } from 'react'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import { SKETCH_COLOR } from '@/lib/geo/mapSketch'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { cn } from '@/lib/utils'
import { LINE, NOTE_COLOR, placeMarks, type Marks } from './marks'
import { useFollowScene } from './placement'

/** Measurements and notes over the scene. The same on its own canvas and on a map. */
export function SceneMarks({
  scene,
  marks,
  active,
  names,
  onNote,
}: {
  scene: ReadonlyRef<PointSceneHandle>
  marks: Marks
  /** The note whose text is shown. */
  active?: string | null
  /** Titles of the notes by id. */
  names?: ReadonlyMap<string, string>
  /** Absent while a tool is waiting for a click on the scene. The pins then let it through. */
  onNote?: (id: string) => void
}) {
  const holder = useRef<HTMLDivElement>(null)
  useFollowScene(holder, () => {
    const root = holder.current
    if (!root) return
    const { paths, pins } = placeMarks(marks, (at) => scene.current?.project(at, true) ?? null)
    root
      .querySelectorAll('[data-line]')
      .forEach((line) => line.setAttribute('d', paths[Number(line.getAttribute('data-line'))] ?? ''))
    root.querySelectorAll<HTMLElement>('[data-pin]').forEach((pin) => {
      const at = pins[Number(pin.dataset.pin)]
      pin.style.visibility = at ? 'visible' : 'hidden'
      if (at) pin.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)`
    })
  })
  const pin =
    'absolute left-0 top-0 flex size-5 items-center justify-center rounded-full border-2 border-white text-xs font-semibold text-white shadow-lg'
  return (
    <div ref={holder} className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" data-testid="scene-marks">
      <svg className="absolute size-full" aria-hidden strokeLinejoin="round" strokeLinecap="round" fill="none">
        {marks.lines.map(({ dashed, filled }, i) => (
          <g key={i}>
            <path
              data-line={i}
              stroke="white"
              strokeOpacity={0.75}
              strokeWidth={LINE.halo}
              fill={filled ? SKETCH_COLOR : undefined}
              fillOpacity={0.16}
            />
            <path
              data-line={i}
              stroke={SKETCH_COLOR}
              strokeWidth={LINE.width}
              strokeDasharray={dashed ? LINE.dash.join(' ') : undefined}
            />
          </g>
        ))}
      </svg>
      {marks.pins.map(({ id, label, note }, i) =>
        note ? (
          <button
            key={id}
            type="button"
            data-pin={i}
            title={names?.get(id)}
            aria-label={'Note ' + label + (names?.get(id) ? ', ' + names.get(id) : '')}
            aria-pressed={active === id}
            onClick={onNote && (() => onNote(id))}
            className={cn(
              pin,
              // The press area is larger than the pin.
              'after:absolute after:-inset-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              onNote && 'pointer-events-auto cursor-pointer',
              active === id && 'size-7 ring-2 ring-white',
            )}
            style={{ backgroundColor: NOTE_COLOR }}
          >
            {label}
          </button>
        ) : (
          <span key={id} data-pin={i} className={pin} style={{ backgroundColor: SKETCH_COLOR }} aria-hidden>
            {label}
          </span>
        ),
      )}
    </div>
  )
}
