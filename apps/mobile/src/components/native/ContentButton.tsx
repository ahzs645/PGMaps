import { Button } from '@expo/ui'
import { buttonLabel } from './buttonLabel'
import type { ContentButtonProps } from './ContentButton.types'

/** A plain button whose content is the app's own view. iOS: SwiftUI's button, which adds no padding. */
export function ContentButton(props: ContentButtonProps) {
  return (
    <Button variant="text" modifiers={[buttonLabel(props.label)]} onPress={props.onPress}>
      {props.children}
    </Button>
  )
}
