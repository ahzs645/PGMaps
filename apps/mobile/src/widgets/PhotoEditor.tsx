import { ListItem, RNHostView, Text } from '@expo/ui'
import { useState, useEffect, memo } from 'react'
import { View, Image, useWindowDimensions } from 'react-native'
import { loadImage, photoUri } from '../storage/expoStorage'
import { maxStrokes, type Ink } from '@/lib/fieldNotes/notebook'
import { Choice, Input } from '../field/Fields'
import { photoTools, palette, type Tool } from '@/lib/fieldNotes/markup'
import { ScenePreview } from './ScenePreview'
import PhotoDOM from './PhotoDOM'

export const PhotoEditor = memo(function PhotoEditor({
  name,
  polygons,
  ink,
  setInk,
}: {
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
  const [image, setImage] = useState<string>()
  const [error, setError] = useState('')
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
      <Choice
        label="Markup tool"
        value={tool}
        options={photoTools.map((t) => ({ value: t, label: t }))}
        change={(v) => pick(v as Tool)}
      />
      <Choice label="Ink colour" value={color} options={palette} change={paint} />
      {tool === 'Text' ? <Input label="Type, then tap the photo" max={100} initial={text} change={write} /> : null}
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ height, alignItems: 'center' }}>
          {image ? (
            <PhotoDOM
              tool={tool}
              color={color}
              text={text}
              dom={{ style: { width, height }, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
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
      {image ? <ScenePreview image={image} ratio={ratio} polygons={polygons} /> : null}
      {ink.length ? <ListItem onPress={() => setInk((lines) => lines.slice(0, -1))}>Undo stroke</ListItem> : null}
    </>
  )
})
