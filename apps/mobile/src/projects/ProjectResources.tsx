import { FieldGroup, ListItem, Text, RNHostView } from '@expo/ui'
import { DomWebView } from '@expo/dom-webview'
import { useState } from 'react'
import { Alert, Linking, useWindowDimensions, View } from 'react-native'
import { site } from '../maps/source'
import { webPath } from '@/lib/mapApps/links'
import { projectLink } from '../tools/story'
import type { Place } from '@/lib/mapApps/places'
import { Supporting } from '../components/native/Supporting'

export function ProjectResources({ guide }: { guide: NonNullable<NonNullable<Place['facts']>['guide']> }) {
  const [open, toggle] = useState(false)
  const data = guide.resources
  if (!data) return null
  const about = [data.owner, data.status, guide.updated].filter(Boolean).join(' · ')
  return (
    <FieldGroup.Section>
      <ListItem
        testID="project-resources"
        supportingText={about ? <Supporting>{about}</Supporting> : undefined}
        onPress={() => toggle(!open)}
      >
        {open ? 'Hide project notes and sources' : 'Project notes and sources'}
      </ListItem>
      {open ? (
        <>
          {data.details?.map((text, i) => (
            <Text key={'note-' + i}>{text}</Text>
          ))}
          {data.links?.map(({ href, label }, i) => {
            const url = projectLink(href)
            return url ? (
              <ListItem
                key={'link-' + i}
                onPress={() => void Linking.openURL(url).catch(() => Alert.alert('Cannot open link'))}
              >
                {label}
              </ListItem>
            ) : null
          })}
          {data.files?.map(({ label, detail }, i) => (
            <ListItem key={'file-' + i} supportingText={<Supporting>{detail}</Supporting>}>
              {label}
            </ListItem>
          ))}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}

// Specialist interactions stay in the same first-party web workspace. No native bridge,
// script injection, external document URL or background request while reading the guide.
export function OnlineProject({ slug, selection, close }: { slug: string; selection?: string; close: () => void }) {
  const window = useWindowDimensions()
  const width = Math.min(560, window.width - 80)
  const height = Math.max(220, Math.min(850, window.height - 244))
  const [retry, again] = useState(0)
  const [failed, fail] = useState(false)
  const url = site + webPath({ id: 'projects', project: slug, selection })
  return (
    <FieldGroup.Section>
      <ListItem onPress={close} testID="return-project-guide">
        Return to Field
      </ListItem>
      {failed ? (
        <Text>The project closed. Reload to try again.</Text>
      ) : (
        <RNHostView matchContents>
          <View style={{ width, height }}>
            <DomWebView
              key={retry}
              source={{ uri: url }}
              useExpoModulesBridge={false}
              onRenderProcessGone={() => fail(true)}
              onContentProcessDidTerminate={() => fail(true)}
              style={{ width, height }}
            />
          </View>
        </RNHostView>
      )}
      <ListItem
        onPress={() => {
          fail(false)
          again((n) => n + 1)
        }}
      >
        Reload full project
      </ListItem>
      <ListItem onPress={() => void Linking.openURL(url).catch(() => Alert.alert('Cannot open project'))}>
        Open in browser
      </ListItem>
    </FieldGroup.Section>
  )
}
