import { Button, Row, Spacer, Text } from '@expo/ui'
import { semantics } from '@expo/ui/jetpack-compose/modifiers'
import type { SizeStepperProps } from './SizeStepper.types'

export function SizeStepper({ label, value, min, max, onChange }: SizeStepperProps) {
  return (
    <Row alignment="center" testID="wheel-size">
      <Text>{label}</Text>
      <Spacer />
      <Button
        label="−"
        variant="outlined"
        modifiers={[semantics({ contentDescription: 'Decrease wheel size' })]}
        disabled={value <= min}
        onPress={() => onChange(value - 1)}
      />
      <Button
        label="+"
        variant="outlined"
        modifiers={[semantics({ contentDescription: 'Increase wheel size' })]}
        disabled={value >= max}
        onPress={() => onChange(value + 1)}
      />
    </Row>
  )
}
