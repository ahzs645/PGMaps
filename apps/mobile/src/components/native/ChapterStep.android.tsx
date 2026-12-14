import { Button } from '@expo/ui'
import { chapterSteps, type ChapterStepProps } from './ChapterStep.types'

export function ChapterStep(props: ChapterStepProps) {
  const step = chapterSteps[props.direction]
  return <Button variant="text" label={step.name} testID={step.id} disabled={props.disabled} onPress={props.onPress} />
}
