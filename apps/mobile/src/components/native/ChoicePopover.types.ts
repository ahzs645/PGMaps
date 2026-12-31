import type { ReactElement } from 'react'

export interface ChoicePopoverProps {
  testID: string
  /** Read out for the button, with the choice on show. */
  label: string
  /** The button's face, drawn by React Native inside an `RNHostView`. */
  children: ReactElement
  disabled?: boolean
  /** A heading with its choices; an untitled group follows a divider. */
  groups: { id: string; title?: string; choices: Choice[] }[]
}
export interface Choice {
  id: string
  label: string
  selected: boolean
  onPress(): void
}
