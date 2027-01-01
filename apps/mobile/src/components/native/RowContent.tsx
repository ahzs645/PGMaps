import type { RowContentProps } from './RowContent.types'

/**
 * Content beside the `ListItem`s of a component in a form section. iOS: nothing to do, as SwiftUI
 * makes each view in the section a row of its own.
 */
export function RowContent({ children }: RowContentProps) {
  return <>{children}</>
}
