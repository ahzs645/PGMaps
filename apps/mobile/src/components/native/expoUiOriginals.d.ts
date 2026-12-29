// `@expo/ui` modules the app's Android replacements build on, which the package's exports do not
// name. metro.config.js resolves `pgmaps-expo-ui/<path>` to `@expo/ui/build/universal/<path>`.
declare module 'pgmaps-expo-ui/ListItem/ListItem' {
  import type { ReactElement } from 'react'
  import type { ListItemProps } from '@expo/ui'
  export function ListItem(props: ListItemProps): ReactElement
}
declare module 'pgmaps-expo-ui/../PresentedContentContext' {
  import type { Context } from 'react'
  export const PresentedContentContext: Context<boolean>
}
declare module 'pgmaps-expo-ui/FieldGroup/FieldSection' {
  import type { ReactElement } from 'react'
  import type { FieldSectionProps } from '@expo/ui'
  export function FieldSection(props: FieldSectionProps): ReactElement
}
declare module 'pgmaps-expo-ui/FieldGroup/FieldSectionSlots' {
  import type { ReactElement, ReactNode } from 'react'
  export function Header(props: { children?: ReactNode }): ReactElement
}
