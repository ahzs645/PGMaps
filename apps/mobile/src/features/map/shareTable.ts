import * as Sharing from 'expo-sharing'
import { Alert } from 'react-native'
import { writeExport } from '../../storage/expoStorage'

const types = {
  csv: ['text/csv', 'public.comma-separated-values-text', 'table'],
  xlsx: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'org.openxmlformats.spreadsheetml.sheet',
    'table',
  ],
  geojson: ['application/geo+json', 'public.json', 'GeoJSON'],
  png: ['image/png', 'public.png', 'map'],
  pdf: ['application/pdf', 'com.adobe.pdf', 'report'],
} as const

/** CSV, GeoJSON, native images and streamed workbooks have one platform sharing path. */
export async function shareTable(
  name: string,
  data: string | Uint8Array[] | Uint8Array,
  format?: 'geojson' | 'png' | 'pdf',
  called?: string,
) {
  const extension = format ?? (typeof data === 'string' ? 'csv' : 'xlsx')
  const [mimeType, UTI, kind] = types[extension]
  const title = called ?? kind
  try {
    if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable on this device.')
    const uri = await writeExport(name + '-' + Date.now() + '.' + extension, data)
    await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle: 'Share ' + title })
  } catch (error) {
    Alert.alert('Could not share the ' + title, String(error))
  }
}
