import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import type { PlanSeed } from './planDraft'
import { planKinds, type PlanKind, type PlanShape, type PlanStatus } from './planLayers'
import { openMap, type PlanActions } from './usePlanActions'

type Choice = PlanSeed & { label: string; colour?: string }
const shapeWords: Record<PlanShape, string> = { point: 'Point', line: 'Line', area: 'Area' }
const kinds = Object.keys(planKinds) as PlanKind[]
const groups = [...new Set(kinds.map((kind) => planKinds[kind].group))]

/** What to add: the layers of the open map first, then every other kind. The next taps on the map draw it. */
export function AddToPlan({ actions: { tool, setTool, start }, onMap }: { actions: PlanActions; onMap: () => void }) {
  const open = openMap(tool)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<PlanStatus>(open.base === 'future' ? 'proposed' : 'existing')
  const asked = query.trim().toLowerCase()
  const now = tool.draw?.seed ?? (tool.tap && tool.tap !== 'move' ? tool.tap.add : undefined)
  const here: Choice[] = open.layers.flatMap((layer) =>
    layer.kinds.map((kind) => ({
      kind,
      sort: layer.sort,
      status: layer.status ?? status,
      label: layer.kinds.length > 1 ? planKinds[kind].label : layer.label,
      colour: layer.look.colour,
    })),
  )
  const shown = new Set(here.map(({ kind }) => kind))
  const lists = [
    { label: 'On this map', choices: here },
    ...groups.map((group) => ({
      label: group,
      choices: kinds
        .filter((kind) => planKinds[kind].group === group && !shown.has(kind))
        .map((kind): Choice => ({ kind, status, label: planKinds[kind].label })),
    })),
  ].map(({ label, choices }) => ({ label, choices: choices.filter((c) => c.label.toLowerCase().includes(asked)) }))
  const same = (a: PlanSeed) => a.kind === now?.kind && a.sort === now.sort && a.status === now.status
  return (
    <SidebarSection title="Add to the plan" className="space-y-3">
      <SegmentedControl
        size="sm"
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'existing', label: 'Existing' },
          { value: 'proposed', label: 'Proposed' },
        ]}
      />
      <SearchInput
        icon
        aria-label="Find a kind"
        placeholder="Kind, such as lawn or bus stop"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      {lists.map(
        ({ label, choices }) =>
          choices.length > 0 && (
            <div key={label} role="group" aria-label={label} className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{label}</p>
              {choices.map(({ label: name, colour, ...seed }) => (
                <div
                  key={[seed.kind, seed.sort, seed.status].join('/')}
                  className={cn('flex items-center gap-2 rounded-md border px-2 py-1', same(seed) && 'bg-accent')}
                >
                  {colour && (
                    <span
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: colour }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
                  {planKinds[seed.kind].shapes.map((shape) => (
                    <Button
                      key={shape}
                      size="xs"
                      variant="outline"
                      aria-label={`Add ${name} as ${shape === 'area' ? 'an' : 'a'} ${shape}`}
                      onClick={() => {
                        start(seed, shape)
                        onMap()
                      }}
                    >
                      {shapeWords[shape]}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
          ),
      )}
      {lists.every(({ choices }) => !choices.length) && (
        <p role="status" className="text-xs text-muted-foreground">
          No kind matches.
        </p>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setTool((was) => ({ ...was, adding: undefined, tap: undefined, draw: undefined }))}
      >
        Back to the list
      </Button>
    </SidebarSection>
  )
}
