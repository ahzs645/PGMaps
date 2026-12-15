import { Button, Image } from '@expo/ui/swift-ui'
import {
  accessibilityLabel,
  buttonStyle,
  contentShape,
  disabled,
  font,
  frame,
  shapes,
} from '@expo/ui/swift-ui/modifiers'
import { chapterSteps, type ChapterStepProps } from './ChapterStep.types'

export function ChapterStep(props: ChapterStepProps) {
  const step = chapterSteps[props.direction]
  return (
    <Button
      testID={props.subject === 'trail' ? props.direction + '-trail' : step.id}
      onPress={props.onPress}
      modifiers={[
        buttonStyle('borderless'),
        disabled(!!props.disabled),
        accessibilityLabel(props.subject === 'trail' ? step.name + ' trail' : step.name),
      ]}
    >
      <Image
        systemName={step.icon}
        modifiers={[
          font({ size: 18, weight: 'semibold' }),
          frame({ width: 44, height: 44 }),
          contentShape(shapes.rectangle()),
        ]}
      />
    </Button>
  )
}
