import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { panelToggle } from '../panels'
import type { StreetEditor } from './history'
import {
  blockEnd,
  blockTypes,
  cm,
  distance,
  locateUtility,
  maxUtilities,
  networks,
  nextBlock,
  utilityWarnings,
  type Block,
  type Frontage,
  type Utility,
  type UtilityKind,
  type Zone,
} from './profile'

export function LengthField({
  label,
  value,
  min,
  max,
  step = 0.1,
  onChange,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  disabled?: boolean
}) {
  return (
    <NumberField
      label={label}
      aria-label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      precision={2}
      unit="m"
      updateOn="commit"
      stepMode="increment"
      disabled={disabled}
      onValueChange={(n) => onChange(cm(n))}
    />
  )
}

export function Blocks({ band, length, change }: { band: Zone; length: number; change: (blocks: Block[]) => void }) {
  const { blocks } = band
  const next = nextBlock(blocks, length)
  return (
    <CollapsibleSection
      label="Along the street"
      summary={`${blocks.length} blocks`}
      contentClassName="space-y-3 p-3 pt-0"
    >
      <p className="text-xs text-muted-foreground">
        Use part of this zone for another activity. Distances start at the near end of the plan.
      </p>
      {blocks.map((block, i) => {
        const end = blocks[i + 1]?.start ?? length
        const update = (patch: Partial<Block>) => change(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)))
        return (
          <div key={i} className="space-y-2 rounded-md border p-2">
            <div className="flex items-end gap-2">
              <SelectField
                label={`Block ${i + 1}`}
                fieldClassName="flex-1"
                value={block.kind}
                onChange={(event) => update({ kind: event.target.value as Block['kind'] })}
              >
                {Object.entries(blockTypes).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectField>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove block ${i + 1}`}
                onClick={() => change(blocks.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <LengthField
                label="Start"
                value={block.start}
                min={i ? blockEnd(blocks[i - 1]) : 0}
                max={cm(end - block.length)}
                onChange={(start) => update({ start })}
              />
              <LengthField
                label="Length"
                value={block.length}
                min={1}
                max={cm(end - block.start)}
                onChange={(length) => update({ length })}
              />
            </div>
          </div>
        )
      })}
      <Button
        variant="outline"
        size="sm"
        disabled={!next}
        onClick={() => next && change([...blocks, next].sort((a, b) => a.start - b.start))}
      >
        <Plus />
        Add block
      </Button>
    </CollapsibleSection>
  )
}

export function Buildings({ profile, edit }: StreetEditor) {
  return (
    <CollapsibleSection
      label="Buildings"
      summary={`${profile.left.floors} and ${profile.right.floors} floors`}
      contentClassName="space-y-3 p-3 pt-0"
    >
      <p className="text-xs text-muted-foreground">One floor is 3 m. Set floors to zero for an open side.</p>
      {(['left', 'right'] as const).map((side) => {
        const facade = profile[side]
        const update = (patch: Partial<Frontage>) => edit({ [side]: { ...facade, ...patch } })
        return (
          <fieldset key={side} className="grid min-w-0 grid-cols-[.65fr_1fr_1fr] gap-2">
            <legend className="mb-1 text-xs font-medium capitalize">{side} side</legend>
            <NumberField
              label="Floors"
              min={0}
              max={10}
              value={facade.floors}
              updateOn="commit"
              precision={0}
              onValueChange={(n) => update({ floors: Math.round(n) })}
            />
            <LengthField
              label="Setback"
              min={0}
              max={15}
              value={facade.setback}
              onChange={(setback) => update({ setback })}
            />
            <SelectField
              label="Ground floor"
              value={facade.use}
              onChange={(e) => update({ use: e.target.value as Frontage['use'] })}
            >
              <option value="shops">Shops</option>
              <option value="homes">Homes</option>
              <option value="office">Office</option>
            </SelectField>
          </fieldset>
        )
      })}
    </CollapsibleSection>
  )
}

export function Utilities({ profile, edit }: StreetEditor) {
  const [kind, setKind] = useState<UtilityKind>('water')
  const { utilities, width } = profile
  const free = locateUtility(profile, kind)
  const warnings = utilities.map((_, i) => utilityWarnings(profile, i))
  const issues = warnings.filter((w) => w.length).length
  function add() {
    const network = networks[kind]
    edit({ utilities: [...utilities, { kind, depth: network.depth, fraction: free ?? 0.5 }] })
  }
  return (
    <CollapsibleSection
      label="Underground utilities"
      toggleProps={panelToggle('utilities')}
      summary={`${utilities.length} lines · ${issues} flagged`}
      contentClassName="space-y-3 p-3 pt-0"
    >
      <p className="text-xs leading-5 text-muted-foreground">
        Section and plan show approximate locations. Each pipe reserves 0.4 m on either side, with 1 m around tree axes
        and 0.5 m of cover. Depth is measured below road level. Horizontal checks ignore depth separation.
      </p>
      <div className="flex items-end gap-2">
        <SelectField
          label="Utility type"
          fieldClassName="flex-1"
          value={kind}
          onChange={(e) => setKind(e.target.value as UtilityKind)}
        >
          {Object.entries(networks).map(([key, network]) => (
            <option key={key} value={key}>
              {network.label}
            </option>
          ))}
        </SelectField>
        <Button size="sm" variant="outline" disabled={utilities.length >= maxUtilities} onClick={add}>
          <Plus />
          Add utility
        </Button>
      </div>
      {free === null && <InlineAlert tone="warning">No clear gap. New lines will start at the centre.</InlineAlert>}
      {utilities.map((u, i) => {
        const network = networks[u.kind]
        const best = locateUtility(profile, u.kind, i)
        const update = (patch: Partial<Utility>) =>
          edit({ utilities: utilities.map((v, j) => (j === i ? { ...v, ...patch } : v)) })
        return (
          <div key={i} className="space-y-2 border-t pt-2">
            <div className="flex items-center gap-2 text-xs font-medium">
              <MapSwatch color={network.color} shape="dot" />
              <span className="flex-1">
                {network.label} · Ø {distance(2 * network.radius)}
              </span>
              <TextButton
                disabled={best === null || best === u.fraction}
                onClick={() => best !== null && update({ fraction: best })}
              >
                Auto-place
              </TextButton>
              <TextButton
                tone="danger"
                aria-label={`Remove ${network.label}`}
                onClick={() => edit({ utilities: utilities.filter((_, j) => j !== i) })}
              >
                <Trash2 className="size-4" />
              </TextButton>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <LengthField
                label="Axis from left"
                min={0}
                max={width}
                value={cm(width * u.fraction)}
                onChange={(n) => update({ fraction: Number((n / width).toFixed(6)) })}
              />
              <LengthField
                label="Axis depth"
                min={0.2}
                max={5}
                value={u.depth}
                onChange={(depth) => update({ depth })}
              />
            </div>
            {warnings[i].length > 0 && <InlineAlert tone="warning">{warnings[i].join(' · ')}</InlineAlert>}
          </div>
        )
      })}
    </CollapsibleSection>
  )
}
