import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { Alert, Linking } from 'react-native'
import type { Place } from '@/lib/mapApps/places'
import { Keep, Choose, Menu, NoData, usePlaces, useRead } from './controls'
import { chapters } from './story'
import type { ToolProps } from './registry'

const story = (p: Place) => !!(p.facts?.story || p.facts?.guide)
export function Stories(props: ToolProps) {
  const { first: p, options, setPrimary } = usePlaces(props, story)
  const [index, setIndex] = useState(0)
  const { value, status } = useRead(props.downloaded ? undefined : p, chapters)
  const scenes = props.downloaded ? p?.facts?.chapters : value
  if (!p) return <NoData {...props} />
  const scene = scenes?.[index]
  const guide = p.facts?.guide
  return (
    <>
      <Choose
        label="Project"
        value={p}
        options={options}
        onPick={(q) => {
          setIndex(0)
          setPrimary(q)
        }}
      />
      {status}
      {props.downloaded && !scenes ? (
        <FieldGroup.Section>
          <Text>No chapters in this download.</Text>
        </FieldGroup.Section>
      ) : null}
      {scenes && scene ? (
        <FieldGroup.Section title={'Chapter ' + (index + 1) + ' of ' + scenes.length}>
          {scenes.length > 1 ? (
            <Menu
              title="Chapter"
              options={scenes.map((s, i) => i + 1 + ' · ' + s.label)}
              value={index}
              onChange={setIndex}
            />
          ) : null}
          {index + 1 < scenes.length ? (
            <ListItem testID="next-chapter" onPress={() => setIndex(index + 1)}>
              Next chapter
            </ListItem>
          ) : null}
          {index > 0 ? (
            <ListItem testID="previous-chapter" onPress={() => setIndex(index - 1)}>
              Previous chapter
            </ListItem>
          ) : null}
          <Text textStyle={{ fontSize: 20, fontWeight: '600' }}>{scene.title}</Text>
          <Text>{scene.text}</Text>
          {scene.callout ? <Text textStyle={{ fontWeight: '600' }}>{scene.callout}</Text> : null}
          {scene.focus && (!scene.camera || !props.hasBasemap) ? <Text>{scene.focus}</Text> : null}
          {scene.camera && props.hasBasemap ? (
            <ListItem onPress={() => props.preview(scene.camera!)}>
              {'Show area on basemap' + (scene.focus ? ' · ' + scene.focus : '')}
            </ListItem>
          ) : null}
        </FieldGroup.Section>
      ) : null}
      {scenes ? (
        <Keep
          host={props}
          label={p.facts?.story ? 'Save story offline' : 'Save project guide offline'}
          snapshot={{ kind: 'projects', story: p, chapters: scenes }}
        />
      ) : null}
      <FieldGroup.Section>
        <ListItem onPress={() => void Linking.openURL(props.href(p)).catch(() => Alert.alert('Cannot open project'))}>
          {guide?.kind === 'index-preset' ? 'Open interactive preset on the web' : 'Open full project on the web'}
        </ListItem>
        {!props.isSaved(p) ? <ListItem onPress={() => props.save(p)}>Save to favourites</ListItem> : null}
      </FieldGroup.Section>
      {guide ? (
        <FieldGroup.Section title="About this project">
          {guide.metrics.map((line, i) => (
            <Text key={i}>{line}</Text>
          ))}
          {guide.source ? <Text>{guide.source}</Text> : null}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
