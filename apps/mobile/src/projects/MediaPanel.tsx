import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { useState, memo } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { StoryAsset, assetSize } from './StoryAsset'
import { StoryDiagram } from './StoryDiagram'
import type { StoryItem } from './documents'

export const MediaPanel = memo(function MediaPanel({
  items,
  selected,
  choose,
}: {
  items: StoryItem[]
  selected: string | null
  choose: (id: string | null) => void
}) {
  // Wait until the native form row has a window before the DOM bridge publishes props.
  const [attached, attach] = useState(false)
  const [open, show] = useState(false)
  const [i, pick] = useState(0)
  const item = items[i]
  const width = Math.min(useWindowDimensions().width - 88, 300)
  const size = assetSize(item, width)
  return (
    <FieldGroup.Section title={'Media · ' + (i + 1) + ' of ' + items.length}>
      <Text>{item.label}</Text>
      {open && item.type === 'diagram' ? (
        <StoryDiagram item={item} selected={selected} choose={choose} width={width} />
      ) : open && item.type !== 'diagram' ? (
        <RNHostView matchContents>
          <View collapsable={false} style={size} onLayout={() => attach(true)}>
            {attached ? <StoryAsset key={item.src} item={item} size={size} /> : null}
          </View>
        </RNHostView>
      ) : (
        <ListItem testID="open-media" onPress={() => show(true)}>
          {item.type === 'diagram' ? 'Explore diagram' : item.type === 'video' ? 'Show video' : 'Show image'}
        </ListItem>
      )}
      {item.type !== 'diagram' && item.credit ? <Text>{item.credit}</Text> : null}
      {i + 1 < items.length ? (
        <ListItem testID="next-media" onPress={() => pick(i + 1)}>
          Next item
        </ListItem>
      ) : null}
      {i > 0 ? <ListItem onPress={() => pick(i - 1)}>Previous item</ListItem> : null}
    </FieldGroup.Section>
  )
})
