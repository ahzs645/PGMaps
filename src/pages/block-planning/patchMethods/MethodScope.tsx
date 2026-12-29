import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { ToolDisclosure } from '@/components/ui/tool-section'
import type { MethodScope } from './methods'

export function MethodScopeFields({
  value,
  onChange,
  district,
}: {
  value: MethodScope
  onChange: (next: MethodScope) => void
  district: string
}) {
  return (
    <ToolDisclosure label="District, order and plan">
      {(['district', 'order', 'plan'] as const).map((key) => (
        <FormField
          key={key}
          label={
            { district: 'Historic district', order: 'Order and provision', plan: 'Stewardship plan and version' }[key]
          }
        >
          <input
            className={FORM_INPUT_CLASS}
            maxLength={160}
            placeholder={key === 'district' ? district : undefined}
            value={value[key] ?? ''}
            onChange={(e) => onChange({ ...value, [key]: e.target.value || undefined })}
          />
        </FormField>
      ))}
      <div className="grid grid-cols-2 gap-1.5">
        {(['from', 'until'] as const).map((key) => (
          <FormField key={key} label={key === 'from' ? 'First year' : 'Last year'}>
            <input
              className={FORM_INPUT_CLASS}
              type="number"
              min={1600}
              max={9999}
              value={value[key] ?? ''}
              onChange={(e) => onChange({ ...value, [key]: e.target.value ? Number(e.target.value) : undefined })}
            />
          </FormField>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        These details identify a candidate method. Verify tenure, unit boundaries and effective dates against the
        source.
      </p>
    </ToolDisclosure>
  )
}
