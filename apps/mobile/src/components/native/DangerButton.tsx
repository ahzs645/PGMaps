import { Button } from '@expo/ui/swift-ui'
import { disabled } from '@expo/ui/swift-ui/modifiers'

export interface DangerButtonProps {
  label: string
  onPress(): void
  disabled?: boolean
}

/** A row that removes something. iOS: the system's destructive button role, which colours it. */
export function DangerButton(props: DangerButtonProps) {
  return <Button role="destructive" label={props.label} onPress={props.onPress} modifiers={[disabled(!!props.disabled)]} />
}
