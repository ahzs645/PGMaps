import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { Alert, Linking } from 'react-native'
import type { Place } from '@/lib/mapApps/places'
import { Keep, Choose, Menu, NoData, usePlaces, useRead } from './controls'
import { storedMap } from '../projects/archive'
import { DownloadedScene } from '../projects/DownloadedScene'
import { SceneControls } from '../projects/SceneControls'
import { SeriesChart } from '../widgets/SeriesChart'
import { readProject } from './story'
import type { ToolProps } from './registry'

const story = (p: Place) => !!(p.facts?.story || p.facts?.guide)
export function Stories(props: ToolProps) {
  const { first: p, options, setPrimary } = usePlaces(props, story)
  const saved = props.downloaded ? storedMap(p) : undefined
  const [index, setIndex] = useState(saved?.chapter ?? 0)
  const { value, status } = useRead(props.downloaded ? undefined : p, readProject)
  const scenes = props.downloaded ? p?.facts?.chapters : value?.scenes
  if (!p) return <NoData {...props} />
  const scene = scenes?.[index]
  const weights = value?.weights ?? p.facts?.guide?.weights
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
          {value?.book?.views && !value.book.model && weights?.length ? (
            <Text textStyle={{ fontWeight: '600' }}>
              Study area · Choose a source measure below. The calculated score is available in Index Lab.
            </Text>
          ) : null}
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
          {scene.paragraphs?.map((text, i) => (
            <Text key={i}>{text}</Text>
          ))}
          {scene.callout ? <Text textStyle={{ fontWeight: '600' }}>{scene.callout}</Text> : null}
          {scene.focus && (!scene.camera || !props.hasBasemap) ? <Text>{scene.focus}</Text> : null}
          {scene.camera && props.hasBasemap && !value?.book ? (
            <ListItem onPress={() => props.preview(scene.camera!)}>
              {'Show area on basemap' + (scene.focus ? ' · ' + scene.focus : '')}
            </ListItem>
          ) : null}
        </FieldGroup.Section>
      ) : null}
      {saved ? <DownloadedScene key={p.project} saved={saved} host={props} index={index} go={setIndex} /> : null}
      {value?.book && scene && scenes ? (
        <SceneControls
          key={p.project}
          book={value.book}
          guide={{ kind: 'projects', story: p, chapters: scenes, weights }}
          host={props}
          index={index}
          go={setIndex}
        />
      ) : null}
      {weights?.length && !value?.book?.model ? (
        <SeriesChart
          key={'weights-' + p.project}
          title="Index weights"
          dates={weights.map((x) => x.label)}
          first={weights.map((x) => x.value)}
          names={['Preset weight']}
          unit=""
          initial={0}
          caption="Published preset weights. Downloaded maps keep the scores shown at the time of saving."
        />
      ) : null}
      {scenes ? (
        <Keep
          host={props}
          label={p.facts?.story ? 'Save story offline' : 'Save project guide offline'}
          snapshot={{ kind: 'projects', story: p, chapters: scenes, weights }}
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
