import { useState, type FormEvent } from 'react'
import { validateFloorUses, type FloorUse } from '@pgmaps/geo-toolkit/planning'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, NumberField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import type { SiteBuilding } from '../types'
import { readLabel } from '../validation'

interface Props {
  building: SiteBuilding
  list?: string
  onSave?(building: SiteBuilding): void
}

function rangeLabel({ first, last }: FloorUse) {
  return first === last ? `floor ${first}` : `floors ${first}–${last}`
}

function Assignments({ building, list, onSave }: Props) {
  const { floors, floorUses: ranges = [] } = building
  const [editing, setEditing] = useState<number>()
  const [error, setError] = useState('')
  const available = ranges.reduce((next, range) => (range.first === next ? range.last + 1 : next), 1)
  const [first, setFirst] = useState(available)
  const [last, setLast] = useState(available)
  const [use, setUse] = useState('')
  if (!floors) return <p>Enter a floor count above to assign uses. A count estimated from height can change.</p>

  const edit = (range?: FloorUse) => {
    setEditing(range?.first)
    setFirst(range?.first ?? available)
    setLast(range?.last ?? available)
    setUse(range?.use ?? '')
    setError('')
  }
  const save = (next: FloorUse[]) => onSave?.({ ...building, floorUses: next.length ? next : undefined })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next = ranges.filter((range) => range.first !== editing)
    try {
      next.push({ first, last, use: readLabel(use, 'floor use') })
      next.sort((a, b) => a.first - b.first)
      validateFloorUses(floors, next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Check the floor range and use.')
      return
    }
    save(next)
    edit()
  }

  return (
    <>
      <p className="[overflow-wrap:anywhere]">
        Floor 1 is the ground floor. Other floors inherit the building use ({building.use || 'unknown'}) unless assigned
        here.
      </p>
      {ranges.length > 0 && (
        <ul className="max-h-44 space-y-1 overflow-y-auto" aria-label="Assigned floor uses">
          {ranges.map((range) => (
            <li key={range.first} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="font-medium">{range.use}</span> · {rangeLabel(range)}
              </span>
              {onSave && (
                <>
                  <TextButton aria-label={`Edit ${rangeLabel(range)}`} onClick={() => edit(range)}>
                    Edit
                  </TextButton>
                  <TextButton
                    tone="danger"
                    aria-label={`Clear ${rangeLabel(range)}`}
                    onClick={() => save(ranges.filter((item) => item !== range))}
                  >
                    Clear
                  </TextButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {onSave && (editing || available <= floors) && (
        <form onSubmit={submit} onChange={() => setError('')} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label="First floor"
              aria-label="First floor"
              min={1}
              max={floors}
              value={first}
              onValueChange={(value) => {
                setFirst(value)
                setLast(Math.max(value, last))
              }}
            />
            <NumberField
              label="Last floor"
              aria-label="Last floor"
              min={first}
              max={floors}
              value={last}
              onValueChange={setLast}
            />
          </div>
          <FormField label="Floor use">
            <input
              className={FORM_INPUT_CLASS}
              aria-label="Floor use"
              list={list}
              maxLength={100}
              value={use}
              onChange={(e) => setUse(e.target.value)}
            />
          </FormField>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={!use.trim()}>
              {editing ? 'Save range' : 'Add range'}
            </Button>
            {editing && <TextButton onClick={() => edit()}>Cancel</TextButton>}
          </div>
        </form>
      )}
    </>
  )
}

export function FloorUses(props: Props) {
  const { floors, floorUses } = props.building
  const count = floorUses?.length ?? 0
  if (!props.onSave && !count) return null
  return (
    <CollapsibleSection
      label="Floor uses"
      toggleProps={{ 'aria-label': 'Floor uses' }}
      className="rounded-md border"
      summary={count ? `${count} ${count === 1 ? 'range' : 'ranges'}` : 'Assign by floor'}
      summaryWhenCollapsedOnly
      contentClassName="space-y-2 px-3 pb-3 text-xs leading-5"
    >
      <Assignments key={JSON.stringify([floors, floorUses])} {...props} />
    </CollapsibleSection>
  )
}
