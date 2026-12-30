/**
 * `@expo/ui`'s iOS `FieldGroup.Section`, which also tells its sheet whether it has a title (`formLead.ts`), so that
 * the sheet closes the gap SwiftUI leaves where the first section has none. Metro serves this file in the original's
 * place on iOS (`metro.config.js`).
 */
import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import type { FieldSectionProps } from '@expo/ui'
import { FieldSection as Original } from 'pgmaps-expo-ui/FieldGroup/FieldSection'
import { Header } from 'pgmaps-expo-ui/FieldGroup/FieldSectionSlots'
import { useLeadSection } from './formLead'

const hasHeader = (children: ReactNode): boolean =>
  Children.toArray(children).some(
    (child) =>
      isValidElement<{ children?: ReactNode }>(child) &&
      (child.type === Header || (child.type === Fragment && hasHeader(child.props.children))),
  )

export function FieldSection(props: FieldSectionProps) {
  useLeadSection(props.hidden ? undefined : !!props.title || hasHeader(props.children))
  return <Original {...props} />
}
