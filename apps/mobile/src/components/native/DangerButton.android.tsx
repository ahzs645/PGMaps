import { Button } from '@expo/ui'
import type { DangerButtonProps } from './DangerButton'

/** A row that removes something. Android: a text button; Material marks removal by its label. */
export function DangerButton(props: DangerButtonProps) {
  return <Button variant="text" label={props.label} onPress={props.onPress} disabled={props.disabled} />
}
