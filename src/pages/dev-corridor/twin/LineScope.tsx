import { cssPictureColour } from '@/lib/theme/picture'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { crossingsOf, exposureOf } from './exposure'
import { fitStretch, isWhole, routeLength, STRETCH, stretchAround, stretchCode, towerNear } from './lines'
import { levelColors, type TwinLine } from './model'
import { useTwin } from './store'

export type ScopeLevel = 'line' | 'stretch' | 'place'
const km = (metres: number) => (metres / 1000).toFixed(1)
/** The handle that had the keyboard when a change of level put another panel, and another ruler, in its place. */
let held: { line: string; thumb: number } | null = null

/** How much of a line is chosen, and a ruler of the line to change it on. The same control at every level. */
export function LineScope({
  line,
  level,
  along,
  part,
  ruler = true,
}: {
  line: TwinLine
  level: ScopeLevel
  /** The place, where one is chosen. */
  along?: number
  /** The stretch, where one is chosen. */
  part?: readonly [from: number, to: number]
  ruler?: boolean
}) {
  const { site, condition, twin, go, live, time, items } = useTwin()
  const [draft, setDraft] = useState<number[] | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const committed = useRef(false)
  const thumbs = () => [...(box.current?.querySelectorAll<HTMLElement>('[role=slider]') ?? [])]
  useEffect(() => {
    if (held?.line === line.id) thumbs()[held.thumb]?.focus()
    held = null
  }, [line.id, level])
  const length = useMemo(() => routeLength(line), [line])
  const threats = site.conditions
    .flatMap((item) => exposureOf(site, item, live(item).level, time, items).map((part) => ({ ...part, id: item.id })))
    .filter((item) => item.line === line.id)
    // The worst is drawn last, over the rest.
    .sort((a, b) => Number(a.level === 'high') - Number(b.level === 'high'))
  const crossings = line.kind === 'pipe' ? crossingsOf(site) : []
  const marks = crossings.filter((item) => item.line === line.id).map((item) => item.along)

  const asset = twin.assets.find((item) => item.site === site.id && item.id === line.asset)
  const toLine = () =>
    asset
      ? go({ page: 'control', asset: asset.id, line: line.id, site: null, condition: null })
      : go({ page: 'control', stretch: stretchCode(line.id, 0, length) })
  const toStretch = (from: number, to: number) => {
    const [start, end] = fitStretch(length, from, to)
    if (isWhole(length, start, end)) toLine()
    else go({ page: 'control', stretch: stretchCode(line.id, start, end), quiet: level === 'stretch' })
  }
  const toPlace = (at: number) => {
    const quiet = level === 'place'
    const route = line.supports?.route
    if (!route) return go({ page: 'control', pipe: `${line.id}:${(at / 1000).toFixed(2)}`, quiet })
    go({ page: 'control', tower: `${line.id}:${towerNear(route, at, quiet ? along : undefined)}`, quiet })
  }
  // Without a place of its own, a level goes to the worst of what threatens the part that is chosen.
  const [first, last] = part ?? [0, length]
  const worst = threats.filter((item) => item.to >= first && item.from <= last).pop()
  const middle = along ?? (worst ? (Math.max(first, worst.from) + Math.min(last, worst.to)) / 2 : (first + last) / 2)
  // The condition underneath is the place that was left, unless the stretch has since moved off it.
  const back =
    level === 'stretch' && threats.some((item) => item.id === condition?.id && item.to >= first && item.from <= last)
  const open = (next: ScopeLevel) => {
    if (next === 'line') return toLine()
    if (next === 'stretch') {
      // A fire can reach the line in several pieces, at more than one level: take them all.
      const own = threats.filter((item) => item.id === condition?.id)
      const [from, to] = [Math.min(...own.map((item) => item.from)), Math.max(...own.map((item) => item.to))]
      if (to - from > STRETCH) return toStretch(from, to)
      return toStretch(...stretchAround(length, middle))
    }
    if (back) return go({ stretch: null })
    toPlace(middle)
  }

  const chosen = draft ?? (level === 'place' ? [along ?? middle] : level === 'stretch' ? [first, last] : [0, length])
  const x = (metres: number) => `${(metres / length) * 100}%`
  const wide = (from: number, to: number) => `${Math.max(0.6, ((to - from) / length) * 100)}%`
  const place = back || (level === 'place' && !ruler) ? 'This spot' : line.supports ? 'Tower' : 'Place'
  // Some routes are mapped without their towers: there is no single place on them to open.
  const places = level === 'place' || back || line.kind === 'pipe' || Boolean(line.supports)
  return (
    <div className="tw-scope">
      <SegmentedControl<ScopeLevel>
        label={`How much of ${line.name}`}
        value={level}
        options={[
          { value: 'line', label: 'Whole line' },
          ...(length > STRETCH * 1.2 || level === 'stretch' ? [{ value: 'stretch' as const, label: 'Stretch' }] : []),
          ...(places ? [{ value: 'place' as const, label: place }] : []),
        ]}
        onChange={open}
      />
      {ruler && (
        <div className="tw-ruler" ref={box}>
          <svg aria-hidden="true" height="22">
            <rect x="0" width="100%" y="9" height="4" rx="2" fill="hsl(var(--foreground) / 18%)" />
            {chosen.length === 2 && (
              <rect
                x={x(chosen[0])}
                width={wide(chosen[0], chosen[1])}
                y="7"
                height="8"
                rx="2"
                fill={cssPictureColour('#8ce4ff')}
              />
            )}
            {threats.map((item) => (
              <rect
                key={`${item.id}-${item.from}`}
                x={x(item.from)}
                width={wide(item.from, item.to)}
                y="9"
                height="4"
                fill={levelColors[item.level]}
              />
            ))}
            {marks.map((at) => (
              <line key={at} x1={x(at)} x2={x(at)} y1="17" y2="22" stroke="hsl(var(--foreground) / 44%)" />
            ))}
          </svg>
          <Slider
            key={level}
            min={0}
            max={length}
            // The last step ends on the line's end.
            step={length / Math.max(1, Math.round(length / 50))}
            minStepsBetweenThumbs={4}
            value={chosen}
            onValueChange={(next) => {
              if (!committed.current) setDraft(next)
            }}
            onValueCommit={(next) => {
              setDraft(null)
              // A key commits first and reports the change after it, which would leave the draft behind.
              committed.current = true
              queueMicrotask(() => {
                committed.current = false
              })
              const thumb = thumbs().findIndex((item) => item === document.activeElement)
              const whole = next.length === 2 && isWhole(length, ...fitStretch(length, next[0], next[1]))
              if (thumb >= 0 && (level === 'line') !== whole) held = { line: line.id, thumb }
              if (next.length === 1) toPlace(next[0])
              else toStretch(next[0], next[1])
            }}
            aria-label={`Place on ${line.name}`}
            thumbLabels={chosen.length === 2 ? ['Start of the stretch', 'End of the stretch'] : undefined}
            formatValue={(value) => `km ${km(value)}`}
          />
          <p>
            <span>km 0</span>
            <b>
              {chosen.length === 1
                ? `km ${km(chosen[0])}`
                : isWhole(length, chosen[0], chosen[1])
                  ? 'All of it. Drag an end to take a stretch'
                  : `km ${km(chosen[0])} to ${km(chosen[1])}`}
            </b>
            <span>{km(length)}</span>
          </p>
        </div>
      )}
    </div>
  )
}
