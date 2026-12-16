import { Column, FieldGroup, ListItem, Row, Text } from '@expo/ui'
import { ProjectResources, OnlineProject } from '../projects/ProjectResources'
import { useEffect, useMemo, useState } from 'react'
import { exampleCatalogue } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { ChapterReader } from '../projects/ChapterReader'
import { FlexibleRow } from '../components/native/FlexibleRow'
import { ChapterStep } from '../components/native/ChapterStep'
import { chapterPosition } from '../projects/reading'
import { Supporting } from '../components/native/Supporting'
import { BareRow } from '../components/native/BareRow'
import { Alert, Linking } from 'react-native'
import type { StoryChapter } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import { Menu, NoData, useRead } from './controls'
import { storedMap } from '../projects/archive'
import { DownloadedScene } from '../projects/DownloadedScene'
import { SaveProject, SceneControls } from '../projects/SceneControls'
import { SeriesChart } from '../widgets/SeriesChart'
import { readPublishedProject, readingLines } from './story'
import type { ToolProps } from './registry'

function ProjectText({ scenes, index }: { scenes: StoryChapter[]; index: number }) {
  const [reading, setReading] = useState<number>()
  const current = reading ?? index
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="project-text" onPress={() => setReading(reading === undefined ? index : undefined)}>
          {reading === undefined ? 'Read project text' : 'Hide project text'}
        </ListItem>
        {reading !== undefined && scenes.length > 1 ? (
          <Menu
            title="Read section"
            options={scenes.map((s, i) => i + 1 + ' · ' + s.label)}
            value={current}
            onChange={setReading}
          />
        ) : null}
      </FieldGroup.Section>
      {reading !== undefined && scenes[current] ? (
        <FieldGroup.Section>
          <Column spacing={10}>
            {readingLines(scenes[current]).map((line, i) => (
              <Text
                key={current + '-' + i}
                textStyle={line === scenes[current].title ? { fontWeight: '600', fontSize: 20 } : undefined}
              >
                {line}
              </Text>
            ))}
          </Column>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
const story = (p: Place) => !!(p.facts?.story || p.facts?.guide)
export function Stories(props: ToolProps) {
  // A catalogue refresh replaces Place objects. Keep the selected project by slug.
  const selected = props.selected
  const p = selected?.project
    ? (props.places.find((item) => item.project === selected.project) ?? selected)
    : props.results.find(story)
  const saved = props.downloaded ? storedMap(p) : undefined
  const { reader } = props
  const [web, setWeb] = useState<string>()
  const online = !!p?.project && web === p.project && !props.downloaded
  const index = reader?.chapter ?? saved?.chapter ?? 0
  // A refreshed catalogue creates new Place objects, even for the same revision.
  const project = p?.project
  const storyFile = p?.facts?.story
  const { file, kind, revision } = p?.facts?.guide ?? {}
  const request = useMemo(
    () =>
      project
        ? { project, facts: { story: storyFile, guide: file && kind ? { file, kind, revision } : undefined } }
        : undefined,
    [project, storyFile, file, kind, revision],
  )
  const { value, status } = useRead(props.downloaded ? undefined : request, readPublishedProject)
  const scenes = props.downloaded ? p?.facts?.chapters : value?.scenes
  const preferred = value?.book
    ? chapterPosition(value.book, index)
    : props.downloaded && index !== saved?.chapter
      ? 'full'
      : 'half'
  const prefer = reader?.prefer
  useEffect(() => {
    prefer?.(online ? 'full' : preferred)
  }, [prefer, preferred, online])
  if (!p || !reader) return <NoData {...props} />
  const setIndex = reader.go
  const scene = scenes?.[index]
  const weights = value?.weights ?? p.facts?.guide?.weights
  const original = p.facts?.guide
  const guide = original && value?.resources ? { ...original, resources: value.resources } : original
  const entry = guide && guide !== original ? { ...p, facts: { ...p.facts, guide } } : p
  const snapshot = scenes?.length ? { kind: 'projects' as const, story: entry, chapters: scenes, weights } : undefined
  const layout = value?.book?.workspace.options?.layout
  const overview =
    index === 0 && value?.book?.model ? exampleCatalogue.find((item) => item.slug === p.project) : undefined
  const preset = index === 0 ? value?.presetOverview : undefined
  const narrative = !!p.facts?.story
  const explorer = value?.book?.explorer ?? saved?.frame.explorer
  const compact = narrative && !!reader.peek?.selected
  // A portrait phone has a dedicated third detent for project tools.
  const textOnly = reader.minimized || (!!reader.peek && reader.mode !== 'full' && (narrative || !!value?.book?.model))
  const navAbove = !compact || reader.headline.controlsFirst
  const last = index === (scenes?.length ?? 0) - 1
  const openFull =
    !online && !props.downloaded && !textOnly && p.project ? (
      <FieldGroup.Section>
        <ListItem
          testID="full-project"
          onPress={() => {
            reader.choose('full')
            setWeb(p.project)
          }}
        >
          Open full project in Field · Online
        </ListItem>
      </FieldGroup.Section>
    ) : null
  const navigation =
    narrative && scenes && scenes.length > 1 ? (
      <BareRow inCard>
        <FlexibleRow
          trailing={
            <Row alignment="center">
              <ChapterStep direction="previous" disabled={index === 0} onPress={() => setIndex(index - 1)} />
              <ChapterStep direction={last ? 'restart' : 'next'} onPress={() => setIndex(last ? 0 : index + 1)} />
            </Row>
          }
        >
          <Menu
            title="Chapter"
            options={scenes.map((s, i) => (i === index ? i + 1 + ' of ' + scenes.length : i + 1 + ' · ' + s.label))}
            value={index}
            onChange={setIndex}
          />
        </FlexibleRow>
      </BareRow>
    ) : null
  return (
    <>
      {online ? <OnlineProject key={'online-' + p.project} slug={p.project!} close={() => setWeb(undefined)} /> : null}
      {!online && !reader.minimized ? status : null}

      {props.downloaded && !scenes ? (
        <FieldGroup.Section>
          <Text>No guide in this download.</Text>
        </FieldGroup.Section>
      ) : null}
      {!online && !reader.minimized && !explorer && scenes && scene ? (
        <>
          <FieldGroup.Section>
            {narrative ? (
              <>
                {navAbove ? navigation : null}
                <BareRow inCard>
                  <ChapterReader
                    key={p.project}
                    chapters={scenes}
                    index={index}
                    go={setIndex}
                    headline={reader.headline}
                    sheetHeight={reader.sheetHeight}
                    measureHeadline={reader.measureHeadline}
                    mode={compact ? 'peek' : reader.mode === 'full' ? 'full' : 'half'}
                    continuous={
                      layout === 'scrolly' ||
                      (layout === 'sidecar' && value?.book?.workspace.options?.sidecarVariant !== 'slideshow')
                    }
                  />
                </BareRow>
                {!navAbove ? navigation : null}
                {!compact && scene.focus && (!scene.camera || !props.hasBasemap) ? (
                  <Supporting>{scene.focus}</Supporting>
                ) : null}
              </>
            ) : (
              <>
                {scenes.length > 1 ? (
                  <Menu
                    title="Project section"
                    options={scenes.map((s) => s.label)}
                    value={index}
                    onChange={setIndex}
                  />
                ) : null}
                <Column spacing={8}>
                  {!preset && (overview || scene.title !== p.title) ? (
                    <>
                      {scene.kicker && scene.kicker !== scene.title ? <Supporting>{scene.kicker}</Supporting> : null}
                      <Text textStyle={{ fontSize: 20, fontWeight: '600' }}>
                        {overview?.example.question ?? scene.title}
                      </Text>
                    </>
                  ) : null}
                  {!textOnly && value?.book?.views && !value.book.model && weights?.length ? (
                    <Text textStyle={{ fontWeight: '600' }}>
                      Study area · Choose a source measure below. The calculated score is available in Index Lab.
                    </Text>
                  ) : null}
                  {preset ? (
                    <>
                      <Text>{preset.description}</Text>
                      <Supporting>{preset.boundary}</Supporting>
                    </>
                  ) : overview && textOnly ? (
                    <Supporting>{[overview.boundary, ...overview.sources].join(' · ')}</Supporting>
                  ) : (
                    <Text>{overview?.example.description ?? scene.text}</Text>
                  )}
                  {scene.paragraphs?.map((text, i) => (
                    <Text key={i}>{text}</Text>
                  ))}
                  {scene.callout ? <Text textStyle={{ fontWeight: '600' }}>{scene.callout}</Text> : null}
                  {!preset && !overview && scene.focus && (!scene.camera || !props.hasBasemap) ? (
                    <Supporting>{scene.focus}</Supporting>
                  ) : null}
                </Column>
              </>
            )}
          </FieldGroup.Section>
          {!textOnly && scene.camera && props.hasBasemap && !value?.book ? (
            <FieldGroup.Section>
              <ListItem onPress={() => props.preview(scene.camera!)}>
                {'Show area on basemap' + (scene.focus ? ' · ' + scene.focus : '')}
              </ListItem>
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
      {saved ? (
        <DownloadedScene compact={textOnly} key={p.project} saved={saved} host={props} index={index} go={setIndex} />
      ) : null}
      {value?.book && scene && snapshot ? (
        <SceneControls
          suspended={online}
          compact={textOnly}
          key={p.project}
          book={value.book}
          guide={snapshot}
          host={props}
          index={index}
          go={setIndex}
        />
      ) : !online && !textOnly && snapshot ? (
        <SaveProject host={props} guide={snapshot} />
      ) : null}
      {!online && !textOnly ? (
        <>
          {weights?.length && !value?.book?.model ? (
            <SeriesChart
              categorical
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
          <FieldGroup.Section>
            <ListItem onPress={props.returnToResults}>
              {props.downloaded ? 'Back to download' : 'Back to projects'}
            </ListItem>
            <ListItem
              onPress={() => void Linking.openURL(props.href(p)).catch(() => Alert.alert('Cannot open project'))}
            >
              Open in browser
            </ListItem>
            {!props.isSaved(p) ? <ListItem onPress={() => props.save(p)}>Save to favourites</ListItem> : null}
          </FieldGroup.Section>
          {scenes?.length ? <ProjectText key={'text-' + p.project} scenes={scenes} index={index} /> : null}
          {openFull}
          {guide ? <ProjectResources key={'resources-' + p.project} guide={guide} /> : null}
          {guide ? (
            <FieldGroup.Section title="About this project">
              {explorer
                ? scenes?.map((item, i) => (
                    <Column spacing={6} key={'section-' + i}>
                      {item.title !== p.title ? <Text textStyle={{ fontWeight: '600' }}>{item.title}</Text> : null}
                      <Text>{[item.text, ...(item.paragraphs ?? []), item.callout].filter(Boolean).join('\n\n')}</Text>
                    </Column>
                  ))
                : null}
              {guide.metrics.map((line, i) => (
                <Text key={'metric-' + i}>{line}</Text>
              ))}
              {guide.source ? <Supporting>{guide.source}</Supporting> : null}
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
    </>
  )
}
