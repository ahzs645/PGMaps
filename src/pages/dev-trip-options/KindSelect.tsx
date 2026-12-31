/** One thing to choose by. Dropdowns share a row, so one that filters nothing yet says only its name. */
import { FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'
import type { FactFilter } from './optionGroups'

const SELECT = 'min-w-28 flex-1 md:min-w-0 md:max-w-44 md:flex-auto'

export function KindSelect({
  filter: { label, values },
  value,
  onChange,
}: {
  filter: FactFilter
  value: string
  onChange: (value: string) => void
}) {
  return (
    <span className={SELECT}>
      <StyledSelect
        aria-label={label}
        className={cn(FORM_INPUT_CLASS, 'px-2 text-xs md:h-7 md:py-0 md:text-xs', value && 'border-primary')}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{label}</option>
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </StyledSelect>
    </span>
  )
}
