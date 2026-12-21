import { Spacer } from '@expo/ui/jetpack-compose'
import { height as spacerHeight } from '@expo/ui/jetpack-compose/modifiers'
import type { ListEndSpaceProps } from './ListEndSpace.types'

/**
 * Android: a bare item of the form's list (`Form.android.tsx` passes an app component through). A row
 * in a section is drawn on the section's card colour, so the iOS spacer row showed as an empty card.
 */
export function ListEndSpace({ height }: ListEndSpaceProps) {
  return <Spacer modifiers={[spacerHeight(height)]} />
}
