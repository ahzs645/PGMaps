import { useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, FlipHorizontal2, Lock, MapPin, Plus, Redo2, Trash2, Undo2 } from 'lucide-react'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { panelToggle } from '../panels'
import { Blocks, Buildings, LengthField, Utilities } from './Details'
import type { StreetEditor } from './history'
import {
  acceptsBlocks,
  bandMax,
  bandMin,
  blockEnd,
  cm,
  crossing,
  distance,
  fitProfile,
  makeZone,
  maxZones,
  mirrorStreet,
  presetProfile,
  presets,
  streetMax,
  zones,
  type Zone,
  type ZoneKind,
} from './profile'

/** Called, never rendered as a component: a styled select reads only the `<option>` elements it is given. */
function zoneOptions(withBlocks = false) {
  return (Object.keys(zones) as ZoneKind[]).map((kind) => (
    <option key={kind} value={kind} disabled={withBlocks && !acceptsBlocks(kind)}>
      {zones[kind].label}
    </option>
  ))
}

function ZoneEditor({ profile, selected, select, edit }: StreetEditor) {
  const [newKind, setNewKind] = useState<ZoneKind>('walk')
  const { bands } = profile
  const band = bands[selected]
  const category = band && zones[band.kind]
  const atLimit = bands.length >= maxZones
  function insert(zone: Zone) {
    const next = bands.slice()
    next.splice(selected + 1, 0, zone)
    edit({ bands: next }, selected + 1)
  }
  function update(patch: Partial<Zone>) {
    edit({ bands: bands.map((b, i) => (i === selected ? { ...b, ...patch } : b)) })
  }
  function move(to: number) {
    const next = [...bands]
    next.splice(selected, 1)
    next.splice(to, 0, band)
    edit({ bands: next }, to)
  }
  return (
    <>
      <SidebarSection
        title="Street zones"
        actions={
          band && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="px-2"
                title="Move left"
                aria-label="Move zone left"
                disabled={!selected}
                onClick={() => move(selected - 1)}
              >
                <ArrowLeft />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="px-2"
                title="Move right"
                aria-label="Move zone right"
                disabled={selected === bands.length - 1}
                onClick={() => move(selected + 1)}
              >
                <ArrowRight />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="px-2"
                title="Duplicate"
                aria-label="Duplicate zone"
                disabled={atLimit}
                onClick={() => insert({ ...band })}
              >
                <Copy />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="px-2"
                title="Remove"
                aria-label="Remove zone"
                onClick={() => edit({ bands: bands.filter((_, i) => i !== selected) })}
              >
                <Trash2 />
              </Button>
            </>
          )
        }
      >
        <div className="space-y-3">
          {band && (
            <>
              <SelectField
                label="Selected zone"
                aria-label="Selected zone"
                hideLabel
                value={selected}
                onChange={(e) => select(Number(e.target.value))}
              >
                {bands.map((b, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {zones[b.kind].label} · {distance(b.width)}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Zone type"
                aria-label="Zone type"
                value={band.kind}
                onChange={(e) => {
                  const kind = e.target.value as ZoneKind
                  update({
                    kind,
                    direction: zones[kind].directed ? band.direction : 1,
                    level: band.level === category.level ? zones[kind].level : band.level,
                  })
                }}
              >
                {zoneOptions(!!band.blocks.length)}
              </SelectField>
              {!!band.blocks.length && (
                <p className="text-xs text-muted-foreground">Remove the blocks to enable continuous zone types.</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <LengthField
                  label="Zone width"
                  value={band.width}
                  min={bandMin}
                  max={bandMax}
                  step={0.05}
                  disabled={band.locked}
                  onChange={(width) => update({ width })}
                />
                <LengthField
                  label="Surface level"
                  value={band.level}
                  min={-0.5}
                  max={0.5}
                  step={0.05}
                  onChange={(level) => update({ level })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ToggleRow
                  label="Lock width"
                  layout="tile"
                  icon={Lock}
                  active={band.locked}
                  onClick={() => update({ locked: !band.locked })}
                />
                {category.directed && (
                  <SegmentedControl
                    label="Travel direction"
                    size="sm"
                    fullWidth={false}
                    value={band.direction === 1 ? 'forward' : 'back'}
                    options={[
                      { value: 'forward', label: 'Forward' },
                      { value: 'back', label: 'Reverse' },
                    ]}
                    onChange={(value) => update({ direction: value === 'forward' ? 1 : -1 })}
                  />
                )}
              </div>
              {band.width < category.minimum && (
                <InlineAlert tone="warning">
                  Below the {distance(category.minimum)} design allowance for this zone.
                </InlineAlert>
              )}
            </>
          )}
          <div className="flex items-end gap-2">
            <SelectField
              label={band ? 'Insert after selection' : 'First zone'}
              value={newKind}
              fieldClassName="flex-1"
              onChange={(e) => setNewKind(e.target.value as ZoneKind)}
            >
              {zoneOptions()}
            </SelectField>
            <Button size="sm" variant="outline" disabled={atLimit} onClick={() => insert(makeZone(newKind))}>
              <Plus />
              Add zone
            </Button>
          </div>
          {atLimit && (
            <p className="text-xs text-muted-foreground">Remove a zone to add another. The limit is {maxZones}.</p>
          )}
        </div>
      </SidebarSection>
      {band && acceptsBlocks(band.kind) && (
        <Blocks band={band} length={profile.length} change={(blocks) => update({ blocks })} />
      )}
    </>
  )
}

export function StreetPanel({ editor, onMap, placed }: { editor: StreetEditor; onMap?: () => void; placed?: boolean }) {
  const { profile, selected, edit, undo, redo } = editor
  const { bands, name, width, length } = profile
  const { remaining, width: used } = layoutStreetBands(bands, width)
  const fitted = fitProfile(profile)
  const short = bands.filter((band) => band.width < zones[band.kind].minimum)
  const minLength = Math.max(8, ...bands.flatMap((b) => b.blocks.map(blockEnd)))
  const crosswalk = crossing(profile)
  const conflict = crosswalk
    ? bands.findIndex((band) => band.blocks.some((b) => b.start < crosswalk.end && blockEnd(b) > crosswalk.start))
    : -1
  return (
    <>
      <SidebarSection
        title="Street profile"
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              title="Undo (Ctrl+Z)"
              aria-label="Undo street edit"
              disabled={!undo}
              onClick={undo}
            >
              <Undo2 />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo street edit"
              disabled={!redo}
              onClick={redo}
            >
              <Redo2 />
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Street name">
              <input
                key={name}
                defaultValue={name}
                maxLength={80}
                className={FORM_INPUT_CLASS}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
                onBlur={(e) => {
                  const next = e.currentTarget.value.replace(/\p{Cc}/gu, ' ').trim() || name
                  e.currentTarget.value = next
                  if (next !== name) edit({ name: next })
                }}
              />
            </FormField>
            <SelectField
              label="Street template"
              aria-label="Street template"
              value=""
              onChange={(event) => edit(presetProfile(name, event.target.value), 0)}
            >
              <option disabled value="">
                Load a layout
              </option>
              {Object.keys(presets).map((key) => (
                <option key={key}>{key}</option>
              ))}
            </SelectField>
            <LengthField
              label="Right-of-way"
              value={width}
              min={bandMin}
              max={streetMax}
              step={0.5}
              onChange={(width) => edit({ width })}
            />
            <LengthField
              label="Plan length"
              value={length}
              min={minLength}
              max={80}
              step={1}
              onChange={(length) => edit({ length })}
            />
          </div>
          <StatGroup
            variant="tiles"
            size="sm"
            columns={3}
            items={[
              { label: 'Used', value: distance(used) },
              {
                label: remaining < 0 ? 'Over by' : 'Available',
                value: distance(Math.abs(remaining)),
                tone: remaining < 0 ? 'danger' : remaining ? 'warning' : 'success',
              },
              { label: 'Zones', value: bands.length },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" disabled={!fitted || remaining === 0} onClick={() => fitted && edit({ bands: fitted })}>
              Fit to width
            </Button>
            <TextButton disabled={!bands.length || !remaining} onClick={() => edit({ width: cm(used) })}>
              Use total
            </TextButton>
            <TextButton
              aria-label="Mirror street"
              disabled={!bands.length}
              onClick={() => edit(mirrorStreet(profile), bands.length - 1 - selected)}
            >
              <FlipHorizontal2 className="size-3.5" />
              Mirror
            </TextButton>
          </div>
          {bands.length > 0 && !fitted && (
            <InlineAlert tone="warning">
              Fitting would violate a lock or width allowance. Adjust the right-of-way or use the total.
            </InlineAlert>
          )}
          {conflict >= 0 && crosswalk && (
            <InlineAlert tone="warning">
              <TextButton onClick={() => editor.select(conflict)}>Zone {conflict + 1}</TextButton> has a block in the
              crosswalk between {distance(crosswalk.start)} and {distance(crosswalk.end)}. Move the block or turn off
              the crosswalk in display options.
            </InlineAlert>
          )}
          {onMap && (
            <Button className="w-full" size="sm" variant="outline" onClick={onMap} disabled={!bands.length}>
              <MapPin />
              {placed ? 'Move street on site' : 'Place on site'}
            </Button>
          )}
        </div>
      </SidebarSection>
      <ZoneEditor {...editor} />
      <Buildings {...editor} />
      <Utilities {...editor} />
      <CollapsibleSection
        label="Width checks"
        toggleProps={panelToggle('width')}
        summary={`${short.length} below allowance`}
        contentClassName="space-y-2 p-3 pt-0 text-xs text-muted-foreground"
      >
        <p>
          These are illustrative design allowances. Verify local codes, accessibility and emergency access before using
          this layout.
        </p>
        {bands.map(
          (b, i) =>
            b.width < zones[b.kind].minimum && (
              <TextButton key={i} onClick={() => editor.select(i)} className="block">
                {i + 1} · {zones[b.kind].label} · {distance(b.width)} of {distance(zones[b.kind].minimum)}
              </TextButton>
            ),
        )}
      </CollapsibleSection>
    </>
  )
}
