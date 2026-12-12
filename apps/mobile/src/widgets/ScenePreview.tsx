import { Button, Host, ListItem, Row, Spacer, Text, RNHostView } from '@expo/ui'
import { useState, useRef } from 'react'
import { Alert, Modal, View, useWindowDimensions } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '../components/theme'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { toByteArray } from 'base64-js'
import { writeExport } from '../storage/expoStorage'
import { File } from 'expo-file-system'
import { demoScene, readFieldPreview, sceneLimit, type Scene, type Rings } from '@/lib/fieldNotes/scene'
import type { PhotoSheet } from '@/lib/fieldNotes/photoSheet'
import SceneDOM from './SceneDOM'
async function sharePhotoView(format: 'png' | 'json', base64: string) {
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable on this device.')
  const png = format === 'png'
  const uri = await writeExport(
    'Photo-' + (png ? 'view' : 'layers') + '-' + Date.now() + '.' + format,
    toByteArray(base64),
  )
  await Sharing.shareAsync(uri, {
    mimeType: png ? 'image/png' : 'application/json',
    UTI: png ? 'public.png' : 'public.json',
    dialogTitle: 'Save or share this photo view',
  })
}

/** A form's native scroll gesture competes with freehand strokes. Keep the canvas outside the list. */
function PhotoEditor({ sheet, close }: { sheet: PhotoSheet; close: () => void }) {
  const theme = useTheme()
  const dirty = useRef(false)
  function dismiss() {
    if (!dirty.current) return close()
    Alert.alert('Close photo layers?', 'Only exported changes are kept. Export editable layers to continue later.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Close', style: 'destructive', onPress: close },
    ])
  }
  return (
    <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={dismiss}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.dark ? '#10181f' : 'white' }}>
          <Host matchContents={{ vertical: true }}>
            <Row style={{ paddingLeft: 16, paddingRight: 12, paddingBottom: 6, paddingTop: 6 }}>
              <Text textStyle={{ fontSize: 18, fontWeight: '600' }}>Photo layers</Text>
              <Spacer />
              <Button variant="text" label="Close" onPress={dismiss} />
            </Row>
          </Host>
          <SceneDOM
            scene={sheet}
            polygons={[]}
            onExport={sharePhotoView}
            onEdit={async () => {
              dirty.current = true
            }}
            dark={theme.dark}
            dom={{ style: { flex: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}

export function ScenePreview({ polygons, image, ratio = 1.55 }: { polygons: Rings; image?: string; ratio?: number }) {
  const width = Math.min(540, useWindowDimensions().width - 82)

  const [revision, refresh] = useState(0)
  const [scene, set] = useState<Scene | PhotoSheet>()
  const photo = scene && 'format' in scene ? scene : undefined
  const height = Math.round(Math.min(236, width / ratio) + (image ? 219 : 182))
  const [sample, show] = useState(false)
  async function pick() {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
    if (result.canceled) return
    const file = new File(result.assets[0].uri)
    if (file.size > sceneLimit) throw Error('Choose a scene up to 32 MB.')
    const data = readFieldPreview(await file.text())
    refresh((r) => r + 1)
    set(data)
    show(false)
  }
  return (
    <>
      <ListItem
        testID={image ? 'align-photo' : 'open-3d'}
        onPress={() => void pick().catch((e) => Alert.alert('Check the scene', String(e)))}
      >
        {image ? 'Align 3D outlines…' : 'Open 3D scene or photo layers…'}
      </ListItem>
      {!scene && !image ? (
        <ListItem
          testID="sample-scene"
          onPress={() => {
            set(demoScene())
            show(true)
          }}
        >
          Try a 3D sample
        </ListItem>
      ) : null}
      {photo ? (
        <RNHostView matchContents={{ vertical: true }}>
          <View>
            <PhotoEditor key={revision} sheet={photo} close={() => set(undefined)} />
          </View>
        </RNHostView>
      ) : scene ? (
        <>
          <Text>
            {sample
              ? 'Sample terrain'
              : image
                ? 'Manually align a scene from the same viewpoint as your photo.'
                : 'Scene camera · ' + polygons.length + ' Field areas'}
          </Text>
          <RNHostView matchContents={{ vertical: true }}>
            <View style={{ height, alignItems: 'center' }}>
              <SceneDOM
                onExport={sharePhotoView}
                key={revision}
                scene={scene}
                polygons={sample ? [] : polygons}
                image={image}
                dom={{ style: { width, height }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
              />
            </View>
          </RNHostView>
          <Text>
            Approximate inner terrain only. Trees and missing terrain can affect visibility. Alignment is a temporary
            preview.
          </Text>
          <ListItem onPress={() => set(undefined)}>Close 3D preview</ListItem>
        </>
      ) : null}
    </>
  )
}
