import { Button, Host, ListItem, Row, Spacer, Text, RNHostView } from '@expo/ui'
import { useState, useRef } from 'react'
import { Alert, Modal, View, useWindowDimensions } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from '../components/theme'
import { readDocument } from '../native/documents'
import * as Sharing from 'expo-sharing'
import { toByteArray } from 'base64-js'
import { writeExport } from '../storage/expoStorage'
import { demoScene, readFieldPreview, sceneLimit, type Scene, type Rings } from '@/lib/fieldNotes/scene'
import type { Alignment } from '@/lib/fieldNotes/alignment'
import type { LngLat } from '@/lib/geo/mapSketch'
import type { PhotoSheet, PhotoEdits } from '@/lib/fieldNotes/photoSheet'
import SceneDOM from './SceneDOM'
import { RowContent } from '../components/native/RowContent'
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
type Context = {
  polygons: Rings
  image?: string
  saved?: Alignment
  onSave?: (a: Alignment) => void
  capture?: import('@/lib/fieldNotes/alignment').Capture
  centre?: LngLat
  onLocate?: (p: LngLat) => void
  onUpdate?: (v: PhotoEdits) => void
}
function PhotoEditor({
  sheet,
  close,
  polygons,
  image,
  saved,
  onSave,
  onLocate,
  capture,
  centre,
  onUpdate,
}: Context & { sheet: PhotoSheet | Scene; close: () => void }) {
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
              <Text textStyle={{ fontSize: 18, fontWeight: '600' }}>
                {'format' in sheet ? 'Photo layers' : image ? 'Photo alignment' : 'Project terrain'}
              </Text>
              <Spacer flexible />
              <Button variant="text" label="Close" onPress={dismiss} />
            </Row>
          </Host>
          <SceneDOM
            scene={sheet}
            project={!!onUpdate}
            polygons={polygons}
            image={image}
            saved={saved}
            capture={capture}
            centre={centre}
            onSave={onSave ? async (view) => onSave(view) : undefined}
            onLocate={
              onLocate
                ? async (p) => {
                    close()
                    onLocate(p)
                  }
                : undefined
            }
            onExport={sharePhotoView}
            onEdit={async (edits) => {
              if (onUpdate) onUpdate(edits)
              else dirty.current = true
            }}
            dark={theme.dark}
            dom={{ style: { flex: 1 }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}

export function ScenePreview({
  polygons,
  image,
  ratio = 1.55,
  resource,
  title,
  ...context
}: Context & { ratio?: number; resource?: Scene | PhotoSheet; title?: string }) {
  const width = Math.min(540, useWindowDimensions().width - 82)

  const [revision, refresh] = useState(0)
  const [scene, set] = useState<Scene | PhotoSheet>()
  const height = Math.round(Math.min(236, width / ratio) + (image ? 305 : 268))
  const [sample, show] = useState(false)
  const photo = scene && !sample ? scene : undefined
  async function pick() {
    if (title && resource) {
      set(resource)
      show(false)
      return
    }
    await readDocument('scene', async (file) => {
      if (file.size > sceneLimit) throw Error('Choose a scene up to 32 MB.')
      const data = readFieldPreview(await file.text())
      refresh((r) => r + 1)
      set(data)
      show(false)
    })
  }
  return (
    <>
      <ListItem
        testID={title ? 'project-view' : image ? 'align-photo' : 'open-3d'}
        onPress={() => void pick().catch((e) => Alert.alert('Check the scene', String(e)))}
      >
        {title ?? (image ? 'Align 3D outlines…' : 'Open 3D scene or photo layers…')}
      </ListItem>
      {resource && image && !title ? (
        <ListItem
          testID="align-project"
          onPress={() => {
            set(resource)
            show(false)
          }}
        >
          Align with project terrain
        </ListItem>
      ) : null}
      {!title && !scene && !image ? (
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
        <RowContent>
          <RNHostView matchContents={{ vertical: true }}>
            <View>
              <PhotoEditor
                key={revision}
                sheet={photo}
                close={() => set(undefined)}
                polygons={polygons}
                image={image}
                {...context}
              />
            </View>
          </RNHostView>
        </RowContent>
      ) : scene ? (
        <>
          <RowContent>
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
              Approximate inner terrain only. Trees and missing terrain can affect visibility. This is a sample preview.
            </Text>
          </RowContent>
          <ListItem onPress={() => set(undefined)}>Close 3D preview</ListItem>
        </>
      ) : null}
    </>
  )
}
