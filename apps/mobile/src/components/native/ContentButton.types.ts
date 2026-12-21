import type { ReactNode } from 'react'

export interface ContentButtonProps {
  /** What the button says to a screen reader: its content is a drawing, not text. */
  label: string
  onPress(): void
  /** A React Native view (`RNHostView`) drawn edge to edge in the button. */
  children: ReactNode
}
