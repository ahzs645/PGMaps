import * as Universal from '@expo/ui'
import * as Compose from '@expo/ui/jetpack-compose'
import { FieldGroup } from '@expo/ui'
import { LazyColumn } from '@expo/ui/jetpack-compose'
import { BareRow } from './BareRow'
import { groupFormChildren } from './formChildren'
import type { FormProps } from './Form.types'

export type { FormProps } from './Form.types'

// A platform control placed straight in the form is a row. FieldGroup.Section is not an export of its
// own, and an app component is taken to render sections.
const rows = new Set<unknown>([...Object.values(Universal), ...Object.values(Compose), BareRow])
const isRow = (type: unknown) => typeof type === 'string' || rows.has(type)

/**
 * Android: the same Material 3 grouped list as `@expo/ui`'s `FieldGroup`, a Compose `LazyColumn` with
 * one item a section, but a component that renders sections is passed through rather than drawn as
 * one row of an implicit section (`formChildren.ts`). It has no background of its own: the sheet or
 * page behind it is the surface, so the list is not a lighter panel inside it.
 */
export function Form({ children }: FormProps) {
  return (
    <LazyColumn verticalArrangement={{ spacedBy: 24 }} contentPadding={{ start: 16, end: 16, top: 16, bottom: 16 }}>
      {groupFormChildren(children, isRow).map((item) =>
        item.kind === 'item' ? item.node : <FieldGroup.Section key={item.key}>{item.rows}</FieldGroup.Section>,
      )}
    </LazyColumn>
  )
}
