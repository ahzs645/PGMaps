import { Box } from '@expo/ui/jetpack-compose'
import { clickable } from '@expo/ui/jetpack-compose/modifiers'
import { buttonLabel } from './buttonLabel'
import type { ContentButtonProps } from './ContentButton.types'

/**
 * A plain button whose content is the app's own view. Android: a clickable box with Compose's
 * ripple. A Compose button would crop the view: its content padding (12 dp each side, 8 dp above
 * and below) cuts a view sized to the button, its pill shape cuts the corners, and a hosted view
 * is not drawn at all inside any other shape, which Compose clips to a path.
 */
export function ContentButton(props: ContentButtonProps) {
  return <Box modifiers={[clickable(props.onPress), buttonLabel(props.label)]}>{props.children}</Box>
}
