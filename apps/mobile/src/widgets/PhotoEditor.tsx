import { ListItem, RNHostView, Text } from '@expo/ui'
import { useState, useEffect, memo } from 'react'
import { View, Image, useWindowDimensions } from 'react-native'
import { loadImage, photoUri } from '../storage/expoStorage'
import { maxStrokes, type Ink } from '@/lib/fieldNotes/notebook'
import { Choice, Input } from '../field/Fields'
import { photoTools, palette, type Tool } from '@/lib/fieldNotes/markup'
import { ScenePreview } from './ScenePreview'
import PhotoDOM from './PhotoDOM'
import { useBearingLabel } from '../location/bearingReference'
import { RowContent } from '../components/native/RowContent'

export const PhotoEditor = memo(function PhotoEditor({
  name,
  polygons,
  scene,
  capture,
  centre,
  onLocate,
  alignment,
  setAlignment,
  ink,
  setInk,
}: {
  capture?: import('@/lib/fieldNotes/alignment').Capture
  centre?: import('@/lib/geo/mapSketch').LngLat
  onLocate?: (p: import('@/lib/geo/mapSketch').LngLat) => void
  scene?: import('@/lib/fieldNotes/scene').Scene
  alignment?: import('@/lib/fieldNotes/alignment').Alignment
  setAlignment: (v: import('@/lib/fieldNotes/alignment').Alignment) => void
  polygons: import('@/lib/fieldNotes/scene').Rings
  name: string
  ink: Ink
  setInk: React.Dispatch<React.SetStateAction<Ink>>
}) {
  const [tool, pick] = useState<Tool>('Pen')
  const [color, paint] = useState(palette[0].value)
  const [text, write] = useState('')
  const width = Math.min(430, useWindowDimensions().width - 90)
  const [ratio, setRatio] = useState(1)
  const height = Math.max(114, Math.min(Math.round(width / ratio), 310))
  const editorHeight = height + (tool === 'Edit' ? 205 : 0)
  const [image, setImage] = useState<string>()
  const [error, setError] = useState('')
  const bearing = useBearingLabel()
  // Declination is read where the camera stood: the scene's origin, else the photo's own position.
  const origin = scene?.origin
  const cameraPoint = capture?.point ?? centre
  const at = origin
    ? { lat: origin.lat, lon: origin.lng }
    : cameraPoint
      ? { lat: cameraPoint[1], lon: cameraPoint[0] }
      : null
  useEffect(() => {
    let active = true
    void Image.getSize(photoUri(name)).then(
      (size) => {
        if (active && size.height) setRatio(size.width / size.height)
      },
      () => {},
    )
    void loadImage(name).then(
      (data) => {
        if (active) setImage(data)
      },
      (e) => {
        if (active) setError(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [name])
  return (
    <>
      <RowContent>
        <Choice
          label="Markup tool"
          value={tool}
          options={photoTools.map((t) => ({ value: t, label: t }))}
          change={(v) => pick(v as Tool)}
        />
        {tool !== 'Edit' ? <Choice label="Ink colour" value={color} options={palette} change={paint} /> : null}
        {tool === 'Text' ? <Input label="Type, then tap the photo" max={100} initial={text} change={write} /> : null}
        <RNHostView matchContents={{ vertical: true }}>
          <View style={{ height: editorHeight, alignItems: 'center' }}>
            {image ? (
              <PhotoDOM
                tool={tool}
                color={color}
                text={text}
                onEdit={async (next) => setInk(next)}
                dom={{
                  style: { width, height: editorHeight },
                  scrollEnabled: false,
                  unstable_useExpoModulesBridge: false,
                }}
                image={image}
                height={height}
                ink={ink}
                onStroke={async (line) => setInk((prev) => (prev.length < maxStrokes ? [...prev, line] : prev))}
              />
            ) : (
              <Image source={{ uri: photoUri(name) }} style={{ width, height }} resizeMode="contain" />
            )}
          </View>
        </RNHostView>
        <Text>
          {error ||
            (ink.length === maxStrokes
              ? 'Markup full. Undo a stroke to draw again.'
              : 'Draw on the photo to mark it up.')}
        </Text>
        {alignment ? (
          <Text>{'Photo alignment · ' + bearing(alignment.bearing, at) + ' · Save the note to keep changes.'}</Text>
        ) : null}
      </RowContent>
      {image ? (
        <ScenePreview
          resource={scene}
          capture={capture}
          centre={centre}
          onLocate={onLocate}
          saved={alignment}
          onSave={setAlignment}
          image={image}
          ratio={ratio}
          polygons={polygons}
        />
      ) : null}
      {ink.length && tool !== 'Edit' ? (
        <ListItem onPress={() => setInk((lines) => lines.slice(0, -1))}>Undo stroke</ListItem>
      ) : null}
    </>
  )
})
