import { useMemo, useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { crossingsOf, exposureOf } from './exposure'
import { fitStretch, isWhole, routeLength, STRETCH, stretchAround, stretchCode } from './lines'
import { levelColors, type TwinLine } from './model'
import { useTwin } from './store'

export type ScopeLevel = 'line' | 'stretch' | 'place'
const km = (metres: number) => (metres / 1000).toFixed(1)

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
      ? go({ page: 'control', asset: asset.id, site: null, condition: null })
      : go({ page: 'control', stretch: stretchCode(line.id, 0, length) })
  const toStretch = (from: number, to: number) => {
    const [start, end] = fitStretch(length, from, to)
    if (isWhole(length, start, end)) toLine()
    else go({ page: 'control', stretch: stretchCode(line.id, start, end) })
  }
  const toPlace = (at: number) => {
    const route = line.supports?.route
    if (!route) return go({ page: 'control', pipe: `${line.id}:${(at / 1000).toFixed(2)}` })
    const index = route.reduce(
      (best, { metres }, i) => (Math.abs(metres - at) < Math.abs(route[best].metres - at) ? i : best),
      0,
    )
    go({ page: 'control', tower: `${line.id}:${index}` })
  }
  // Without a place of its own, a level goes to the worst of what threatens the part that is chosen.
  const [first, last] = part ?? [0, length]
  const worst = threats.filter((item) => item.to >= first && item.from <= last).pop()
  const middle = along ?? (worst ? (Math.max(first, worst.from) + Math.min(last, worst.to)) / 2 : (first + last) / 2)
  const open = (next: ScopeLevel) => {
    if (next === 'line') return toLine()
    if (next === 'stretch') {
      const own = condition && threats.find((item) => item.id === condition.id)
      if (own && own.to - own.from > STRETCH) return toStretch(own.from, own.to)
      return toStretch(...stretchAround(length, middle))
    }
    // The condition underneath is the place that was left.
    if (condition && line.asset === condition.asset) return go({ stretch: null })
    toPlace(middle)
  }

  const chosen = draft ?? (level === 'place' ? [along ?? middle] : level === 'stretch' ? [first, last] : [0, length])
  const x = (metres: number) => `${(metres / length) * 100}%`
  const wide = (from: number, to: number) => `${Math.max(0.6, ((to - from) / length) * 100)}%`
  const place = condition && level === 'place' && !ruler ? 'This spot' : line.supports ? 'Tower' : 'Place'
  return (
    <div className="tw-scope">
      <SegmentedControl<ScopeLevel>
        label={`How much of ${line.name}`}
        value={level}
        options={[
          { value: 'line', label: 'Whole line' },
          ...(length > STRETCH * 1.2 ? [{ value: 'stretch' as const, label: 'Stretch' }] : []),
          { value: 'place', label: place },
        ]}
        onChange={open}
      />
      {ruler && (
        <div className="tw-ruler">
          <svg aria-hidden="true" height="22">
            <rect x="0" width="100%" y="9" height="4" rx="2" fill="#ffffff2e" />
            {chosen.length === 2 && (
              <rect x={x(chosen[0])} width={wide(chosen[0], chosen[1])} y="7" height="8" rx="2" fill="#8ce4ff" />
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
              <line key={at} x1={x(at)} x2={x(at)} y1="17" y2="22" stroke="#ffffff70" />
            ))}
          </svg>
          <Slider
            key={level}
            min={0}
            max={length}
            step={50}
            minStepsBetweenThumbs={4}
            value={chosen}
            onValueChange={setDraft}
            onValueCommit={(next) => {
              setDraft(null)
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
