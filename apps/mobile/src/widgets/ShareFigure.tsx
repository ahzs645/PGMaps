import { Button } from '@expo/ui'
import { Alert } from 'react-native'
import * as Sharing from 'expo-sharing'
import { writeExport } from '../storage/expoStorage'
import type { seriesFigure, profileFigure, forecastFigure } from '@/lib/mapApps/seriesFigure'

export function ShareFigure({
  build,
}: {
  build: () => ReturnType<typeof seriesFigure | typeof profileFigure | typeof forecastFigure>
}) {
  async function share() {
    try {
      const json = JSON.stringify({ renderer: 'graph-kit', source: build() })
      const uri = await writeExport('chart-' + Date.now() + '.graph-kit.json', json)
      await Sharing.shareAsync(uri, {
        mimeType: 'application/json',
        UTI: 'public.json',
        dialogTitle: 'Share GraphKit figure',
      })
    } catch (error) {
      Alert.alert('Unable to share chart', error instanceof Error ? error.message : 'Try again.')
    }
  }
  return <Button variant="text" label="Share chart data" onPress={() => void share()} />
}
