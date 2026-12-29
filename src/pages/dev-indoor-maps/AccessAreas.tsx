import { useState } from 'react'
import {
  BoxSelect,
  Check,
  Copy,
  Crosshair,
  DoorClosed,
  Fence as FenceIcon,
  PenLine,
  Plus,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CheckboxField, NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { areaSummary, dropItem, freshId, putItem } from './accessDraft'
import { BackTo, Dates, problemOf, Words, type AccessStep } from './AccessFields'
import { drawHint, measureOf, rounded, surfaceName, withoutLast, type Surface } from './accessMap'
import { squareMetres } from './areaDraw'
import {
  FENCE_HEIGHT,
  fenceKinds,
  GATE_WIDTH,
  newFence,
  type AreaFence,
  type ClosedArea,
  type FenceKind,
} from './campusRules'
import { plural } from './EditorChanges'
import { middleOfFence } from './fencePieces'
import { HoursFields } from './HoursFields'
import { venueOf, type Storey } from './mapFloors'
import type { AccessDraw } from './state/access'
import { useMinute } from './useMinute'

const lengths = { 3: '3 m', 6: '6 m', 12: '12 m', 60: 'As far as it goes' }

/** The areas that are blocked off, the drawing of a new one, and what is said about each. */
export function AccessAreas(step: AccessStep) {
  const { rules, tool, choose, onMap } = step
  const now = useMinute(true)
  const { draw } = tool
  const area = rules.areas.find((a) => a.id === tool.chosen)
  if (draw) return <Drawing {...step} draw={draw} />
  if (area) return <Form {...step} key={area.id} area={area} />
  const start = (draw: AccessDraw) => {
    choose({ draw, chosen: undefined })
    onMap()
  }
  return (
    <SidebarSection className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => start({ how: 'corners', corners: [] })}>
          <PenLine /> Draw an area
        </Button>
        <Button size="sm" variant="outline" onClick={() => start({ how: 'corners', corners: [], fence: true })}>
          <FenceIcon /> Draw a fence
        </Button>
        <Button size="sm" variant="outline" onClick={() => start({ how: 'rectangle', corners: [] })}>
          <BoxSelect /> Rectangle
        </Button>
        <Button size="sm" variant="outline" onClick={() => start({ how: 'room', length: 6 })}>
          <DoorClosed /> Room or hallway
        </Button>
      </div>
      <div className="-mx-3">
        {rules.areas.map((item) => (
          <ResultRow
            key={item.id}
            title={item.name}
            subtitle={surfaceName(item.floor) + ' · ' + areaSummary(item, now)}
            onClick={() => choose({ chosen: item.id, show: true })}
          />
        ))}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {rules.areas.length
          ? 'Tap an area here or on the map to change it.'
          : 'Nothing is blocked off. Show a floor, or the campus from outside, and draw on it.'}
      </p>
    </SidebarSection>
  )
}

function Drawing({ tool, choose, draw }: AccessStep & { draw: AccessDraw }) {
  if (draw.how === 'link') return null
  const count = 'corners' in draw ? draw.corners.length : 0
  const fenced = draw.how === 'corners' && draw.fence
  return (
    <SidebarSection
      title={draw.how === 'room' ? 'Block a room or hallway' : fenced ? 'New fenced area' : 'New area'}
      className="space-y-3"
    >
      <p role="status" className="text-sm">
        {drawHint(draw)}
      </p>
      {tool.said && <InlineAlert tone="warning" title={tool.said} />}
      {draw.how === 'room' && (
        <SelectField
          label="How much of a hallway"
          value={String(draw.length)}
          onChange={(e) => choose({ draw: { how: 'room', length: Number(e.target.value) } })}
        >
          {Object.entries(lengths).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="flex flex-wrap gap-2">
        {draw.how === 'corners' && (
          <Button size="sm" disabled={count < 3} onClick={() => choose({ press: { what: 'finish' } })}>
            <Check /> Finish
          </Button>
        )}
        {'corners' in draw && (
          <Button
            size="sm"
            variant="outline"
            disabled={!count}
            onClick={() => choose({ said: undefined, draw: withoutLast(draw) })}
          >
            <Undo2 /> Last corner
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => choose({ press: { what: 'middle' } })}>
          <Crosshair /> Use the cross
        </Button>
        <Button size="sm" variant="ghost" onClick={() => choose({ draw: undefined })}>
          <X /> Cancel
        </Button>
      </div>
      {draw.how !== 'room' && (
        <CheckboxField
          label="Snap to walls"
          description="Corners go to a wall or a corner of a room that is near."
          checked={tool.snap}
          onCheckedChange={(snap) => choose({ snap })}
        />
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {draw.how === 'corners'
          ? 'Hold Shift for straight lines along the walls and at 45 degrees. Enter finishes, Backspace takes a corner back and Esc stops.'
          : draw.how === 'rectangle'
            ? 'It lies along the nearest wall. Esc stops.'
            : 'Its corners can be moved afterwards. Esc stops.'}{' '}
        Use the cross takes the place at the cross in the middle of the map, for when you cannot tap.
      </p>
    </SidebarSection>
  )
}

/** Whether an area has a fence round it, what kind, and its gates. The fence stands in the campus model. */
function Fence({ area, set }: { area: ClosedArea; set: (patch: Partial<ClosedArea>, typed?: string) => void }) {
  const { fence, ring } = area
  const gates = fence?.gates ?? []
  const change = (patch: Partial<AreaFence>, typed?: string) =>
    fence && set({ fence: { ...fence, ...patch } }, typed && 'fence ' + typed)
  const setGates = (next: typeof gates, typed?: string) => change({ gates: next.length ? next : undefined }, typed)
  return (
    <SidebarSection title="Fence" className="space-y-3">
      <CheckboxField
        label="It has a fence round it"
        description="The fence is on the map in 3D, in place of the red or amber."
        checked={!!fence}
        onCheckedChange={(on) =>
          set(on ? { fence: newFence } : { fence: undefined, ...(area.mode === 'open' && { mode: 'closed' }) })
        }
      />
      {fence && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Kind"
              value={fence.kind}
              onChange={(e) => change({ kind: e.target.value as FenceKind })}
            >
              {Object.entries(fenceKinds).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </SelectField>
            <NumberField
              label="Height, m"
              value={fence.height}
              step={0.1}
              precision={1}
              {...FENCE_HEIGHT}
              updateOn="commit"
              onValueChange={(height) => change({ height }, 'height')}
            />
          </div>
          <CheckboxField
            label="Open on one side"
            description="Leaves out the side from the last corner back to the first."
            checked={!!fence.open}
            onCheckedChange={(on) => change({ open: on ? true : undefined })}
          />
          {gates.map((gate, i) => (
            <div key={i} className="flex items-end gap-2">
              <NumberField
                label={`Gate ${i + 1}, m wide`}
                value={gate.width}
                step={0.5}
                precision={1}
                {...GATE_WIDTH}
                updateOn="commit"
                onValueChange={(width) =>
                  setGates(
                    gates.map((g, k) => (k === i ? { ...g, width } : g)),
                    'gate ' + i,
                  )
                }
              />
              <Button size="sm" variant="outline" onClick={() => setGates(gates.filter((_, k) => k !== i))}>
                <X /> Remove gate {i + 1}
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setGates([...gates, { at: rounded('outdoors', [middleOfFence(ring, fence.open)])[0], width: 4 }])
            }
          >
            <Plus /> Add a gate
          </Button>
          {gates.length > 0 && (
            <p className="text-xs leading-5 text-muted-foreground">
              Drag a gate along the fence on the map, or move it with the left and right arrow keys.
            </p>
          )}
        </>
      )}
    </SidebarSection>
  )
}

/** The floors that share a drawing with this one, so that the same outline is the same place. */
const floorsBeside = (surface: Surface): Storey[] =>
  surface === 'outdoors'
    ? []
    : (['B', '1', '2', '3', '4', '11-1', '11-2', '14-1', '14-2', '14-3'] as const).filter(
        (s) => s !== surface && venueOf(s) === venueOf(surface),
      )

function Form({ area, rules, act, choose, tool, ...step }: AccessStep & { area: ClosedArea }) {
  const error = problemOf(step, area)
  const others = floorsBeside(area.floor)
  const [target, setTarget] = useState(others[0])
  const set = (patch: Partial<ClosedArea>, typed?: string) =>
    act((all) => putItem(all, 'areas', { ...area, ...patch }), typed && 'area ' + area.id + ' ' + typed)
  return (
    <>
      <BackTo label="All areas" onClick={() => choose({ chosen: undefined })} />
      <SidebarSection className="space-y-3">
        {tool.said && <InlineAlert tone="warning" title={tool.said} />}
        <Words
          label="Name"
          value={area.name}
          error={area.name.trim() ? undefined : 'Give it a name.'}
          onChange={(name) => set({ name }, 'name')}
        />
        <SegmentedControl
          label="What it does"
          value={area.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: 'closed', label: 'Closed' },
            { value: 'avoid', label: 'Avoid' },
            ...(area.fence ? [{ value: 'open' as const, label: 'Open' }] : []),
          ]}
        />
        <p className="text-xs text-muted-foreground">
          {
            {
              closed: 'Nobody walks through.',
              avoid: 'Directions go round it when possible.',
              open: 'People walk in through its gates.',
            }[area.mode]
          }
        </p>
        <Words
          label="Reason visitors see"
          placeholder="Such as Floor cleaning"
          value={area.reason}
          onChange={(reason) => set({ reason }, 'reason')}
        />
        <Dates from={area.from} to={area.to} onChange={(dates, typed) => set(dates, typed)} />
        {area.hours ? (
          <HoursFields
            value={area.hours}
            error={error}
            onChange={(hours, typed) => set({ hours }, typed && 'hours ' + typed)}
          />
        ) : (
          <>
            {error && area.name.trim() && <InlineAlert tone="warning" title={error} />}
            <Button size="sm" variant="outline" onClick={() => set({ hours: { week: {} } })}>
              Only at some hours
            </Button>
          </>
        )}
        {area.hours && (
          <p className="text-xs text-muted-foreground">Here “open” hours are when the area is blocked off.</p>
        )}
        <Words label="Note" value={area.note} onChange={(note) => set({ note }, 'note')} />
      </SidebarSection>
      {area.floor === 'outdoors' && <Fence area={area} set={set} />}
      <SidebarSection title="On the map" className="space-y-3">
        <p className="text-sm">
          {[
            surfaceName(area.floor),
            plural(area.ring.length, 'corner'),
            Math.round(squareMetres(area.ring.map(measureOf(area.floor).to))) + ' m²',
          ].join(' · ')}
        </p>
        <p className="text-xs leading-5 text-muted-foreground">
          Drag a corner to move it, a + to add one, or the arrows in the middle to move the whole area. Double-click a
          corner to remove it. With the keyboard, Tab to a corner and use the arrow keys or Delete.
        </p>
        {others.length > 0 && (
          <div className="flex items-end gap-2">
            <SelectField
              label="Copy to another floor"
              fieldClassName="min-w-0 flex-1"
              value={target}
              onChange={(e) => setTarget(e.target.value as Storey)}
            >
              {others.map((floor) => (
                <option key={floor} value={floor}>
                  {surfaceName(floor)}
                </option>
              ))}
            </SelectField>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const id = freshId(rules.areas, area.name)
                act((all) => putItem(all, 'areas', { ...area, id, floor: target }))
                choose({ chosen: id, show: true })
              }}
            >
              <Copy /> Copy
            </Button>
          </div>
        )}
        <ConfirmRemoveButton
          label="Remove area"
          question={'Remove ' + (area.name || 'this area') + '?'}
          detail="People can walk there again. Undo brings it back."
          confirmLabel="Remove"
          onConfirm={() => {
            act((all) => dropItem(all, 'areas', area.id))
            choose({ chosen: undefined })
          }}
        >
          Remove area
        </ConfirmRemoveButton>
      </SidebarSection>
    </>
  )
}
