import { Alert } from 'react-native'
import type { LibraryItemInput } from '@/lib/library/model'
import { fieldLibrary } from '../library/fieldLibrary'

export function confirmRoute(route: LibraryItemInput, done?: () => void) {
  Alert.alert(
    'Save route to Field?',
    route.title,
    [
      { text: 'Cancel', style: 'cancel', onPress: done },
      {
        text: 'Save',
        onPress: () => {
          void fieldLibrary()
            .save([route], { dedupe: true })
            .then(([result]) =>
              Alert.alert(result.existing ? 'Already in your Field library' : 'Saved to your Field library'),
            )
            .catch(() => Alert.alert('Could not save this route'))
            .finally(done)
        },
      },
    ],
    { onDismiss: done },
  )
}
