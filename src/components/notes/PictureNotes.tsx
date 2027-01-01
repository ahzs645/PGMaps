/**
 * Notes drawn on a picture, with the tools of the notes bar (`NotesToolbar`), as the road designer has them on its map.
 * It fills the picture's box. While no tool is in hand only the notes themselves take a press, so what is under them (a
 * camera that is turned, a spot that is asked for) goes on as without them.
 */
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { MessageSquare } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import type { MapNote, MapNoteKind } from '@/lib/fieldNotes/mapNotes'
import { cn } from '@/lib/utils'
import { NoteFields } from './NoteFields'
import type { NoteTool } from './NotesToolbar'
import {
  LEAST_POINTS,
  pictureAnchor,
  pictureArrow,
  thinned,
  type PictureNote,
  type PicturePoint,
} from './pictureNoteShapes'

/** A mark keeps its size on screen while the picture is enlarged under it (`ZoomPan`). */
const KEEP_SIZE = 'calc(1 / var(--zoom-pan-scale, 1))'
const thick = (pixels: number) => ({ strokeWidth: `calc(${pixels}px / var(--zoom-pan-scale, 1))` })
/** Pixels: how far a stroke may be off the hand, and how near the last point a click ends the shape. */
const ROUGH = 1.5
const SAME = 6
const FIELDS = 'input, textarea, select, [contenteditable="true"]'
const still = (event: { stopPropagation: () => void }) => event.stopPropagation()

function Shape({
  note: { kind, points, color, arrow },
  shape,
  selected,
  draft,
}: {
  note: Pick<PictureNote, 'kind' | 'points' | 'color' | 'arrow'>
  shape: number
  selected?: boolean
  draft?: boolean
}) {
  if (points.length < 2) return null
  const path = points.map((point) => point.join()).join(' ')
  const Line = kind === 'area' && points.length > 2 ? 'polygon' : 'polyline'
  const head = kind === 'line' && arrow ? pictureArrow(points, shape) : undefined
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {[path, head?.map((point) => point.join()).join(' ')].map(
        (line, i) =>
          line && (
            <g key={i}>
              {[
                { stroke: 'white', style: thick(selected ? 8 : 5) },
                { stroke: color, style: thick(3), strokeDasharray: draft ? '6 4' : undefined },
              ].map((look) =>
                i ? (
                  <polyline key={look.stroke} points={line} vectorEffect="non-scaling-stroke" {...look} />
                ) : (
                  <Line
                    key={look.stroke}
                    points={line}
                    vectorEffect="non-scaling-stroke"
                    fill={kind === 'area' && look.stroke === color ? color : 'none'}
                    fillOpacity={0.14}
                    {...look}
                  />
                ),
              )}
            </g>
          ),
      )}
    </g>
  )
}

export function PictureNotes({
  notes,
  shape,
  tool,
  color,
  arrow,
  selected,
  editing,
  focusRef,
  disabled,
  onSelect,
  onDraw,
  onChange,
  onRemove,
  onToolDone,
  under,
}: {
  /** Those that show, each with its number. One with a point out of the picture is drawn as far as it is in it. */
  notes: readonly (PictureNote & { number: number; replies?: number })[]
  /** The picture's width over its height. */
  shape: number
  tool: NoteTool
  color: string
  arrow: boolean
  selected?: string
  /** The selected one's words are open here: of two pictures with the same notes, on the one that was clicked. */
  editing: boolean
  /** The note just drawn, whose words are asked for at once (`NoteFields`). */
  focusRef: RefObject<string | null>
  disabled?: boolean
  onSelect: (id?: string) => void
  onDraw: (kind: MapNoteKind, points: PicturePoint[]) => void
  onChange: (id: string, patch: Partial<Pick<MapNote, 'text' | 'color' | 'arrow'>>) => void
  onRemove: (id: string) => void
  /** One finished note ends the tool, as on the map. */
  onToolDone: () => void
  /** What a page has under an open note's own words, such as the replies to it. */
  under?: (id: string) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const stroke = useRef<PicturePoint[]>(undefined)
  const [draft, setDraft] = useState<PicturePoint[]>([])
  const [hover, setHover] = useState<PicturePoint>()
  // A tool taken in hand, or put away, starts anew.
  const [drawnWith, setDrawnWith] = useState(tool)
  if (drawnWith !== tool) {
    setDrawnWith(tool)
    setDraft([])
    setHover(undefined)
  }
  const at = (event: PointerEvent | MouseEvent): PicturePoint => {
    const { left, top, width, height } = box.current!.getBoundingClientRect()
    const share = (value: number) => Math.min(1, Math.max(0, value))
    return [share((event.clientX - left) / width), share((event.clientY - top) / height)]
  }
  /** Screen pixels between two places of the picture. */
  const apart = (a: PicturePoint, b: PicturePoint) => {
    const { width, height } = box.current!.getBoundingClientRect()
    return Math.hypot((a[0] - b[0]) * width, (a[1] - b[1]) * height)
  }
  const finish = (kind: MapNoteKind, points: PicturePoint[]) => {
    setDraft([])
    setHover(undefined)
    if (points.length >= LEAST_POINTS[kind]) onDraw(kind, points)
    // The browser follows a pen's release with a click, which is still the notes' and no click on the picture.
    window.setTimeout(onToolDone, 0)
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!tool || (event.target as Element | null)?.closest?.(FIELDS)) return
    if (event.key === 'Escape') onToolDone()
    else if (event.key === 'Enter' && draft.length >= LEAST_POINTS[tool]) finish(tool, draft)
    else if ((event.key === 'Backspace' || event.key === 'Delete') && draft.length) setDraft(draft.slice(0, -1))
    else return
    // Before a window that Escape would close, or a button that Enter would press again.
    event.preventDefault()
    event.stopPropagation()
  })
  useEffect(() => {
    if (!tool) return
    const listen = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [tool])

  const drawing = tool && {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      // Neither the camera nor the zoom takes this press.
      event.stopPropagation()
      if (tool !== 'sketch' || !event.isPrimary || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      stroke.current = [at(event)]
      setDraft(stroke.current)
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!event.isPrimary) return
      if (tool !== 'sketch') return setHover(at(event))
      if (!stroke.current) return
      stroke.current = [...stroke.current, at(event)]
      setDraft(stroke.current)
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const points = stroke.current
      if (!points || !event.isPrimary) return
      stroke.current = undefined
      // A press that stayed where it was marks that spot.
      if (points.every((point) => apart(points[0], point) < SAME)) return finish('pin', [points[0]])
      finish('sketch', thinned(points, shape, ROUGH / box.current!.getBoundingClientRect().width))
    },
    onPointerCancel: () => {
      stroke.current = undefined
      setDraft([])
    },
    onPointerLeave: () => setHover(undefined),
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      event.stopPropagation()
      if (tool === 'sketch') return
      const point = at(event)
      if (tool === 'pin') return finish(tool, [point])
      // The second click of a double-click ends it, and so does a tap on the last point, or on an area's first.
      const ends = draft.length && [draft.at(-1)!, ...(tool === 'area' && draft.length > 2 ? [draft[0]] : [])]
      if (ends && ends.some((end) => apart(end, point) < SAME)) {
        if (draft.length >= LEAST_POINTS[tool]) finish(tool, draft)
        return
      }
      setDraft([...draft, point])
    },
  }
  const open = notes.find(({ id }) => id === selected)
  const drafted = tool && tool !== 'pin' ? (hover && tool !== 'sketch' ? [...draft, hover] : draft) : []
  return (
    <div
      ref={box}
      data-testid="picture-notes"
      className={cn('absolute inset-0', tool ? 'cursor-crosshair touch-none' : 'pointer-events-none')}
      {...drawing}
    >
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
      >
        {notes.map((note) => (
          <g key={note.id}>
            <Shape note={note} shape={shape} selected={note.id === selected} />
            {!tool && note.points.length > 1 && (
              <polyline
                points={note.points.map((point) => point.join()).join(' ')}
                fill="none"
                stroke="transparent"
                style={thick(16)}
                vectorEffect="non-scaling-stroke"
                className="cursor-pointer [pointer-events:stroke]"
                onPointerDown={still}
                onClick={(event) => {
                  event.stopPropagation()
                  onSelect(note.id)
                }}
              />
            )}
          </g>
        ))}
        {tool && !!drafted.length && <Shape note={{ kind: tool, points: drafted, color, arrow }} shape={shape} draft />}
      </svg>
      {tool !== 'sketch' &&
        draft.map(([x, y], i) => (
          <span
            key={i}
            aria-hidden
            className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-900 bg-white"
            style={{ left: `${x * 100}%`, top: `${y * 100}%`, scale: KEEP_SIZE }}
          />
        ))}
      {notes.map((note) => {
        const [x, y] = pictureAnchor(note)
        if (x < 0 || x > 1 || y < 0 || y > 1) return null
        return (
          <button
            key={note.id}
            type="button"
            tabIndex={tool ? -1 : 0}
            aria-label={`Note ${note.number}${note.text ? `: ${note.text}` : ''}${note.replies ? `, ${note.replies} replies` : ''}`}
            aria-pressed={note.id === selected}
            title={note.text || undefined}
            className={cn(
              'absolute flex max-w-48 origin-top-left items-center gap-1 rounded-sm bg-background/95 py-0.5 pl-0.5 pr-1.5 text-2xs font-medium leading-4 text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring',
              tool ? 'pointer-events-none' : 'pointer-events-auto',
              !note.text && !note.replies && 'pr-0.5',
            )}
            // Its number stands on the spot itself.
            style={{ left: `${x * 100}%`, top: `${y * 100}%`, scale: KEEP_SIZE, translate: '-10px -10px' }}
            onPointerDown={still}
            onClick={(event) => {
              event.stopPropagation()
              onSelect(note.id)
            }}
          >
            <span
              className="grid h-4 min-w-4 shrink-0 place-items-center rounded-sm px-0.5 text-white tabular-nums"
              style={{ backgroundColor: note.color }}
            >
              {note.number}
            </span>
            {note.text && <span className="truncate">{note.text}</span>}
            {!!note.replies && (
              <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground tabular-nums">
                <MessageSquare aria-hidden className="size-3" />
                {note.replies}
              </span>
            )}
          </button>
        )
      })}
      {open && editing && !tool && (
        <Popover open onOpenChange={(next) => !next && onSelect()}>
          <PopoverAnchor asChild>
            <span
              aria-hidden
              className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${pictureAnchor(open)[0] * 100}%`, top: `${pictureAnchor(open)[1] * 100}%` }}
            />
          </PopoverAnchor>
          <PopoverContent
            aria-label={`Note ${open.number}`}
            className={cn('max-w-[calc(100vw-16px)] p-3', under ? 'max-h-96 w-72 overflow-y-auto' : 'w-64')}
            sideOffset={10}
            // A note that is only looked at asks for no keyboard.
            onOpenAutoFocus={(event) => event.preventDefault()}
            // What is done in it is not done to the picture, whose child it is to React.
            onPointerDown={still}
            onPointerMove={still}
            onClick={still}
            onKeyDown={(event) => {
              // What is under it, such as a reply, may have taken the press for itself.
              if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) return
              event.preventDefault()
              onSelect()
            }}
          >
            <p className="mb-2 text-xs font-medium">Note {open.number}</p>
            <NoteFields
              note={open}
              testId="picture-note"
              focusRef={focusRef}
              disabled={disabled}
              onChange={(patch) => onChange(open.id, patch)}
              onRemove={() => {
                onRemove(open.id)
                onSelect()
              }}
            />
            {under && <div className="mt-3 border-t pt-3">{under(open.id)}</div>}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
