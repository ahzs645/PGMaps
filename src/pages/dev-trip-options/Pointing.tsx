/** Who is pointed at now, and the row that points: hover to see it on the map, click to go there, again to let go. */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'
import type { Mark } from './marks'

interface Picked {
  mark: Mark
  /** Picked on the map, the map stays as it is and the row comes into view. */
  onMap: boolean
}
interface Pointing {
  /** Go to it, or let go of it when it is picked already. */
  pick: (mark: Mark, onMap?: boolean) => void
  point: (mark: Mark | null) => void
  clear: () => void
}

// Three, so that moving over a list draws neither the page nor the rows that are not pointed at again.
const PickedContext = createContext<Picked | null>(null)
const PointedContext = createContext<Mark | null>(null)
const PointingContext = createContext<Pointing>({ pick: () => {}, point: () => {}, clear: () => {} })

export function MarksProvider({ children }: { children: ReactNode }) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const [pointed, setPointed] = useState<Mark | null>(null)
  const pointing = useMemo(
    (): Pointing => ({
      pick: (mark, onMap = false) => setPicked((now) => (now?.mark.key === mark.key ? null : { mark, onMap })),
      point: (mark) => setPointed((now) => (now?.key === mark?.key ? now : mark)),
      clear: () => {
        setPicked(null)
        setPointed(null)
      },
    }),
    [],
  )
  return (
    <PointingContext.Provider value={pointing}>
      <PickedContext.Provider value={picked}>
        <PointedContext.Provider value={pointed}>{children}</PointedContext.Provider>
      </PickedContext.Provider>
    </PointingContext.Provider>
  )
}

export const usePicked = () => useContext(PickedContext)
export const usePointed = () => useContext(PointedContext)
export const usePointing = () => useContext(PointingContext)

/** For a row that opens something of its own: what it is about lights up on the map while the pointer is on it. */
export function usePointAt() {
  const { point } = usePointing()
  return (mark: Mark | undefined) =>
    mark && {
      // A finger has no hover, and would leave the light on.
      onPointerEnter: ({ pointerType }: PointerEvent) => pointerType === 'mouse' && point(mark),
      onPointerLeave: () => point(null),
      onFocus: () => point(mark),
      onBlur: () => point(null),
    }
}

/** A row that is a place or a stretch on the map. Without a mark it is only its words. */
export function MarkButton({
  mark,
  className,
  children,
  ...rest
}: {
  mark: Mark | undefined
  className?: string
  children: ReactNode
  'data-testid'?: string
}) {
  const picked = usePicked()
  const pointed = usePointed()
  const { pick } = usePointing()
  const pointAt = usePointAt()
  const on = !!mark && picked?.mark.key === mark.key
  const found = on && picked.onMap
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (found) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [found])
  if (!mark) return <span className={className}>{children}</span>
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={on}
      title={on ? undefined : 'Show on the map'}
      className={cn(
        'rounded-md text-left hover:bg-muted',
        pointed?.key === mark.key && 'bg-muted',
        on && 'bg-muted ring-1 ring-primary ring-inset',
        className,
      )}
      onClick={() => pick(mark)}
      {...pointAt(mark)}
      {...rest}
    >
      {children}
    </button>
  )
}
