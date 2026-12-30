import { memo, useEffect, useRef, useState } from 'react'
import { strFromU8 } from 'fflate'
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { DomWebView } from '@expo/dom-webview'
import { skiMapPath, type SkiSelection, type SkiTool } from '@/pages/dev-ski-hills/fieldMap'
import { hasRide, skiMaps } from '@/pages/dev-ski-hills/skiDestinations'
import { confirmRoute } from './saveRoute'
import { ActionButton, mapHeader, RoundButton } from '../components/MapChrome'
import { useTheme } from '../components/theme'
import { useLiveAction } from '../components/useLiveAction'
import { site, withBase } from '../maps/source'
import { onHill, readSkiMessage } from './online'
import { openHillFiles } from './storage'

type Props = {
  initial: SkiSelection
  tool: SkiTool
  close(selection: SkiSelection): void
}

// Older deployments don't post a selection. Loading the HTML alone can
// still give us an empty shell if the site's JavaScript failed to load.
const mapReady = `
  (function checkMap() {
    const map = document.querySelector('canvas.maplibregl-canvas, [data-ski-fall-line]');
    if (map && map.clientWidth && map.clientHeight) window.ReactNativeWebView.postMessage('ski-document');
    else setTimeout(checkMap, 150);
  })();
  true;
`

// Keep the original request stable when the page replaces its URL to select a
// run. Updating the web view's source would throw away the camera and planner.
const HillDocument = memo(function HillDocument({
  uri,
  ride,
  receive,
  fail,
}: {
  uri: string
  ride: boolean
  receive(event: { url: string; data: string }): void
  fail(): void
}) {
  return (
    <DomWebView
      source={{ uri }}
      style={{ flex: 1 }}
      useExpoModulesBridge={false}
      scrollEnabled={false}
      bounces={false}
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      injectedJavaScript={ride ? "window.ReactNativeWebView.postMessage('ski-document');true;" : mapReady}
      onMessage={({ nativeEvent }) => receive(nativeEvent)}
      onContentProcessDidTerminate={fail}
      onRenderProcessGone={fail}
    />
  )
})

/** MapLibre GL JS, the route planner and the online game run in the same
 * first-party document as the website. Field keeps its local trail map underneath. */
export function OnlineSkiMap({ initial, tool, close }: Props) {
  const theme = useTheme()
  const [selection, select] = useState(initial)
  const [request, setRequest] = useState(() => ({ uri: withBase(skiMapPath(initial, tool)), attempt: 0 }))
  const [state, setState] = useState<'opening' | 'ready' | 'failed'>('opening')
  const reviewing = useRef(false)
  const back = () => close(selection)
  const fail = useLiveAction(() => setState('failed'))
  const retry = useLiveAction(() => {
    setState('opening')
    // A cached document can reference files removed by a site update.
    const uri = withBase(skiMapPath(selection, tool)) + '&refresh=' + Date.now()
    setRequest({ uri, attempt: request.attempt + 1 })
  })
  useEffect(() => {
    if (state !== 'opening') return
    const refresh = request.attempt === 0 && tool !== 'ride'
    const timer = refresh ? setTimeout(retry, 12000) : setTimeout(fail, tool === 'ride' ? 30000 : 18000)
    return () => clearTimeout(timer)
  }, [state, request, tool, fail, retry])
  const receive = useLiveAction((event: { url: string; data: string }) => {
    const message = readSkiMessage(site, event)
    if (!message || state === 'failed') return
    if (message.type === 'loaded') setState('ready')
    if (message.type === 'selection') select(message.selection)
    if (message.type !== 'route' || message.hill !== selection.hill || reviewing.current) return
    const { hill, route } = message
    reviewing.current = true
    const done = () => {
      reviewing.current = false
    }
    void openHillFiles(hill, new AbortController().signal)
      .then((files) => files.bytes('map.json'))
      .then((bytes) => (onHill(route, JSON.parse(strFromU8(bytes))) ? confirmRoute(route, done) : done()))
      .catch(() => {
        done()
        Alert.alert('Could not check this route', 'Check your connection and save it again.')
      })
  })
  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={back}
    >
      <SafeAreaProvider style={{ backgroundColor: theme.tableSurface }}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={{ ...mapHeader.row, paddingHorizontal: 12, paddingVertical: 4 }}>
            <RoundButton symbol="cancel" label="Close online map" onPress={back} />
            <Text
              numberOfLines={1}
              style={{ flex: 1, textAlign: 'center', color: theme.label, fontWeight: '600', fontSize: 17 }}
            >
              {skiMaps[selection.hill].name}
            </Text>
            <RoundButton symbol="retry" label="Reload ski map" onPress={retry} />
          </View>
          <View style={{ flex: 1 }}>
            {state !== 'failed' && (
              <HillDocument
                key={request.attempt}
                uri={request.uri}
                ride={tool === 'ride'}
                receive={receive}
                fail={fail}
              />
            )}
            {state !== 'ready' && (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: theme.tableSurface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 24,
                    gap: 14,
                  },
                ]}
              >
                {state === 'opening' ? (
                  <>
                    <ActivityIndicator color={theme.tint} />
                    <Text style={{ color: theme.label }}>
                      Opening{' '}
                      {tool === 'ride'
                        ? 'the ride'
                        : tool === 'plan'
                          ? 'the route planner'
                          : tool === 'fall-line'
                            ? 'fall lines'
                            : 'the 3D map'}
                      …
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={{ color: theme.label, textAlign: 'center' }}>
                      Couldn’t open the online map.{' '}
                      {hasRide(initial.hill)
                        ? 'Check your connection or return to the trail map.'
                        : 'This Nordic trail map requires a connection.'}
                    </Text>
                    <ActionButton label="Try again" symbol="retry" onPress={retry} />
                  </>
                )}
                <ActionButton
                  label={hasRide(initial.hill) ? 'Back to trail map' : 'Back to maps'}
                  symbol="pack"
                  onPress={back}
                />
              </View>
            )}
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}
