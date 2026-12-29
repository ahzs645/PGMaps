import { FieldGroup } from '@expo/ui'
import type { FormProps } from './Form.types'

export type { FormProps } from './Form.types'

/** iOS: SwiftUI's `Form`, which flattens nested views, so the sections a component renders stay sections. */
export function Form({ children }: FormProps) {
  return <FieldGroup>{children}</FieldGroup>
}
