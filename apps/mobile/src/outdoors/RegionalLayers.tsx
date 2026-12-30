import type { useDatedImagery } from './DatedImagery'
import type { ReliefHere } from './ReliefHere'
import type { SpecialistTool } from './SpecialistWorkspace'
import { memo, useEffect, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import {
  GeoJSONSource,
  Layer,
  type CircleLayerSpecification,
  type FillLayerSpecification,
} from '@maplibre/maplibre-react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { NO_VIEW_WINDOW } from '@pgmaps/geo-toolkit/map/view-window'
import { useWindowAnswer } from '@/lib/geo/useWindowAnswer'
import { BC_OPEN_LICENCE } from '@/maps/outdoors/bcLayers'
import { SITE_COLOR } from '@/maps/outdoors/camping'
import { DEPTH_COLOR, OPENNESS_COLOR, roadPaint, statusOf } from '@/maps/outdoors/regionalReads'
import { above } from '../maps/layerOrder'
import { Supporting } from '../components/native/Supporting'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { useLiveAction } from '../components/useLiveAction'
import { ForestTarget } from '../forestry/ForestReview'
import {
  forestLayers,
  isForestLayer,
  forestSurvey,
  type ForestSurvey,
  type PlanningContext,
} from '../forestry/siteReview'
import type { AppState } from '../storage/state'
import { withPack } from '../storage/state'
import {
  regionalCamera,
  regionalIds,
  regionalSources,
  regionalStatus,
  wholeProvince,
  type RegionalId,
  type RegionalSources,
} from './regional'

export function useRegionalLayers(
  commit: (edit: (state: AppState) => AppState) => Promise<void>,
  sketches: PlanningContext['sketches'],
  issues: PlanningContext['issues'],
) {
  const [draft] = useState(() => ({}))
  const [survey, setSurvey] = useState<ForestSurvey>()
  const startSurvey = () => setSurvey(forestSurvey(draft))
  const planning: PlanningContext = {
    sketches,
    issues,
    keep: (label, kml) => commit((state) => withPack(state, label + '.kml', kml, new Date()).state),
  }
  const [sources] = useState<RegionalSources>(() => regionalSources(new Date().getFullYear()))
  const [active, enable] = useState<RegionalId[]>([])
  const [status, update] = useState<Partial<Record<RegionalId, string>>>({})
  const toggle = (id: RegionalId) =>
    enable((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]))
  const report = useLiveAction((id: RegionalId, text: string) =>
    update((current) => (current[id] === text ? current : { ...current, [id]: text })),
  )
  return { sources, active, status, toggle, report, survey, setSurvey, startSurvey, planning }
}
export type Regional = ReturnType<typeof useRegionalLayers> & {
  imagery: ReturnType<typeof useDatedImagery>
  relief: ReliefHere
}

export function RegionalControls({
  regional,
  draw,
  open,
  openReview,
  expand,
}: {
  regional: Regional
  draw?: (kind: 'line' | 'polygon') => void
  open: (tool: SpecialistTool) => void
  openReview: () => void
  expand: () => void
}) {
  const { sources, active, status, toggle } = regional
  const [expanded, setExpanded] = useState(false)
  return (
    <FieldGroup.Section title="Outdoors and forestry">
      <ListItem
        testID="regional-options"
        onPress={() => {
          if (!expanded) expand()
          setExpanded(!expanded)
        }}
        supportingText={
          <Supporting>
            {active.length ? active.length + ' layers on' : 'Forest roads, campsites, launches and more'}
          </Supporting>
        }
      >
        {expanded ? 'Hide BC layers' : 'Show BC layers'}
      </ListItem>
      {expanded &&
        regionalIds(sources).map((id) => {
          const on = active.includes(id)
          return (
            <ListItem
              key={id}
              testID={'regional-' + id}
              onPress={() => toggle(id)}
              trailing={on ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
              supportingText={<Supporting>{on ? (status[id] ?? 'Loading…') : sources[id].hint}</Supporting>}
            >
              {sources[id].name}
            </ListItem>
          )
        })}
      {expanded && draw ? (
        <>
          <ListItem onPress={() => draw('line')} leading={<RowIcon name={ROW_ICONS.place} />}>
            Trace a route
          </ListItem>
          <ListItem onPress={() => draw('polygon')} leading={<RowIcon name={ROW_ICONS.place} />}>
            Measure an area
          </ListItem>
        </>
      ) : null}
      <ListItem
        testID="open-outdoors"
        onPress={() => open('outdoors')}
        supportingText={<Supporting>Edit trips, add places and share plan files</Supporting>}
      >
        Outdoors planner
      </ListItem>
      <ListItem
        onPress={() => open('outdoorsOnline')}
        supportingText={<Supporting>Opens the selected planning step. Trip details stay on your device.</Supporting>}
      >
        Sentinel-2 scenes and online planning
      </ListItem>
      <ListItem
        testID="open-forestry"
        onPress={openReview}
        supportingText={<Supporting>Review sites, plan blocks and design roads</Supporting>}
      >
        Forestry tools
      </ListItem>
      <ListItem
        testID="open-tools"
        onPress={() => open('library')}
        supportingText={<Supporting>Browse the PGMaps development library in Field</Supporting>}
      >
        More online tools
      </ListItem>
      <FieldGroup.SectionFooter>
        <Text>
          {'BC layers use live provincial records.' +
            (expanded || active.length ? ' Tap features for details. ' + BC_OPEN_LICENCE + '.' : '')}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

type LayerProps = { camera: ReturnType<typeof regionalCamera>; drawing: boolean }
export function RegionalLayers({ regional, camera, drawing }: LayerProps & { regional: Regional }) {
  const { survey, active } = regional
  useEffect(() => survey && camera.settled(survey.focus), [survey, camera])
  const visible = survey ? [...new Set([...active, ...forestLayers])] : active
  return (
    <>
      {visible.map((id) => (
        <RegionalLayer
          key={id}
          camera={camera}
          id={id}
          source={regional.sources[id]}
          report={regional.report}
          drawing={drawing}
          survey={isForestLayer(id) ? survey : undefined}
        />
      ))}
      {survey && <ForestTarget survey={survey} />}
    </>
  )
}

const RegionalLayer = memo(function RegionalLayer({
  camera,
  id,
  source,
  report,
  drawing,
  survey,
}: LayerProps & {
  id: RegionalId
  source: RegionalSources[RegionalId]
  report: Regional['report']
  survey?: ForestSurvey
}) {
  const [view, setView] = useState(NO_VIEW_WINDOW)
  const whole = source.minZoom === undefined
  useEffect(() => (whole ? undefined : camera.follow(source, setView)), [camera, source, whole])
  const answer = useWindowAnswer(whole ? wholeProvince : view, { enabled: true, read: source.read })
  const summary = regionalStatus(statusOf(answer), source)
  useEffect(() => report(id, summary), [report, id, summary])
  const { data: records, window, error, loading, belowMinZoom } = answer
  useEffect(() => {
    if (survey && isForestLayer(id)) survey.report(id, { data: records, window, error, loading, belowMinZoom })
  }, [survey, id, records, window, error, loading, belowMinZoom])
  const data = useMemo(() => (answer.data ? JSON.stringify(answer.data.collection) : null), [answer.data])
  if (!data || answer.belowMinZoom) return null
  const key = 'outdoors-' + id
  return (
    <GeoJSONSource
      id={key}
      data={data}
      onPress={
        drawing
          ? undefined
          : (event) => {
              const props = event.nativeEvent.features[0]?.properties
              if (!props) return
              event.stopPropagation()
              if (survey) return survey.focus(event.nativeEvent.lngLat)
              const { title, lines, caution } = source.describe(props)
              Alert.alert(title, [...lines, caution].filter(Boolean).join('\n'))
            }
      }
    >
      {regionalPaint(id, key)}
    </GeoJSONSource>
  )
})

// MapLibre injects the source into each direct Layer child.
function regionalPaint(id: RegionalId, name: string) {
  switch (id) {
    case 'roads':
      return (
        <Layer
          type="line"
          id={name}
          beforeId={above.reference}
          paint={{ 'line-color': roadPaint.color, 'line-width': roadPaint.width, 'line-opacity': roadPaint.opacity }}
        />
      )
    case 'rail':
      return [
        <Layer
          key="rail"
          type="line"
          id={name}
          beforeId={above.reference}
          paint={{ 'line-color': '#111827', 'line-width': ['case', ['get', 'through'], 3.6, 2.2] }}
        />,
        <Layer
          key="ties"
          type="line"
          id={name + '-ties'}
          beforeId={above.reference}
          paint={{
            'line-color': '#ffffff',
            'line-width': ['case', ['get', 'through'], 1.8, 1],
            'line-dasharray': [3, 3],
          }}
        />,
      ]
    case 'camps':
    case 'rec':
    case 'coast':
      return (
        <Layer
          type="circle"
          id={name}
          beforeId={above.points}
          paint={{
            'circle-color':
              id === 'camps'
                ? (SITE_COLOR as NonNullable<CircleLayerSpecification['paint']>['circle-color'])
                : '#0d9488',
            'circle-radius': 6,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
      )
    case 'cutblocks':
    case 'stands':
    case 'depths': {
      const color = (
        id === 'cutblocks' ? ['get', 'color'] : id === 'stands' ? OPENNESS_COLOR : DEPTH_COLOR
      ) as NonNullable<FillLayerSpecification['paint']>['fill-color']
      return (
        <Layer
          type="fill"
          id={name}
          beforeId={above.shapes}
          paint={{
            'fill-color': color,
            'fill-opacity': id === 'cutblocks' ? 0.3 : id === 'stands' ? 0.45 : 0.85,
            'fill-outline-color': id === 'depths' ? '#f0f9ff' : color,
          }}
        />
      )
    }
  }
}
