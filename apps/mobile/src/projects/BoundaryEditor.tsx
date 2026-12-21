import { ListItem } from '@expo/ui'
import { useState } from 'react'
import { Alert } from 'react-native'
import { recipeBoundaryLabel } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { Supporting } from '../components/native/Supporting'
import { alternateSystems, selectSystem, sourceTitle } from './boundaryChoices'
import type { Model, Edits } from './model'
import { RowContent } from '../components/native/RowContent'

export function BoundaryEditor({
  original,
  model,
  edits,
  change,
}: {
  original: Model
  model: Model
  edits: Edits
  change: (next: Edits) => void
}) {
  const [open, toggle] = useState(false)
  const [pending, wait] = useState(false)
  const label = recipeBoundaryLabel(model.rows[0].region.level)
  function choose(level: string) {
    if (pending) return
    wait(true)
    try {
      const { target, next, transferred } = selectSystem(original, model, level, edits)
      const region = recipeBoundaryLabel(target.rows[0].region.level)
      const message = transferred
        ? 'Keep the current formula and recalculate against all ' + target.rows.length.toLocaleString() + ' areas.'
        : 'The current formula or local inputs cannot be transferred. Replace this draft with “' +
          sourceTitle(target) +
          '” for all ' +
          target.rows.length.toLocaleString() +
          ' areas?'
      Alert.alert(region, message + ' Your saved model stays unchanged until you save again.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: transferred ? 'Recalculate' : 'Use this recipe',
          onPress: () => {
            toggle(false)
            change(next)
          },
        },
      ])
    } catch (error) {
      Alert.alert('Cannot change boundaries', String(error))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <ListItem
        testID="model-boundary"
        onPress={() => toggle(!open)}
        supportingText={<Supporting>{label + ' · ' + model.rows.length.toLocaleString() + ' areas'}</Supporting>}
      >
        {open ? 'Close boundary systems' : 'Boundary system'}
      </ListItem>
      {open ? (
        <>
          <RowContent>
            <Supporting>
              Choose a system with measured inputs. Review any change to the model before applying.
            </Supporting>
          </RowContent>
          {alternateSystems(model).map(({ level, label }) => (
            <ListItem key={level} testID={'boundary-' + level} onPress={() => choose(level)}>
              {label}
            </ListItem>
          ))}
        </>
      ) : null}
    </>
  )
}
