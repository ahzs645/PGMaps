import { useMemo, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { ArrowLeft, Check, RotateCcw, Scissors, Snowflake, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { edgesByPath } from './pathEdits'
import { current } from './pathDraft'
import type { SnowPriority } from './pathEditsFile'
import type { Shared } from './PathEditor'
import { snowColours, snowPriorities, type SnowEnd } from './snow'
import {
  revertSnow,
  setSnow,
  snowOf,
  snowPoints,
  snowRoute,
  snowRoutes,
  spanMetres,
  spanSnow,
  type SnowRoute,
  type SnowSpan,
} from './snowDraft'
import { pathsAtom } from './state/paths'
import { distanceText } from './walking'

const MIXED = 'mixed'
export type SnowChoice = SnowPriority | typeof MIXED | undefined

/** None, or one of the four. `mixed` stands for parts that are not the same. */
export function SnowSelect({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: SnowChoice
  onChange: (priority?: SnowPriority) => void
  disabled?: boolean
}) {
  return (
    <SelectField
      label={label}
      value={String(value ?? 'none')}
      disabled={disabled}
      onChange={(e) => onChange((Number(e.target.value) || undefined) as SnowPriority | undefined)}
    >
      {value === MIXED && (
        <option value={MIXED} disabled>
          Different sections
        </option>
      )}
      <option value="none">None</option>
      {snowPriorities.map((p) => (
        <option key={p} value={String(p)}>
          Priority {p}
        </option>
      ))}
    </SelectField>
  )
}

/** The panel while snow clearing is set: the list to choose from, or the route that was chosen. */
export function SnowClearing(shared: Shared) {
  const { desk, tool, nameOf } = shared
  const route = tool.snow?.id ? snowRoute(desk, tool.snow.id, nameOf) : undefined
  return route ? <Route key={route.id} {...shared} route={route} /> : <Routes {...shared} />
}

const said = (value: SnowChoice) => (value === MIXED ? 'Different sections' : value ? 'Priority ' + value : 'None')
const dots = (priorities: Iterable<SnowPriority>) =>
  [...new Set(priorities)].sort().map((p) => (
    <span
      key={p}
      className="rounded px-1 text-xs font-bold"
      style={{ backgroundColor: snowColours[p].line, color: snowColours[p].text }}
    >
      P{p}
    </span>
  ))

function Routes({ desk, preview: { snow: changed, wrong }, nameOf, choose }: Shared) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'cleared' | 'changed'>('cleared')
  const asked = query.trim().toLowerCase()
  const all = useMemo(() => snowRoutes(desk, nameOf), [desk, nameOf])
  const rows = all.filter(
    ({ id, name, kind }) =>
      (filter === 'all' || (filter === 'cleared' ? snowOf(desk, id).length > 0 : changed.includes(id))) &&
      [name, id, kind].join(' ').toLowerCase().includes(asked),
  )
  return (
    <SidebarSection title="Snow clearing" icon={Snowflake} className="space-y-3">
      <Button size="xs" variant="outline" onClick={() => choose()}>
        <ArrowLeft /> All paths
      </Button>
      <SearchInput
        icon
        aria-label="Find a path or road to clear"
        placeholder="Path or road"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <SegmentedControl
        size="sm"
        label="Show"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'cleared', label: 'Set' },
          { value: 'all', label: 'All' },
          { value: 'changed', label: 'Changed · ' + changed.length },
        ]}
      />
      <div className="-mx-3">
        {rows.map((route) => (
          <ResultRow
            key={route.id}
            title={route.name}
            subtitle={[
              route.kind,
              route.id,
              wrong.some((p) => p.snow === route.id) ? 'Needs fixing' : changed.includes(route.id) ? 'Changed' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            trailing={<span className="flex gap-1">{dots(snowOf(desk, route.id).map((s) => s.priority))}</span>}
            onClick={() => choose({ snow: { id: route.id }, show: true })}
          />
        ))}
      </div>
      {!rows.length && (
        <p role="status" className="text-xs text-muted-foreground">
          {asked ? 'No path or road matches.' : 'Nothing here yet.'}
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Tap a path or a road on the map, or choose it here. Roads and other walks are grey until they have a priority.
      </p>
    </SidebarSection>
  )
}

/** One path, road or walk: its priority, or those of its sections. */
function Route({ desk, preview, nameOf, tool: { snow }, choose, onMap, route }: Shared & { route: SnowRoute }) {
  const act = useAtomSet(pathsAtom)
  const { id, name, kind } = route
  const { from, to, section: open } = snow!
  const span: SnowSpan | undefined = from !== undefined && to !== undefined ? { from, to } : undefined
  const whole = spanSnow(desk, route)
  const own = snowOf(desk, id)
  const parts = own.filter((s) => s.from !== undefined)
  const points = useMemo(() => snowPoints(desk, route), [desk, route])
  // What else each point belongs to says where it is better than a number does.
  const meets = useMemo(() => {
    const found = new Map<SnowEnd, string>()
    if (kind !== 'Path') return found
    for (const [other, edges] of edgesByPath(current(desk)))
      if (other !== id) for (const e of edges) for (const node of [e.from, e.to]) found.set(node, nameOf(other))
    return found
  }, [desk, id, kind, nameOf])
  const pointText = (end: SnowEnd) => {
    const i = points.findIndex((p) => p.end === end)
    if (i < 0) return 'A point'
    const other = meets.get(end)
    return [
      i === 0 ? 'Start' : i === points.length - 1 ? 'End' : 'Point ' + (i + 1),
      i ? distanceText(points[i].metres) : '',
      other && 'meets ' + other,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const set = (priority?: SnowPriority) => act({ edit: (now) => setSnow(now, route, priority, span) })
  const pick = (ends: Partial<SnowSpan>) => choose({ snow: { id, section: true, from, to, ...ends } })
  const ends = (end: 'from' | 'to', label: string) => (
    <SelectField
      label={label}
      value={String((end === 'from' ? from : to) ?? '')}
      onChange={(e) => {
        const point = points.find((p) => String(p.end) === e.target.value)
        if (point) pick({ [end]: point.end })
      }}
    >
      <option value="" disabled>
        Choose a point
      </option>
      {points.map(({ end: point }) => (
        <option key={point} value={String(point)} disabled={point === (end === 'from' ? to : from)}>
          {pointText(point)}
        </option>
      ))}
    </SelectField>
  )
  return (
    <>
      <SidebarSection className="flex flex-wrap gap-2">
        <Button size="xs" variant="outline" onClick={() => choose({ snow: {} })}>
          <ArrowLeft /> All snow clearing
        </Button>
        {kind === 'Path' && (
          <Button size="xs" variant="ghost" onClick={() => choose({ path: id })}>
            Edit this path
          </Button>
        )}
      </SidebarSection>
      <SidebarSection title={name} icon={Snowflake} className="space-y-3">
        <p className="text-xs text-muted-foreground">{[kind, id, distanceText(spanMetres(desk, route))].join(' · ')}</p>
        {open ? (
          <div className="space-y-3" data-testid="snow-section">
            <p role="status" className="text-sm font-medium">
              {span
                ? 'Section of ' +
                  distanceText(spanMetres(desk, route, span)) +
                  ' · ' +
                  said(spanSnow(desk, route, span))
                : from === undefined
                  ? 'Tap the point where the section starts.'
                  : 'Tap the point where it ends.'}
            </p>
            <SnowSelect
              label="Priority of this section"
              value={span && spanSnow(desk, route, span)}
              disabled={!span}
              onChange={set}
            />
            {ends('from', 'From')}
            {ends('to', 'To')}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => choose({ snow: { id } })}>
                <Check /> Done
              </Button>
              {from !== undefined && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    choose({ snow: { id, section: true } })
                    onMap()
                  }}
                >
                  <RotateCcw /> Another section
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <SnowSelect label={'Whole ' + kind.toLowerCase()} value={whole} onChange={set} />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  choose({ snow: { id, section: true } })
                  onMap()
                }}
              >
                <Scissors /> Set a section
              </Button>
              {preview.snow.includes(id) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => act({ edit: (now) => revertSnow(now, desk.file, id) })}
                >
                  <Undo2 /> Put snow clearing back
                </Button>
              )}
            </div>
          </>
        )}
      </SidebarSection>
      {!open && parts.length > 0 && (
        <SidebarSection title={'Sections · ' + parts.length}>
          <div className="-mx-3">
            {parts.map((s, i) => (
              <ResultRow
                key={i}
                title={distanceText(spanMetres(desk, route, { from: s.from!, to: s.to! }))}
                subtitle={pointText(s.from!) + ' to ' + pointText(s.to!)}
                trailing={dots([s.priority])}
                onClick={() => choose({ snow: { id, section: true, from: s.from, to: s.to } })}
              />
            ))}
          </div>
        </SidebarSection>
      )}
    </>
  )
}
