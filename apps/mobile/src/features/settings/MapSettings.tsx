import type { ReactNode } from 'react'
import { FieldGroup } from '@expo/ui'
import { BareRow } from '../../components/native/BareRow'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'
import type { FieldPreferences } from '../../storage/state'
import { AccentSection } from './AccentSection'
import { FieldLinks } from './FieldLinks'
import { MapAppearanceSection } from './MapAppearanceSection'

const layouts = [
  { value: 'icons', label: 'Icons' },
  { value: 'list', label: 'List' },
] as const

interface Props {
  prefs: FieldPreferences
  change(patch: FieldPreferences): void
  children: ReactNode
}

export function MapSettings({ prefs, change, children }: Props) {
  return (
    <>
      <FieldGroup.Section title="Maps layout">
        <BareRow>
          <SegmentedPicker
            label="Maps layout"
            options={layouts}
            value={prefs.mapList ? 'list' : 'icons'}
            onChange={(layout) => change({ mapList: layout === 'list' })}
          />
        </BareRow>
      </FieldGroup.Section>
      <MapAppearanceSection
        title="App appearance"
        value={prefs.appAppearance ?? 'system'}
        onChange={(appAppearance) => change({ appAppearance })}
      />
      <AccentSection value={prefs.accent} onChange={(accent) => change({ accent })} />
      {children}
      <FieldGroup.Section>
        <FieldLinks />
      </FieldGroup.Section>
    </>
  )
}
