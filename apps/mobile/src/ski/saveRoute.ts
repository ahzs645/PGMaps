import * as Sharing from 'expo-sharing'
import { Alert, Share } from 'react-native'
import type { LibraryItemInput } from '@/lib/library/model'
import type { RoutePlan } from '@/pages/dev-ski-hills/routePlan'
import { writeExport } from '../storage/expoStorage'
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

export async function shareRoute(plan: RoutePlan, pack: { id: string; name: string }) {
  try {
    const result = plan.share(pack.id, pack.name)
    if (result.kind === 'link') {
      await Share.share({ message: result.link })
      return
    }
    if (!(await Sharing.isAvailableAsync())) throw Error('File sharing is unavailable.')
    const file = await writeExport(result.name, result.text)
    await Sharing.shareAsync(file, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Share ski route' })
  } catch (error) {
    Alert.alert('Could not share this route', error instanceof Error ? error.message : 'Try again.')
  }
}
