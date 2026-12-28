import { Button } from '@expo/ui/swift-ui'
import { disabled } from '@expo/ui/swift-ui/modifiers'

export interface DangerButtonProps {
  label: string
  onPress(): void
  disabled?: boolean
  testID?: string
}

/** A row that deletes something saved. iOS: the system's destructive button role, which colours it. */
export function DangerButton(props: DangerButtonProps) {
  return (
    <Button
      testID={props.testID}
      role="destructive"
      label={props.label}
      onPress={props.onPress}
      modifiers={[disabled(!!props.disabled)]}
    />
  )
}
