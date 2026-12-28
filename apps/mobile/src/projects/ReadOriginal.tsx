import { ListItem, RNHostView } from '@expo/ui'
import { DomWebView } from '@expo/dom-webview'
import { useState } from 'react'
import { Modal, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Sheet } from '../components/native/Sheet'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useTheme } from '../components/theme'
import { RowContent } from '../components/native/RowContent'

/** A pin links to an external article. The native map, filters and results page
 * remain mounted underneath it. No app bridge or injected script. */
export function ReadOriginal({ uri, title }: { uri: string; title: string }) {
  const [open, show] = useState(false)
  const [attempt, retry] = useState(0)
  const { tableSurface } = useTheme()
  const close = () => show(false)
  return (
    <>
      <ListItem leading={<RowIcon name={ROW_ICONS.online} />} onPress={() => show(true)}>
        Read story
      </ListItem>
      {open ? (
        // Only a full-screen modal, which covers its card while it is open.
        <RowContent>
          <RNHostView matchContents={{ vertical: true }}>
            <View>
              <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
                <SafeAreaProvider style={{ backgroundColor: tableSurface }}>
                  <Sheet
                    visible
                    fullScreen
                    ownsScroll
                    title={title}
                    onClose={close}
                    action={{ label: 'Reload', onPress: () => retry((n) => n + 1) }}
                  >
                    <RNHostView>
                      <DomWebView key={attempt} source={{ uri }} useExpoModulesBridge={false} style={{ flex: 1 }} />
                    </RNHostView>
                  </Sheet>
                </SafeAreaProvider>
              </Modal>
            </View>
          </RNHostView>
        </RowContent>
      ) : null}
    </>
  )
}
