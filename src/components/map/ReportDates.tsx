import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import type { Range } from '@/lib/mapApps/reportRange'
export function ReportDates({
  dateRange,
  onDateRangeChange,
}: {
  dateRange: Range
  onDateRangeChange: (dates: Range) => void
}) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {(['from', 'to'] as const).map((key) => (
          <FormField key={key} label={key === 'from' ? 'From date' : 'To date'} className="grow basis-40 md:basis-32">
            <input
              type="date"
              max={key === 'from' ? dateRange.to || undefined : undefined}
              min={key === 'to' ? dateRange.from || undefined : undefined}
              value={dateRange[key]}
              onChange={(e) => onDateRangeChange({ ...dateRange, [key]: e.target.value })}
              className={cn(FORM_INPUT_CLASS, 'md:text-xs touch:min-h-10')}
            />
          </FormField>
        ))}
      </div>
      {(dateRange.from || dateRange.to) && (
        <TextButton tone="muted" onClick={() => onDateRangeChange({ from: '', to: '' })}>
          Clear dates
        </TextButton>
      )}
    </>
  )
}
