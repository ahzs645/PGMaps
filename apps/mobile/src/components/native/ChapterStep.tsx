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
  const subject = props.subject ?? 'chapter'
  return (
    <Button
      testID={subject === 'chapter' ? step.id : props.direction + '-' + subject}
      onPress={props.onPress}
      modifiers={[
        buttonStyle('borderless'),
        disabled(!!props.disabled),
        accessibilityLabel(subject === 'chapter' ? step.name : step.name + ' ' + subject),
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
