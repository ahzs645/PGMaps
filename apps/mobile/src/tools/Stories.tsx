import { Button, Column, FieldGroup, ListItem, Row, Spacer, Text } from '@expo/ui'
import { Form } from '../components/native/Form'
import { ProjectResources, OnlineProject } from '../projects/ProjectResources'
import {
  type ReactNode,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { storySelection, webPath } from '@/lib/mapApps/links'
import { site } from '../maps/source'
import { storyAddress, storyStart } from '../projects/storyLink'
import { useLiveAction } from '../components/useLiveAction'
import { exampleCatalogue } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { StoryStage } from '../components/native/StoryStage'
import { ChapterReader } from '../projects/ChapterReader'
import { storyLayout } from '@/lib/mapApps/storyNavigation'
import { storyOpeningMode, storyStops, type ReadingPosition, type SceneAction } from '../projects/reading'
import { Supporting } from '../components/native/Supporting'
import { BareRow } from '../components/native/BareRow'
import { Alert, Linking } from 'react-native'
import type { StoryChapter } from '@/lib/mapApps/insights'
import type { Place } from '@/lib/mapApps/places'
import { Menu, NoData, useRead } from './controls'
import { archivePresentation, storedMap, storedPresentation } from '../projects/archive'
import { DownloadedScene } from '../projects/DownloadedScene'
import { storedDocument } from '../offline/storyMedia'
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
function languageName(tag: string) {
  try {
    return new Intl.DisplayNames(tag, { type: 'language' }).of(tag) ?? tag
  } catch {
    return tag.toUpperCase()
  }
}
export function Stories(props: ToolProps) {
  // A catalogue refresh replaces Place objects. Keep the selected project by slug.
  const selected = props.selected
  const p = selected?.project
    ? (props.places.find((item) => item.project === selected.project) ?? selected)
    : props.results.find(story)
  const saved = props.downloaded ? storedMap(p) : undefined
  const { reader } = props
  const [web, setWeb] = useState<{ project: string; selection?: string }>()
  const online = !!p?.project && web?.project === p.project && !props.downloaded
  // A refreshed catalogue creates new Place objects, even for the same revision.
  const project = p?.project
  const storyFile = p?.facts?.story
  const [locale, setLocale] = useState(props.reading?.lang)
  const { file, kind, revision } = p?.facts?.guide ?? {}
  const request = useMemo(
    () =>
      project
        ? { project, locale, facts: { story: storyFile, guide: file && kind ? { file, kind, revision } : undefined } }
        : undefined,
    [project, storyFile, file, kind, revision, locale],
  )
  const { value, status } = useRead(props.downloaded ? undefined : request, readPublishedProject)
  const language = value?.language
  const sceneAction = useRef<SceneAction | undefined>(undefined)
  const jumpRef = useRef<((choice?: number) => void) | null>(null)
  const readingRef = useRef<ReadingPosition | undefined>(undefined)
  const [selection, select] = useState<{ project?: string; category: string | null }>()
  const category = selection?.project === project ? (selection?.category ?? null) : null
  const selectCategory = useCallback((category: string | null) => select({ project, category }), [project])
  const scenes = props.downloaded ? p?.facts?.chapters : value?.scenes
  const preferred = value?.book ? storyOpeningMode(value.book) : props.downloaded && !saved ? 'full' : 'half'
  const configure = reader?.configure
  const book = value?.book
  const document = useMemo(() => (props.downloaded ? storedDocument(p) : undefined), [props.downloaded, p])
  const presentation = useMemo(
    () => (book ? archivePresentation(book) : props.downloaded ? storedPresentation(p) : undefined),
    [book, props.downloaded, p],
  )
  const start = useMemo(() => storyStart(book, props.reading), [book, props.reading])
  const index = reader?.chapter ?? saved?.chapter ?? start?.index ?? 0
  const stops = useMemo(() => storyStops(book ?? document, index), [book, document, index])
  const [articleStop, setArticleStop] = useState<{ doc: typeof document; chapter: number; choice: number }>()
  const initial = reader?.chapter == null ? start : undefined
  // Read the current paragraph on demand. A scroll should not need a
  // workspace state update for the native share action to follow it.
  const currentSelection = useLiveAction(() => {
    if (!storyFile) return
    const at = readingRef.current
    const step = at?.index === index && at.chapters === scenes ? at.step : initial?.step
    if (!book) {
      const anchor = step != null ? document?.steps[index]?.[step] : undefined
      if (anchor?.type === 'text' && anchor.sectionId) return storySelection({ section: anchor.sectionId })
      const id = presentation?.sectionIds?.[index]
      if (id) return storySelection(presentation.document ? { section: id } : { scene: id })
      return
    }
    return storyAddress(book, index, step, language?.current)
  })
  const storyHref = useLiveAction(() => {
    const selection = currentSelection()
    if (selection && project) return site + webPath({ id: 'projects', project, selection })
  })
  useImperativeHandle(props.storyLinkRef, () => storyHref, [storyHref])
  useLayoutEffect(() => {
    if (configure && storyFile && presentation) {
      configure({
        ...storyLayout(presentation.options, presentation.presentations.some(Boolean), presentation.document),
        articleOnly: !!props.downloaded && !props.hasBasemap && !saved,
      })
    }
  }, [configure, storyFile, presentation, props.downloaded, props.hasBasemap, saved])
  const prefer = reader?.prefer
  useEffect(() => {
    prefer?.(online ? 'full' : preferred)
  }, [prefer, preferred, online])
  const setIndex = useLiveAction((chapter: number) => {
    if (articleStop) setArticleStop(undefined)
    reader?.go(chapter)
  })
  // A guide can be saved without map layers. Stop jumps and the reading
  // line still drive the chapter and numbered controls in that case.
  const chooseView: SceneAction = useLiveAction((chapter, choice, follow) => {
    if (document && !saved) {
      if (chapter !== index) reader?.go(chapter)
      setArticleStop({ doc: document, chapter, choice })
    } else sceneAction.current?.(chapter, choice, follow)
  })
  if (!p || !reader) return <NoData {...props} />
  const { tools, showTools } = reader
  const scene = scenes?.[index]
  const weights = value?.weights ?? p.facts?.guide?.weights
  const original = p.facts?.guide
  const guide = original && value?.resources ? { ...original, resources: value.resources } : original
  const entry = guide && guide !== original ? { ...p, facts: { ...p.facts, guide } } : p
  const snapshot = scenes?.length ? { kind: 'projects' as const, story: entry, chapters: scenes, weights } : undefined
  const overview =
    index === 0 && value?.book?.model ? exampleCatalogue.find((item) => item.slug === p.project) : undefined
  const preset = index === 0 ? value?.presetOverview : undefined
  const narrative = !!p.facts?.story
  const explorer = value?.book?.explorer ?? saved?.frame.explorer
  const article = !!props.storyTools
  const textOnly = article
    ? !tools
    : reader.minimized || (!!reader.peek && reader.mode !== 'full' && !!value?.book?.model)
  const openFull =
    !online && !props.downloaded && !textOnly && p.project ? (
      <FieldGroup.Section>
        <ListItem
          testID="full-project"
          onPress={() => {
            reader.choose('full')
            setWeb({ project: p.project!, selection: currentSelection() })
          }}
        >
          Open full project in Field · Online
        </ListItem>
      </FieldGroup.Section>
    ) : null
  const navigation =
    narrative && scenes && scenes.length > 1 ? (
      <Menu
        title="Chapter"
        options={scenes.map((s, i) =>
          i === index ? 'Chapter ' + (i + 1) + ' of ' + scenes.length : i + 1 + ' · ' + s.label,
        )}
        value={index}
        onChange={(i) => {
          setIndex(i)
          showTools(false)
        }}
      />
    ) : null
  const body =
    narrative && scenes && scene ? (
      <ChapterReader
        key={p.project}
        chapters={scenes}
        book={book}
        savedDocument={document}
        selected={category}
        choose={selectCategory}
        readingRef={readingRef}
        jumpRef={jumpRef}
        initialStep={initial?.step ?? (reader.chapter == null ? saved?.comparison?.step : undefined)}
        chooseView={chooseView}
        index={index}
        go={setIndex}
        fill={article}
        presentation={reader.stage?.mode}
        measureSlides={reader.measureSlides}
        savedCover={presentation?.cover}
        hasBasemap={props.hasBasemap}
      />
    ) : null

  const render = (controls: ReactNode, choice = 0) => {
    const form = (
      <>
        {online ? (
          <OnlineProject
            key={'online-' + p.project}
            slug={p.project!}
            selection={web.selection}
            close={() => setWeb(undefined)}
          />
        ) : null}
        {!online && !reader.minimized ? status : null}
        {!online && language && language.choices.length > 1 ? (
          <FieldGroup.Section title="Story language">
            <Menu
              title="Story language"
              testID="story-language"
              options={language.choices.map(languageName)}
              value={language.choices.indexOf(language.current)}
              onChange={(i) => {
                if (language.current === language.choices[i]) return
                setLocale(language.choices[i])
                showTools(false)
              }}
            />
          </FieldGroup.Section>
        ) : null}

        {props.downloaded && !scenes ? (
          <FieldGroup.Section>
            <Text>No guide in this download.</Text>
          </FieldGroup.Section>
        ) : null}
        {!article && !online && !reader.minimized && !explorer && scenes && scene ? (
          <>
            <FieldGroup.Section>
              {narrative ? (
                <>
                  {navigation}
                  <BareRow inCard>{body}</BareRow>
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
        {controls}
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
                onPress={() =>
                  void Linking.openURL(storyHref() ?? props.href(p)).catch(() => Alert.alert('Cannot open project'))
                }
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
                        <Text>
                          {[item.text, ...(item.paragraphs ?? []), item.callout].filter(Boolean).join('\n\n')}
                        </Text>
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
        {!online && tools ? props.storyTools : null}
      </>
    )
    if (!article) return form
    if (StoryStage && reader.stage && props.storyActions)
      return (
        <StoryStage
          title={value?.title ?? p.title}
          actions={props.storyActions}
          key={p.project}
          layout={reader.stage}
          showTour={reader.showTour}
          cover={presentation?.cover}
          skipCover={!!start || !!saved?.chapter}
          setContinuous={reader.readContinuously}
          resize={reader.resize}
          mapOnly={reader.minimized}
          toggleMap={() => reader.choose(reader.minimized ? 'half' : 'strip')}
          chapters={scenes}
          index={index}
          go={(i) => (i === index && !reader.minimized ? jumpRef.current?.() : setIndex(i))}
          choice={
            articleStop && articleStop.doc === document && articleStop.chapter === index ? articleStop.choice : choice
          }
          stops={stops}
          jump={(choice) => jumpRef.current?.(choice)}
          tools={tools}
          openTools={() => showTools(true)}
          closeTools={() => {
            setWeb(undefined)
            showTools(false)
            if (online) reader.choose('half')
          }}
          online={online}
          form={form}
        >
          {body ? (
            <>
              {!tools ? controls : null}
              {body}
            </>
          ) : (
            <Form>{status}</Form>
          )}
        </StoryStage>
      )
    if (reader.minimized) return null
    if (online || !body) return <Form>{form}</Form>
    return (
      <>
        <Row alignment="center" style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
          {navigation}
          <Spacer flexible />
          <Button variant="text" label={tools ? 'Read story' : 'Map tools'} onPress={() => showTools(!tools)} />
        </Row>
        {tools ? (
          <Form>{form}</Form>
        ) : (
          <>
            {controls}
            {body}
          </>
        )}
      </>
    )
  }
  if (saved)
    return (
      <DownloadedScene
        compact={textOnly}
        key={p.project}
        saved={saved}
        host={props}
        index={index}
        go={setIndex}
        sceneActionRef={sceneAction}
        jumpRef={jumpRef}
      >
        {render}
      </DownloadedScene>
    )
  if (!value?.book || !scene || !snapshot)
    return render(!online && !textOnly && snapshot ? <SaveProject host={props} guide={snapshot} /> : null)
  return (
    <SceneControls
      initialStoryChoice={initial?.choice}
      sceneActionRef={sceneAction}
      category={category}
      selectCategory={selectCategory}
      suspended={online}
      compact={textOnly}
      key={p.project}
      book={value.book}
      guide={snapshot}
      host={props}
      index={index}
      go={setIndex}
    >
      {render}
    </SceneControls>
  )
}
