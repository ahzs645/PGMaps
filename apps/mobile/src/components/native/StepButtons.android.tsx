import { Button, FilledTonalButton, RNHostView, Row } from '@expo/ui/jetpack-compose'
import { fillMaxWidth, semantics, weight } from '@expo/ui/jetpack-compose/modifiers'
import { SymbolView } from 'expo-symbols'
import { useTheme } from '../theme'
import { stepNames, type StepButtonsProps } from './StepButtons.types'

/** Two halves of one row, so a step back or on can be pressed without looking for it. */
export function StepButtons({ first, last, onPrevious, onNext }: StepButtonsProps) {
  const theme = useTheme()
  return (
    <Row horizontalArrangement={{ spacedBy: 10 }} modifiers={[fillMaxWidth()]}>
      <FilledTonalButton
        enabled={!first}
        onClick={onPrevious}
        modifiers={[weight(1), semantics({ contentDescription: stepNames.previous })]}
      >
        <RNHostView matchContents>
          <SymbolView name={{ ios: 'arrow.left', android: 'arrow_back' }} size={22} tintColor={theme.label} />
        </RNHostView>
      </FilledTonalButton>
      <Button
        onClick={onNext}
        modifiers={[weight(1), semantics({ contentDescription: last ? stepNames.done : stepNames.next })]}
      >
        <RNHostView matchContents>
          <SymbolView
            name={last ? { ios: 'checkmark', android: 'check' } : { ios: 'arrow.right', android: 'arrow_forward' }}
            size={22}
            tintColor={theme.onTint}
          />
        </RNHostView>
      </Button>
    </Row>
  )
}
