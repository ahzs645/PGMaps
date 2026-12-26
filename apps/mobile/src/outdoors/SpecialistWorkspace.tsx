import { useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { DomWebView } from '@expo/dom-webview'
import { FullScreen } from '../components/native/FullScreen'
import { RoundButton } from '../components/MapChrome'
import { useTheme } from '../components/theme'
import { site } from '../maps/source'
import { outdoorsPath, type PlanStage } from '@/maps/outdoors/planStages'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'

const tools = {
  library: { label: 'More online tools', href: '/dev' },
  forestry: { label: 'Forestry tools', href: '/dev/forestry' },
  outdoorsOnline: { label: 'Outdoors planner', href: outdoorsPath() },
  ...FORESTRY_PLANNERS,
} as const
export type OnlinePage = { title: string; uri: string }
export type SpecialistTool = keyof typeof tools | OnlinePage | 'outdoors'

/** Explicit online workspaces for the full planners. No map data, notes or
 * native API is passed to the page. The Field map keeps its camera underneath. */
export function SpecialistWorkspace({
  tool,
  stage,
  close,
}: {
  tool: Exclude<SpecialistTool, 'outdoors'>
  stage?: PlanStage
  close: () => void
}) {
  const theme = useTheme()
  const [attempt, reload] = useState(0)
  const [failed, fail] = useState(false)
  const title = typeof tool === 'string' ? tools[tool].label : tool.title
  const [source] = useState(() => ({
    uri:
      typeof tool === 'string' ? site + (tool === 'outdoorsOnline' ? outdoorsPath(stage) : tools[tool].href) : tool.uri,
  }))
  return (
    <FullScreen onClose={close}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 }}>
          <RoundButton symbol="cancel" label="Close workspace" onPress={close} />
          <Text style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: theme.label }}>
            {title}
          </Text>
          <RoundButton
            symbol="retry"
            label="Reload workspace"
            onPress={() => {
              fail(false)
              reload((n) => n + 1)
            }}
          />
        </View>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          {failed ? (
            <Text style={{ textAlign: 'center', color: theme.label }}>The workspace closed. Reload to try again.</Text>
          ) : (
            <>
              <ActivityIndicator style={{ position: 'absolute', alignSelf: 'center' }} color={theme.tint} />
              <DomWebView
                key={attempt}
                source={source}
                useExpoModulesBridge={false}
                automaticallyAdjustContentInsets={false}
                contentInsetAdjustmentBehavior="never"
                style={{ flex: 1 }}
                onContentProcessDidTerminate={() => fail(true)}
                onRenderProcessGone={() => fail(true)}
              />
            </>
          )}
        </View>
      </SafeAreaView>
    </FullScreen>
  )
}
