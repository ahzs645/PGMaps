import { Button } from '@expo/ui'
import type { DangerButtonProps } from './DangerButton'

/** A row that deletes something saved. Android: a text button; Material marks removal by its label. */
export function DangerButton(props: DangerButtonProps) {
  return (
    <Button
      testID={props.testID}
      variant="text"
      label={props.label}
      onPress={props.onPress}
      disabled={props.disabled}
    />
  )
}
