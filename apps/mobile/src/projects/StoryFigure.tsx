import { Text, View } from 'react-native'
import { useState } from 'react'
import { useTheme } from '../components/theme'
import { SavedStoryAsset, StoryAsset, assetSize } from './StoryAsset'
import { StoryDiagram } from './StoryDiagram'
import { localStoryAsset, type DocumentArchive } from '../offline/storyMedia'
import type { StoryItem } from './documents'

/** Keep a fixed-height space while an illustration loads. Reuse the existing
 * media bridge for authored SVGs and video. Only mount it near the reading line. */
export function StoryFigure({
  item,
  width,
  top,
  viewport,
  selected,
  choose,
  savedDocument,
  cover,
}: {
  item: StoryItem
  width: number
  top: number
  viewport: number
  selected: string | null
  choose: (id: string | null) => void
  savedDocument?: DocumentArchive
  cover?: boolean
}) {
  const [y, place] = useState<number>()
  const theme = useTheme()
  if (item.type === 'diagram')
    return <StoryDiagram inline item={item} width={width} selected={selected} choose={choose} />
  const size = assetSize(item, width)
  const read = savedDocument && localStoryAsset(savedDocument, item.src)
  const caption = [item.label, item.credit].filter(Boolean).join(' · ')
  if (savedDocument && !read)
    return (
      <Text style={{ color: theme.secondaryLabel }}>
        {caption + (savedDocument.assets.length ? ' · Unavailable offline' : '')}
      </Text>
    )
  const nearby = y != null && y <= top + viewport + 220 && y + size.height >= top - 220
  return (
    <View onLayout={(e) => place(e.nativeEvent.layout.y)} style={{ gap: 4 }}>
      {nearby ? (
        read ? (
          <SavedStoryAsset item={item} size={size} read={read} />
        ) : (
          <StoryAsset item={item} size={size} />
        )
      ) : (
        <View style={size} />
      )}
      {!cover ? <Text style={{ color: theme.secondaryLabel }}>{caption}</Text> : null}
    </View>
  )
}
