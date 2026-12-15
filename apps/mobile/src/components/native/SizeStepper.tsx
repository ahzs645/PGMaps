import { Stepper } from '@expo/ui/swift-ui'
import type { SizeStepperProps } from './SizeStepper.types'

export function SizeStepper({ onChange, ...props }: SizeStepperProps) {
  return <Stepper testID="wheel-size" {...props} step={1} onValueChange={onChange} />
}
