import { Button, HStack, Image } from '@expo/ui/swift-ui'
import {
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  controlSize,
  disabled,
  font,
  frame,
} from '@expo/ui/swift-ui/modifiers'
import { stepNames, type StepButtonsProps } from './StepButtons.types'

/** Two halves of one row, so a step back or on can be pressed without looking for it. */
export function StepButtons({ first, last, onPrevious, onNext }: StepButtonsProps) {
  const icon = (name: 'arrow.left' | 'arrow.right' | 'checkmark') => (
    <Image
      systemName={name}
      modifiers={[font({ size: 20, weight: 'semibold' }), frame({ maxWidth: Infinity, minHeight: 26 })]}
    />
  )
  const size = [controlSize('large'), buttonBorderShape('capsule')]
  return (
    <HStack spacing={10}>
      <Button
        testID="indoor-previous"
        onPress={onPrevious}
        modifiers={[buttonStyle('bordered'), ...size, disabled(first), accessibilityLabel(stepNames.previous)]}
      >
        {icon('arrow.left')}
      </Button>
      <Button
        testID="indoor-next"
        onPress={onNext}
        modifiers={[
          buttonStyle('borderedProminent'),
          ...size,
          accessibilityLabel(last ? stepNames.done : stepNames.next),
        ]}
      >
        {icon(last ? 'checkmark' : 'arrow.right')}
      </Button>
    </HStack>
  )
}
