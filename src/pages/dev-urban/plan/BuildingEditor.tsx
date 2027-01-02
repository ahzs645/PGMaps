import { useId, useState } from 'react'
import { Copy, Focus, Move, Pencil, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import {
  buildingFloorCount,
  buildingHeightM,
  transformFootprint,
  type BuildingChange,
} from '@pgmaps/geo-toolkit/planning'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, NullableNumberField, NumberField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { formatMeasure, formatNumber } from '@/lib/format'
import { BUILDING_USES, type SelectBuilding, type SiteBuilding, type StartDraw, type UrbanScenario } from '../types'
import { BuildingSketch } from './BuildingSketch'
import { FloorUses } from './FloorUses'
import { designBuilding, drawPolygon, type BuildingRow } from './buildings'

const changeTones = { added: 'success', edited: 'orange', removed: 'danger', unchanged: 'neutral' } as const
export const changeLabels = { added: 'Added', edited: 'Edited', removed: 'Removed', unchanged: 'Unchanged' }

export function ChangeBadge({ change }: { change: BuildingChange }) {
  return <Badge tone={changeTones[change]}>{changeLabels[change]}</Badge>
}

interface EditorProps {
  scenario: UrbanScenario
  row: BuildingRow
  baseline: boolean
  onSelect: SelectBuilding
  onSave: (building: SiteBuilding) => void
  onPlace: (building: SiteBuilding) => void
  onDelete: () => void
  onDraw: StartDraw
}

/** Store one undo step per field edit, including keyboard confirmation. */
function TextField({
  label,
  value,
  list,
  onCommit,
}: {
  label: string
  value: string
  list?: string
  onCommit: (value: string) => void
}) {
  return (
    <FormField label={label}>
      <input
        key={value}
        className={FORM_INPUT_CLASS}
        maxLength={100}
        list={list}
        defaultValue={value}
        placeholder="Unknown"
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur()
        }}
        onBlur={(event) => {
          const next = event.currentTarget.value.trim()
          event.currentTarget.value = value
          if (next !== value) onCommit(next)
        }}
      />
    </FormField>
  )
}

function BuildingFields({
  building,
  floorHeightM,
  onSave,
}: {
  building: SiteBuilding
  floorHeightM: number
  onSave: EditorProps['onSave']
}) {
  const uses = useId()
  const [blocked, setBlocked] = useState<SiteBuilding>()
  const highest = building.floorUses?.[building.floorUses.length - 1]?.last ?? 0
  const updateFloors = (value: number | null) => {
    const floors = value === null ? null : Math.round(value)
    if ((floors ?? 0) < highest) {
      setBlocked(building)
      return
    }
    setBlocked(undefined)
    onSave({ ...building, floors })
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Building name"
          value={building.name}
          onCommit={(name) => name && onSave({ ...building, name })}
        />
        <TextField
          label="Building use"
          value={building.use ?? ''}
          list={uses}
          onCommit={(use) => onSave({ ...building, use: use || null })}
        />
        <datalist id={uses}>
          {BUILDING_USES.map((use) => (
            <option key={use} value={use} />
          ))}
        </datalist>
      </div>
      <div className="grid grid-cols-3 items-end gap-2">
        <NullableNumberField
          label="Height"
          aria-label="Height"
          unit="m"
          min={0.1}
          max={1200}
          step={0.1}
          updateOn="commit"
          value={building.heightM}
          placeholder={building.floors === null ? 'Unknown' : 'Estimate'}
          onValueChange={(heightM) => onSave({ ...building, heightM })}
        />
        <NullableNumberField
          label="Floors"
          aria-label="Floors"
          min={1}
          max={300}
          updateOn="commit"
          value={building.floors}
          placeholder={building.heightM === null ? 'Unknown' : 'Estimate'}
          onValueChange={updateFloors}
        />
        <NullableNumberField
          label="Recorded year"
          aria-label="Recorded year"
          min={1}
          max={9999}
          updateOn="commit"
          value={building.year ?? null}
          placeholder="Unknown"
          onValueChange={(year) => onSave({ ...building, year: year === null ? null : Math.round(year) })}
        />
      </div>
      {blocked === building && (
        <InlineAlert tone="warning">
          Floor {highest} has an assigned use. Edit or clear the affected ranges in Floor uses before reducing or
          clearing the count.
        </InlineAlert>
      )}
      <p className="text-xs text-muted-foreground">
        Clear height or floors to estimate from the other at {formatMeasure(floorHeightM, 'm')} per floor. Clear both
        for unknown.
      </p>
      <FloorUses building={building} list={uses} onSave={onSave} />
    </>
  )
}

export function BuildingEditor({ scenario, row, baseline, onSelect, onSave, onPlace, onDraw, onDelete }: EditorProps) {
  const { building, original, footprintM2, change } = row
  const { floorHeightM } = scenario
  const [angle, setAngle] = useState(15)
  const [error, setError] = useState('')
  const floors = buildingFloorCount(building, floorHeightM)
  const height = buildingHeightM(building, floorHeightM)
  const move = (duplicate: boolean) =>
    onDraw({
      tool: 'place',
      onFinish([point]) {
        const geometry = transformFootprint(building.geometry, 0, point)
        onPlace(
          duplicate
            ? designBuilding(scenario, geometry, building, building.name)
            : { ...building, geometry, groundM: null },
        )
      },
    })
  const rotate = () => {
    setError('')
    try {
      const geometry = transformFootprint(building.geometry, angle)
      onPlace({ ...building, geometry })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cannot rotate this building here.')
    }
  }
  return (
    <SidebarSection
      title={building.name}
      actions={
        <>
          <ChangeBadge change={change} />
          <TextButton tone="muted" aria-label="Focus building" onClick={() => onSelect(building.id, true)}>
            <Focus size={16} />
          </TextButton>
          <TextButton tone="muted" aria-label="Clear building selection" onClick={() => onSelect(null)}>
            <X size={16} />
          </TextButton>
        </>
      }
      className="space-y-2"
    >
      <div className="break-words text-xs text-muted-foreground">
        {building.source}
        {building.year != null && ` · ${building.year}`} · {building.floorUses?.length ? 'Default use · ' : ''}
        {building.use || 'Unknown use'}
        <div className="mt-1 font-medium tabular-nums text-foreground">
          {formatNumber(footprintM2)} m² in site · {building.heightM === null && height !== null && '≈'}
          {formatMeasure(height, 'm', { fallback: 'Height unknown' })} ·{' '}
          {building.floors === null && floors !== null && '≈'}
          {floors === null ? 'Floors unknown' : `${floors} ${floors === 1 ? 'floor' : 'floors'}`}
        </div>
      </div>
      <BuildingSketch building={building} floorHeightM={floorHeightM} />
      {baseline && <FloorUses building={building} />}
      {!baseline && (
        <>
          <BuildingFields building={building} floorHeightM={floorHeightM} onSave={onSave} />
          <div className="grid grid-cols-3 gap-1.5">
            <Button variant="outline" size="sm" touchSize="default" className="gap-1 px-1" onClick={() => move(false)}>
              <Move />
              Move
            </Button>
            <Button variant="outline" size="sm" touchSize="default" className="gap-1 px-1" onClick={() => move(true)}>
              <Copy />
              Duplicate
            </Button>
            <Button
              variant="outline"
              size="sm"
              touchSize="default"
              className="gap-1 px-1"
              onClick={() =>
                onDraw({
                  tool: 'building',
                  onFinish: (points) => onPlace({ ...building, geometry: drawPolygon(points), groundM: null }),
                })
              }
            >
              <Pencil />
              Redraw
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <NumberField
              label="Clockwise rotation"
              unit="°"
              min={-360}
              max={360}
              step={1}
              value={angle}
              onValueChange={setAngle}
              fieldClassName="flex-1"
            />
            <Button variant="outline" size="sm" onClick={rotate} disabled={angle % 360 === 0}>
              <RotateCw />
              Rotate
            </Button>
          </div>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          <div className="flex flex-wrap items-center justify-between gap-1">
            {original && change === 'edited' && row.originalInSite && (
              <TextButton onClick={() => onSave(original)}>
                <RotateCcw size={14} />
                Restore original
              </TextButton>
            )}
            <TextButton tone="danger" onClick={onDelete}>
              <Trash2 size={14} />
              Delete building
            </TextButton>
          </div>
        </>
      )}
    </SidebarSection>
  )
}
