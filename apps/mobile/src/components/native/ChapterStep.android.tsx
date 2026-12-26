import { Button } from '@expo/ui'
import { IconAction } from './IconAction.android'
import { chapterSteps, type ChapterStepProps } from './ChapterStep.types'

export function ChapterStep(props: ChapterStepProps) {
  const step = chapterSteps[props.direction]
  if (props.subject === 'trail' || props.subject === 'step')
    return (
      <IconAction
        label={step.name + ' ' + props.subject}
        disabled={props.disabled}
        onPress={props.onPress}
        name={
          props.direction === 'previous'
            ? { ios: 'chevron.left', android: 'chevron_left' }
            : { ios: 'chevron.right', android: 'chevron_right' }
        }
      />
    )
  return <Button variant="text" label={step.name} testID={step.id} disabled={props.disabled} onPress={props.onPress} />
}
