import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { SELECT } from '../DisplayControls'
import type { ExtraDimension } from './dimensions'
import type { FileOptions } from './localCloud'
import { groupFields, PART_NAMES, type ModelFields } from './modelFields'

const whole = ({ type, scale }: ExtraDimension) => type < 9 && Number.isInteger(scale)
const partsOf = (model: ModelFields<ExtraDimension>) =>
  (Object.keys(PART_NAMES) as (keyof typeof PART_NAMES)[])
    .filter((part) => model[part])
    .map((part) => PART_NAMES[part])
    .join(', ')

/** What a LAS file says about its returns besides the standard fields: whole tree models first, then all others. */
export function FileFields({
  fields,
  options,
  onChange,
}: {
  fields: ExtraDimension[]
  options: FileOptions
  onChange: (options: FileOptions) => void
}) {
  const named = groupFields(fields).models.map(({ instance }) => instance)
  const used = options.segments ? fields.filter(({ offset }) => options.segments!.includes(offset)) : named
  const { models } = groupFields(fields, [...new Set([...named, ...used])])
  const { others } = groupFields(fields, used)
  const candidates = others.filter((field) => whole(field) && !named.includes(field))
  const choose = (chosen: ExtraDimension[]) => onChange({ ...options, segments: chosen.map(({ offset }) => offset) })
  return (
    <div className="space-y-2 text-xs">
      <p className="font-medium">{models.length ? 'Tree models in this file' : 'This file names no tree IDs'}</p>
      {models.map((model) => (
        <CheckboxField
          key={model.instance.offset}
          label={model.label}
          description={[model.instance.name, partsOf(model)]
            .filter((text) => text && text !== model.label)
            .join(' · with ')}
          checked={used.includes(model.instance)}
          onCheckedChange={(on) =>
            choose(on ? [...used, model.instance] : used.filter((field) => field !== model.instance))
          }
        />
      ))}
      {candidates.length > 0 && (
        <label className="flex items-center justify-between gap-2">
          {models.length ? 'Another field of tree IDs' : 'Field of tree IDs'}
          <StyledSelect
            className={SELECT}
            value=""
            onChange={(e) => {
              const field = candidates.find(({ offset }) => offset === Number(e.target.value))
              if (field) choose([...used, field])
            }}
          >
            <option value="">{models.length ? 'Add…' : 'None'}</option>
            {candidates.map(({ name, offset }) => (
              <option value={offset} key={offset}>
                {name}
              </option>
            ))}
          </StyledSelect>
        </label>
      )}
      {used.length > 0 && (
        <label className="flex items-center justify-between gap-2">
          Returns outside every tree
          <StyledSelect
            className={SELECT}
            value={options.groundId ?? 0}
            onChange={(e) => onChange({ ...options, groundId: e.target.value === '-1' ? -1 : 0 })}
          >
            <option value="0">ID 0 and negative IDs</option>
            <option value="-1">Negative IDs only</option>
          </StyledSelect>
        </label>
      )}
      {others.length > 0 && (
        <p className="break-words text-muted-foreground">
          Also under Point attributes: {others.map(({ name }) => name).join(', ')}.
        </p>
      )}
    </div>
  )
}
