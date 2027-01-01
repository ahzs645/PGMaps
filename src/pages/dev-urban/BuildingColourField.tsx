import { SelectField } from '@/components/ui/form-field'
import { COLOR_MODES, type ColorMode } from './types'

interface BuildingColourFieldProps {
  value: ColorMode
  onChange: (mode: ColorMode) => void
  inline?: boolean
}

export function BuildingColourField({ value, onChange, inline }: BuildingColourFieldProps) {
  return (
    <SelectField
      label="Colour buildings by"
      labelClassName={inline ? 'shrink-0' : undefined}
      contentClassName={inline ? 'flex-row items-center gap-3' : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value as ColorMode)}
    >
      {Object.entries(COLOR_MODES).map(([mode, label]) => (
        <option key={mode} value={mode}>
          {label}
        </option>
      ))}
    </SelectField>
  )
}
