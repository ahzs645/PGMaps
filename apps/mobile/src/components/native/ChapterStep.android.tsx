import { Button } from '@expo/ui'
import { IconButton, RNHostView } from '@expo/ui/jetpack-compose'
import { semantics } from '@expo/ui/jetpack-compose/modifiers'
import { RowIcon } from './RowIcon'
import { chapterSteps, type ChapterStepProps } from './ChapterStep.types'

export function ChapterStep(props: ChapterStepProps) {
  const step = chapterSteps[props.direction]
  if (props.subject === 'trail' || props.subject === 'step')
    return (
      <IconButton
        enabled={!props.disabled}
        onClick={props.onPress}
        modifiers={[semantics({ contentDescription: step.name + ' ' + props.subject })]}
      >
        <RNHostView matchContents>
          <RowIcon
            name={
              props.direction === 'previous'
                ? { ios: 'chevron.left', android: 'chevron_left' }
                : { ios: 'chevron.right', android: 'chevron_right' }
            }
          />
        </RNHostView>
      </IconButton>
    )
  return <Button variant="text" label={step.name} testID={step.id} disabled={props.disabled} onPress={props.onPress} />
}
