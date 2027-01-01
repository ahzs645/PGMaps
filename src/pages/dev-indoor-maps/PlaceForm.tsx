import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, MapPin, Move, Signpost, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import {
  CheckboxField,
  FORM_INPUT_CLASS,
  FormField,
  NullableNumberField,
  NumberField,
  SelectField,
} from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { useAtomSet } from '@effect/atom-react'
import { SearchableSelectField } from '@pgmaps/geo-toolkit/ui/searchable-select-field'
import { NUDGE } from './editor/editorKeys'
import { BUMP_WIDTH } from './bumpPieces'
import { HYDRANT_HEIGHT } from './hydrantPieces'
import { MarkIcon } from './campusMarkIcons'
import { LogoField } from './LogoField'
import {
  buildingOf,
  canFace,
  flags,
  bumpWidths,
  hydrantHeights,
  hydrantPaints,
  phonePaints,
  groupIds,
  markColour,
  markGroups,
  markInk,
  markKinds,
  noDirections,
  isFlag,
  isPaint,
  isSignShape,
  onFloor,
  wayFaced,
  waysToFace,
  type CampusMark,
  type MarkFloor,
  type MarkKind,
} from './campusMarks'
import { copyMark, editMark, moveMark, removeMark, revertMark, type MarkSpot } from './marksDraft'
import { nudged, roomNear, roomsOn, spotAcross, spotOn } from './markPlace'
import { CAMPUS_ZONE } from './openHours'
import { changeText, floorOptions, kindNames, type PlaceShared } from './PlaceParts'
import { hasLetters } from './signs/signLetters'
import { designOf, outdoorDesigns } from './signs/signDesigns'
import { placeToolAtom } from './state/placeTool'
import { useDark } from './useDark'
import type { XY } from './walking'

/** Everything about one place. */
export default function PlaceForm({
  mark,
  campus,
  desk,
  preview,
  act,
  tool,
  choose,
  onShow,
  onMap,
  onNudge,
}: PlaceShared & { mark: CampusMark; onNudge: (right: number, up: number) => void }) {
  const setTool = useAtomSet(placeToolAtom)
  const dark = useDark()
  const { id, kind, name, floor, at, room, building } = mark
  const change = preview.changes.find((c) => c.id === id)
  const problems = preview.problems.filter((problem) => problem.id === id)
  const inside = onFloor(mark)
  const rooms = inside ? roomsOn(mark.floor, campus.modelRooms) : []
  const near = roomNear(rooms, at)
  const buildings = [...new Set([...rooms.map((r) => r.number.slice(0, 2)), building ?? ''])].filter(Boolean).sort()
  const set = (patch: Parameters<typeof editMark>[2], field?: string) =>
    act({ edit: (marks) => editMark(marks, id, patch), field: field && field + ' ' + id })
  const move = (spot: MarkSpot) => act({ edit: (marks) => moveMark(marks, id, spot) })
  const moveTo = (to: XY) => move(inside ? spotOn(mark.floor, to, campus.modelRooms) : { floor, at: to })
  /** A room says which building it is in. */
  const setRoom = (number: string | null) =>
    set({ room: number ?? undefined, ...(number && { building: number.slice(0, 2) }) })
  const pad = [
    { label: 'Up', icon: ArrowUp, by: [0, 1] },
    { label: 'Left', icon: ArrowLeft, by: [-1, 0] },
    { label: 'Right', icon: ArrowRight, by: [1, 0] },
    { label: 'Down', icon: ArrowDown, by: [0, -1] },
  ] as const
  const words = (field: 'note' | 'source', label: string, hint?: string) => (
    <FormField label={label} hint={hint}>
      <textarea
        rows={2}
        className={FORM_INPUT_CLASS}
        value={mark[field] ?? ''}
        onChange={(e) => set({ [field]: e.target.value }, field)}
      />
    </FormField>
  )
  return (
    <>
      <SidebarSection className="space-y-3">
        <TextButton onClick={() => choose()}>
          <ArrowLeft className="size-3.5" /> All places
        </TextButton>
        <div className="flex items-center gap-2">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-full"
            style={{ backgroundColor: markColour(mark, dark), color: markInk(dark) }}
          >
            <MarkIcon kind={kind} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold">{name.trim() || 'No name'}</h3>
            <p className="text-xs text-muted-foreground">
              {[markGroups[markKinds[kind].group].label, change && changeText(change)].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        {problems.length > 0 && (
          <InlineAlert tone={problems.some((p) => p.fix) ? 'warning' : 'info'} title="To check">
            <ul className="space-y-1">
              {problems.map(({ message }) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </InlineAlert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onShow(mark)
              onMap()
            }}
          >
            <MapPin /> Show on map
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              // Far enough to the side to be seen and taken hold of.
              const beside = nudged(mark, 1.5, 0, tool.bearing ?? 0)
              const spot = inside ? spotOn(mark.floor, beside, campus.modelRooms) : { floor, at: beside }
              const copy = copyMark(desk.marks, id, spot)
              act({ edit: () => copy.marks })
              choose(copy.marks.find((other) => other.id === copy.id))
            }}
          >
            <Copy /> Duplicate
          </Button>
          {change?.was && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => act({ edit: (marks) => revertMark(marks, desk.file, id) })}
            >
              <Undo2 /> Put back
            </Button>
          )}
          <ConfirmRemoveButton
            label={'Remove ' + (name.trim() || 'this place')}
            question="Remove this place?"
            detail="Undo brings it back."
            onConfirm={() => {
              act({ edit: (marks) => removeMark(marks, id) })
              choose()
            }}
          />
        </div>
      </SidebarSection>
      <SidebarSection title="What it is" className="space-y-3">
        <SelectField label="Kind" value={kind} onChange={(e) => set({ kind: e.target.value as MarkKind })}>
          {groupIds.map((group) => (
            <optgroup key={group} label={markGroups[group].label}>
              {kindNames
                .filter((other) => markKinds[other].group === group)
                .map((other) => (
                  <option key={other} value={other}>
                    {markKinds[other].label}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectField>
        {noDirections(kind) && <p className="text-xs leading-5 text-muted-foreground">Directions never lead here.</p>}
        <FormField label="Name" error={name.trim() ? undefined : 'It needs a name.'}>
          <input className={FORM_INPUT_CLASS} value={name} onChange={(e) => set({ name: e.target.value }, 'name')} />
        </FormField>
        {words(
          'note',
          'Note',
          kind === 'sign' || kind === 'road-sign'
            ? 'What it says, or where it points.'
            : 'Shown with it, such as “beside the cashier windows”.',
        )}
        {!inside && <LogoField logo={mark.logo} onChange={(logo) => set({ logo })} />}
        {words('source', 'Where this comes from', 'Such as a site visit or a photograph.')}
        <FormField label="Last checked on site" hint="Leave it empty if nobody has written it down.">
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={mark.checked ?? ''}
            onChange={(e) => set({ checked: e.target.value }, 'checked')}
          />
        </FormField>
        <TextButton onClick={() => set({ checked: new Date().toLocaleDateString('en-CA', { timeZone: CAMPUS_ZONE }) })}>
          Checked today
        </TextButton>
      </SidebarSection>
      <SidebarSection title="Where it is" className="space-y-3">
        <SelectField
          label="Floor"
          value={floor}
          onChange={(e) => {
            const spot = spotAcross(mark, e.target.value as MarkFloor, campus.modelRooms)
            move(spot)
            onShow({ ...mark, floor: spot.floor, at: spot.at })
          }}
        >
          {floorOptions(campus)}
        </SelectField>
        {inside && (
          <>
            {!buildingOf(mark.floor) && (
              <SelectField label="Building" value={building} onChange={(e) => set({ building: e.target.value })}>
                {buildings.map((code) => (
                  <option key={code} value={code}>
                    {'Building ' + code}
                  </option>
                ))}
              </SelectField>
            )}
            <SearchableSelectField
              label="Room"
              allLabel="No room"
              value={room ?? null}
              options={rooms.map(({ number }) => ({ id: number, label: number }))}
              onValueChange={setRoom}
            />
            {near && near.number !== room && (
              <p className="text-xs leading-5 text-muted-foreground">
                The closest is {near.number}, {near.metres.toFixed(1)} m away.{' '}
                <TextButton onClick={() => setRoom(near.number)}>Use it</TextButton>
              </p>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          {(inside ? ['Across, m', 'Down, m'] : ['Longitude', 'Latitude']).map((label, axis) => (
            <NumberField
              key={label}
              label={label}
              value={at[axis]}
              step={inside ? 0.1 : 0.00001}
              precision={inside ? 2 : 7}
              updateOn="commit"
              onValueChange={(value) => moveTo(axis ? [at[0], value] : [value, at[1]])}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Move a little">
          {pad.map(({ label, icon: Icon, by }) => (
            <Button
              key={label}
              size="icon-field"
              variant="outline"
              aria-label={'Move ' + label.toLowerCase()}
              title={'Move ' + label.toLowerCase()}
              onClick={(e) => {
                const step = e.shiftKey ? NUDGE.far : NUDGE.near
                onNudge(by[0] * step, by[1] * step)
              }}
            >
              <Icon />
            </Button>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTool((now) => ({ ...now, tap: 'move', outdoors: !inside, missed: undefined }))
              onMap()
            }}
          >
            <Move /> Tap a new spot
          </Button>
        </div>
        {!inside && canFace(kind) && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Its front faces"
              value={mark.faces === undefined ? '' : String(wayFaced(mark.faces).degrees)}
              onChange={(e) => set({ faces: e.target.value ? Number(e.target.value) : undefined })}
            >
              <option value="">Not known</option>
              {waysToFace.map(({ name, degrees }) => (
                <option key={name} value={degrees}>
                  {name[0].toUpperCase() + name.slice(1)}
                </option>
              ))}
            </SelectField>
            {mark.faces !== undefined && (
              <NumberField
                label="Degrees from north"
                value={mark.faces}
                step={5}
                precision={0}
                updateOn="commit"
                onValueChange={(value) => set({ faces: ((Math.round(value) % 360) + 360) % 360 }, 'faces')}
              />
            )}
          </div>
        )}
        {!inside && markKinds[kind].front && (
          <>
            <SelectField
              label="In 3D"
              value={mark.shape ?? ''}
              onChange={(e) => set({ shape: isSignShape(e.target.value) ? e.target.value : undefined })}
            >
              <option value="">Not shown</option>
              {outdoorDesigns.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            {mark.shape && (
              <Link
                to={`/dev/indoor-maps?view=signs&sign=${mark.shape}`}
                className="inline-flex items-center gap-1.5 text-xs text-primary underline-offset-4 hover:underline"
              >
                <Signpost className="size-3.5" /> See or change this sign’s drawing
              </Link>
            )}
            {designOf(mark.shape ?? '')?.items.some(({ type }) => type === 'said') && (
              <FormField
                label="Words on the sign"
                hint="A line here is a line on the sign. Only what can be read on the sign itself."
                error={hasLetters(mark.says ?? '') ? undefined : 'One of these letters cannot be drawn.'}
              >
                <textarea
                  rows={3}
                  className={FORM_INPUT_CLASS}
                  value={mark.says ?? ''}
                  onChange={(e) => set({ says: e.target.value || undefined }, 'says')}
                />
              </FormField>
            )}
            {mark.shape && mark.faces === undefined && (
              <p className="text-xs leading-5 text-muted-foreground">Choose which way it faces, and it shows in 3D.</p>
            )}
            {mark.faces !== undefined && (
              <CheckboxField
                label="It can be read from both sides"
                checked={!!mark.bothSides}
                onCheckedChange={(on) => set({ bothSides: on || undefined })}
              />
            )}
          </>
        )}
        {!inside && kind === 'flagpole' && (
          <SelectField
            label="Flag"
            value={mark.flag ?? ''}
            onChange={(e) => set({ flag: isFlag(e.target.value) ? e.target.value : undefined })}
          >
            <option value="">No flag</option>
            {Object.entries(flags).map(([flag, label]) => (
              <option key={flag} value={flag}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        {!inside && kind === 'hydrant' && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Colours"
              value={mark.paint ?? 'cream'}
              onChange={(e) => set({ paint: isPaint(kind, e.target.value) ? e.target.value : undefined })}
            >
              {Object.entries(hydrantPaints).map(([paint, label]) => (
                <option key={paint} value={paint}>
                  {label}
                </option>
              ))}
            </SelectField>
            <NumberField
              label="Height, m"
              value={mark.height ?? HYDRANT_HEIGHT}
              step={0.05}
              precision={2}
              min={hydrantHeights[0]}
              max={hydrantHeights[1]}
              updateOn="commit"
              onValueChange={(value) => set({ height: value }, 'height')}
            />
          </div>
        )}
        {!inside && kind === 'emergency-phone' && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Look"
              value={mark.paint ?? 'yellow'}
              onChange={(e) =>
                set({
                  paint: e.target.value !== 'yellow' && isPaint(kind, e.target.value) ? e.target.value : undefined,
                })
              }
            >
              {Object.entries(phonePaints).map(([paint, label]) => (
                <option key={paint} value={paint}>
                  {label}
                </option>
              ))}
            </SelectField>
            <NullableNumberField
              label="Number inside"
              value={mark.booth ?? null}
              step={1}
              precision={0}
              min={0}
              max={99}
              updateOn="commit"
              onValueChange={(value) => set({ booth: value ?? undefined }, 'booth')}
            />
          </div>
        )}
        {!inside && kind === 'speed-bump' && (
          <NumberField
            label="Across the road, m"
            value={mark.width ?? BUMP_WIDTH}
            step={0.5}
            precision={1}
            min={bumpWidths[0]}
            max={bumpWidths[1]}
            updateOn="commit"
            onValueChange={(value) => set({ width: value }, 'width')}
          />
        )}
        <CheckboxField
          label="Show it only when it is searched for"
          checked={!!mark.searchOnly || !!markKinds[mark.kind].quiet}
          disabled={!!markKinds[mark.kind].quiet}
          onCheckedChange={(on) => set({ searchOnly: on || undefined })}
        />
        <p className="text-xs leading-5 text-muted-foreground">
          Drag it on the map, or use the arrow keys: 20 cm a press, 2 m with Shift.
          {inside && ' The numbers are the floor drawing’s own metres.'}
        </p>
      </SidebarSection>
    </>
  )
}
