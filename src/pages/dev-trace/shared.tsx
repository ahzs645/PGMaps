import { StyledSelect } from '@/components/ui/styled-select'
import { useLanguage } from './language'
import { colors, materials, type Material, type Batch, type Project, type Stop } from './model'

import type { Facility, MapMode } from './TraceMap'
export type Section =
  | 'overview'
  | 'pickups'
  | 'routes'
  | 'evidence'
  | 'trail'
  | 'market'
  | 'report'
  | 'atlas'
  | 'sources'
export type Scope = 'all' | 'open' | 'done'
export type SiteFilter = 'all' | 'ecoponto' | 'cooperative'
export type Dialog =
  | { kind: 'new' | 'reset' | 'import' }
  | { kind: 'batch'; batch: Batch }
  | { kind: 'pickup'; stop: Stop }
export type Actions = {
  geo: Facility[]
  initial: Project
  mode: MapMode
  setMode: (mode: MapMode) => void
  optimize: boolean
  opt: (optimize: boolean) => void
  scope: Scope
  setScope: (scope: Scope) => void
  site: SiteFilter
  setSite: (site: SiteFilter) => void
  p: Project
  update: (value: Project) => void
  open: (dialog: Dialog) => void
  go: (section: Section) => void
  choice: Material
  choose: (m: Material) => void
}

export function MaterialLabel({ value }: { value: Material }) {
  const { material } = useLanguage()
  return (
    <span className="tr-material">
      <i style={{ background: colors[value] }} />
      {material(value)}
    </span>
  )
}
export function MaterialSelect({ value, onChange }: { value: Material; onChange: (m: Material) => void }) {
  const { material } = useLanguage()
  return (
    <StyledSelect
      value={value}
      className="tr-input"
      aria-label="Material"
      onChange={(e) => onChange(e.target.value as Material)}
    >
      {materials.map((m) => (
        <option key={m} value={m}>
          {material(m)}
        </option>
      ))}
    </StyledSelect>
  )
}
