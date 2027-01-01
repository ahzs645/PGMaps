import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import type { AccessItem } from './accessDraft'
import type { AccessProblem, AccessRules } from './accessFiles'
import type { AccessPlaces, AccessTool } from './state/access'
import { writeCampusTime } from './openHours'

/** What every part of the Access step works with. */
export interface AccessStep {
  rules: AccessRules
  problems: readonly AccessProblem[]
  /** The ids that differ from the project's files, each after its list and a space. */
  changed: ReadonlySet<string>
  places?: AccessPlaces
  tool: AccessTool
  choose: (next: Partial<Omit<AccessTool, 'show'>> & { show?: true }) => void
  act: (edit: (rules: AccessRules) => AccessRules, field?: string) => void
  /** The next step is on the map, so a phone makes room for it. */
  onMap: () => void
}

export const today = () => writeCampusTime(new Date()).slice(0, 10)

export function BackTo({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <SidebarSection>
      <Button size="xs" variant="outline" onClick={onClick}>
        <ArrowLeft /> {label}
      </Button>
    </SidebarSection>
  )
}

export function Words({
  label,
  value,
  placeholder,
  description,
  error,
  onChange,
}: {
  label: string
  value?: string
  placeholder?: string
  description?: ReactNode
  error?: string
  onChange: (value: string) => void
}) {
  return (
    <FormField label={label} description={description} error={error}>
      <input
        className={FORM_INPUT_CLASS}
        value={value ?? ''}
        maxLength={300}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        // A name that nobody has chosen yet is written over.
        onFocus={(e) => /^(new area|the new link)$/i.test(e.target.value) && e.target.select()}
      />
    </FormField>
  )
}

/** The first and last day of something. Either can be left empty. */
export function Dates({
  from,
  to,
  onChange,
}: {
  from?: string
  to?: string
  onChange: (dates: { from?: string; to?: string }, typed: string) => void
}) {
  const field = (key: 'from' | 'to', label: string, value?: string) => (
    <FormField label={label} className="min-w-0 flex-1">
      <input
        type={value?.includes('T') ? 'datetime-local' : 'date'}
        className={FORM_INPUT_CLASS + ' px-1.5'}
        min={key === 'to' ? from : undefined}
        value={value ?? ''}
        onChange={(e) => onChange({ from, to, [key]: e.target.value || undefined }, key)}
      />
    </FormField>
  )
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        {field('from', 'First day', from)}
        {field('to', 'Last day', to)}
      </div>
      <p className="text-xs text-muted-foreground">
        {from || to ? 'Both days count.' : 'Without dates it holds until you change it.'}
      </p>
    </div>
  )
}

/** Where something is from and when that was checked. */
export function Checked({
  source,
  checked,
  onChange,
}: {
  source?: string
  checked?: string
  onChange: (next: { source?: string; checked?: string }, typed?: string) => void
}) {
  return (
    <>
      <Words
        label="Where this comes from"
        placeholder="Such as a sign on the door"
        value={source}
        onChange={(source) => onChange({ source, checked }, 'source')}
      />
      <FormField label="Last checked" group>
        <span className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Last checked"
            className={FORM_INPUT_CLASS}
            value={checked ?? ''}
            onChange={(e) => onChange({ source, checked: e.target.value }, 'checked')}
          />
          <Button size="xs" variant="outline" onClick={() => onChange({ source, checked: today() })}>
            Today
          </Button>
        </span>
      </FormField>
    </>
  )
}

export const problemOf = ({ problems }: Pick<AccessStep, 'problems'>, item?: Pick<AccessItem, 'id'>) =>
  item && problems.find((p) => p.id === item.id)?.message
