import type { ReactNode } from 'react'

/**
 * A grouped, scrolling form: SwiftUI's `Form` on iOS (`Form.tsx`), a Material 3 grouped list on
 * Android (`Form.android.tsx`). Its children are `FieldGroup.Section`s, components that render
 * them, or single rows (an `@expo/ui` control or `BareRow`), which are gathered into a section.
 * Use it, not `@expo/ui`'s `FieldGroup`, as the container: see `formChildren.ts`.
 */
export interface FormProps {
  children?: ReactNode
}
