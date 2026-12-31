import { RNHostView } from '@expo/ui'
import { useEffect, useState } from 'react'
import { Image, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Sheet } from '../components/native/Sheet'
import { useTheme } from '../components/theme'
import { withBase } from '../maps/source'
import StoryDOM from '../widgets/StoryDOM'
import type { StoryItem } from './documents'

type Asset = Exclude<StoryItem, { type: 'diagram' }>
type Size = { width: number; height: number }

export function assetSize(item: StoryItem, width: number): Size {
  return { width, height: item.type === 'video' ? Math.round(width * 0.62) : Math.min(260, Math.round(width * 0.75)) }
}

/** Use the same media presentation in the narrative, gallery and enlarged view.
 * Only published SVG illustrations and videos need the media bridge. */
function AssetView({ item, size, local }: { item: Asset; size: Size; local?: string }) {
  const [failed, fail] = useState(false)
  const theme = useTheme()
  const src = local ?? withBase(item.src)
  return (
    <View collapsable={false} style={size} pointerEvents={item.type === 'image' ? 'none' : 'auto'}>
      {item.type === 'video' || /\.svg$/i.test(item.src) ? (
        <StoryDOM
          item={{ ...item, src }}
          dom={{ style: size, scrollEnabled: false, unstable_useExpoModulesBridge: false }}
        />
      ) : failed ? (
        <Text style={{ color: theme.secondaryLabel }}>
          {local ? 'Image unavailable in this download.' : 'Image unavailable. Check the connection.'}
        </Text>
      ) : (
        <Image
          source={{ uri: src }}
          resizeMode="contain"
          style={size}
          accessibilityLabel={item.label}
          onError={() => fail(true)}
        />
      )}
    </View>
  )
}

type Reader = () => Promise<string | undefined>
/** Unmount the bytes with the figure. A missing file never falls through
 * to the network, including when the user opens an image full screen. */
export function SavedStoryAsset({ item, size, read }: { item: Asset; size: Size; read: Reader }) {
  const theme = useTheme()
  const [result, show] = useState<{ read: Reader; uri?: string }>()
  useEffect(() => {
    let active = true
    void read()
      .catch(() => undefined)
      .then((uri) => {
        if (active) show({ read, uri })
      })
    return () => {
      active = false
    }
  }, [read])
  if (result?.read !== read) return <View style={size} />
  if (!result.uri) return <Text style={{ color: theme.secondaryLabel }}>Media unavailable in this download.</Text>
  return <StoryAsset item={item} size={size} local={result.uri} />
}

export function StoryAsset({ item, size, local }: { item: Asset; size: Size; local?: string }) {
  const [open, show] = useState(false)
  const [pane, measure] = useState<Size>()
  const theme = useTheme()
  const close = () => show(false)
  if (!item.expandable || item.type !== 'image') return <AssetView item={item} size={size} local={local} />
  return (
    <>
      <Pressable
        style={size}
        accessibilityRole="button"
        accessibilityLabel={'Expand image · ' + item.label}
        onPress={() => show(true)}
      >
        <AssetView item={item} size={size} local={local} />
        <Text
          style={{
            position: 'absolute',
            right: 0,
            bottom: 0,
            padding: 8,
            backgroundColor: theme.tableSurface,
            color: theme.tint,
          }}
        >
          Expand image
        </Text>
      </Pressable>
      {open ? (
        <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
          <SafeAreaProvider style={{ backgroundColor: theme.tableSurface }}>
            <Sheet visible fullScreen ownsScroll title="Image" onClose={close}>
              <RNHostView
                onLayout={({
                  nativeEvent: {
                    layout: { width, height },
                  },
                }) => measure({ width, height })}
              >
                {pane?.width && pane.height ? (
                  <ScrollView style={pane} minimumZoomScale={1} maximumZoomScale={6} centerContent>
                    <AssetView item={item} size={pane} local={local} />
                  </ScrollView>
                ) : (
                  <View />
                )}
              </RNHostView>
            </Sheet>
          </SafeAreaProvider>
        </Modal>
      ) : null}
    </>
  )
}
