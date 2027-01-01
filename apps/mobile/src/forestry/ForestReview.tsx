import { lazy, Suspense, useMemo, useSyncExternalStore } from 'react'
import { Alert, Share } from 'react-native'
import { FieldGroup, ListItem, Switch, Text } from '@expo/ui'
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native'
import { BC_OPEN_LICENCE } from '@/maps/outdoors/bcLayers'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { above } from '../maps/layerOrder'
import { BareRow } from '../components/native/BareRow'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import {
  cardTitle,
  coordinate,
  draftFeatures,
  forestTabs,
  forestLayers,
  forestZoom,
  noRecord,
  reportText,
  reviewSite,
  roadSelection,
  roadTypes,
  roadWarning,
  sectionTitle,
  type ForestLayer,
  type ForestSurvey,
  type PlanningContext,
  type Review,
} from './siteReview'

type Focus = (lngLat: [number, number], zoom: number) => void
const PlanControls = lazy(() => import('./PlanControls'))

export function ForestTarget({ survey }: { survey: ForestSurvey }) {
  const { site, pin, tab, draft } = useSyncExternalStore(survey.subscribe, survey.get)
  const theme = useTheme()
  const draw = useMemo(
    () => (draft && tab !== 'review' ? JSON.stringify(draftFeatures(draft, tab === 'blocks')) : undefined),
    [draft, tab],
  )
  const comparison = tab === 'review' ? pin : undefined
  const points = useMemo(
    () =>
      JSON.stringify({
        type: 'FeatureCollection',
        features: [comparison, site].flatMap((location, i) =>
          location
            ? [
                {
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: location.point },
                  properties: { pinned: i === 0 },
                },
              ]
            : [],
        ),
      }),
    [site, comparison],
  )
  return (
    <>
      {draw && (
        <GeoJSONSource id="forestry-plan" data={draw}>
          <Layer
            id="forestry-blocks"
            beforeId={above.reference}
            type="fill"
            filter={['==', ['geometry-type'], 'Polygon']}
            paint={{ 'fill-color': theme.tint, 'fill-opacity': 0.23 }}
          />
          <Layer
            id="forestry-edges"
            beforeId={above.reference}
            type="line"
            filter={['!=', ['geometry-type'], 'Point']}
            paint={{
              'line-color': [
                'match',
                ['get', 'kind'],
                'road',
                draft!.road.alignment.color,
                'boundary',
                '#333333',
                theme.tint,
              ],
              'line-width': 3,
            }}
          />
          <Layer
            id="forestry-pegs"
            beforeId={above.points}
            type="circle"
            filter={['==', ['geometry-type'], 'Point']}
            paint={{
              'circle-color': ['case', ['==', ['get', 'kind'], 'check'], draft!.road.alignment.color, '#333333'],
              'circle-radius': 5,
              'circle-stroke-width': 1,
              'circle-stroke-color': '#ffffff',
            }}
          />
        </GeoJSONSource>
      )}
      <GeoJSONSource id="forestry-sites" data={points}>
        <Layer
          id="forestry-site"
          beforeId={above.pins}
          type="circle"
          paint={{
            'circle-color': ['case', ['get', 'pinned'], '#333333', theme.tint],
            'circle-radius': 7,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          }}
        />
      </GeoJSONSource>
    </>
  )
}

function Findings({ id, review, focus }: { id: ForestLayer; review: Review; focus: Focus }) {
  const { ready, note, cards } = review.results[id]
  return (
    <>
      {note && <Text>{note}</Text>}
      {ready && !cards.length ? <Text>{noRecord(id)}</Text> : null}
      {cards.map((card) => {
        const point = card.nearest
        return (
          <ListItem
            key={card.id}
            onPress={point ? () => focus(point, forestZoom + 2) : undefined}
            trailing={point ? <RowIcon name={ROW_ICONS.place} /> : undefined}
            supportingText={<Supporting>{[...card.lines, card.caution].filter(Boolean).join('\n')}</Supporting>}
          >
            {cardTitle(card)}
          </ListItem>
        )
      })}
    </>
  )
}

export function ForestReview({
  survey,
  focus,
  online,
  planning,
}: {
  survey: ForestSurvey
  focus: Focus
  online: (tool: 'forestry' | keyof typeof FORESTRY_PLANNERS) => void
  planning: PlanningContext
}) {
  const { tab } = useSyncExternalStore(survey.subscribe, survey.get)
  return (
    <>
      <FieldGroup.Section>
        <BareRow inCard>
          <SegmentedPicker
            label="Forestry tool"
            testID="forestry-tool"
            options={forestTabs}
            value={tab}
            onChange={(tab) => survey.update({ tab })}
          />
        </BareRow>
      </FieldGroup.Section>
      {tab === 'review' ? (
        <SiteReview survey={survey} focus={focus} online={() => online('forestry')} />
      ) : (
        <Suspense fallback={<Text>Opening planner…</Text>}>
          <PlanControls survey={survey} focus={focus} planning={planning} />
          <FieldGroup.Section>
            <ListItem
              testID={'forestry-online-' + tab}
              leading={<RowIcon name={ROW_ICONS.online} />}
              onPress={() => online(tab)}
              supportingText={
                <Supporting>Opens a separate workspace. Export and import your plan to move it there.</Supporting>
              }
            >
              {FORESTRY_PLANNERS[tab].label + ' online'}
            </ListItem>
          </FieldGroup.Section>
        </Suspense>
      )}
    </>
  )
}
function SiteReview({ survey, focus, online }: { survey: ForestSurvey; focus: Focus; online: () => void }) {
  const { site, reads, roads, pin } = useSyncExternalStore(survey.subscribe, survey.get)
  const review = useMemo(
    () => (site && site.zoom >= forestZoom ? reviewSite(site, reads, roads) : undefined),
    [site, reads, roads],
  )
  const ready =
    review &&
    forestLayers.some((id) => review.results[id].ready) &&
    forestLayers.every((id) => review.results[id].ready || (reads[id]?.error && !reads[id]?.loading))
  const failed = forestLayers.some((id) => reads[id]?.error && !reads[id]?.loading)
  return (
    <>
      <FieldGroup.Section title="Review location">
        {site ? (
          <ListItem
            leading={<RowIcon name={ROW_ICONS.place} />}
            onPress={!review ? () => focus(site.point, forestZoom + 1) : undefined}
            supportingText={
              <Supporting>
                {review
                  ? 'Pan the map or tap a forest feature to move the marker.'
                  : 'Zoom in to read the inventory, harvest history and nearby roads.'}
              </Supporting>
            }
          >
            {review ? coordinate(site.point) : 'Zoom to site'}
          </ListItem>
        ) : (
          <Text>Move the map to choose a site.</Text>
        )}
        {ready && !pin && (
          <ListItem
            testID="forestry-pin"
            leading={<RowIcon name={ROW_ICONS.compare} />}
            supportingText={<Supporting>Keep these results while you explore a second site.</Supporting>}
            onPress={() => survey.update({ pin: review })}
          >
            Pin for comparison
          </ListItem>
        )}
        {pin && (
          <ListItem testID="forestry-clear" onPress={() => survey.update({ pin: undefined })}>
            Clear pinned site
          </ListItem>
        )}
        {failed && <Text>A source could not update. Pan to a new area or reopen this review to try again.</Text>}
      </FieldGroup.Section>
      {review &&
        forestLayers.map((id) => (
          <FieldGroup.Section key={id} title={sectionTitle[id]}>
            {id === 'roads' && (
              <>
                <BareRow inCard>
                  <SegmentedPicker
                    testID="forestry-roads"
                    label="Road type"
                    options={roadTypes}
                    value={roads.type}
                    onChange={(type) => survey.update({ roads: { ...roads, type } })}
                  />
                </BareRow>
                <Switch
                  testID="forestry-retired"
                  label="Include retired tenures"
                  value={roads.retired}
                  onValueChange={(retired) => survey.update({ roads: { ...roads, retired } })}
                />
              </>
            )}
            <Findings id={id} review={review} focus={focus} />
            {pin && (
              <>
                <Supporting>
                  {'Pinned · ' + coordinate(pin.point) + (id === 'roads' ? '\n' + roadSelection(pin.roads) : '')}
                </Supporting>
                <Findings id={id} review={pin} focus={focus} />
              </>
            )}
            {id === 'roads' && (
              <FieldGroup.SectionFooter>
                <Text>{roadWarning + ' Tap a section to locate it.'}</Text>
              </FieldGroup.SectionFooter>
            )}
          </FieldGroup.Section>
        ))}
      <FieldGroup.Section>
        {ready && (
          <ListItem
            testID="forestry-share"
            leading={<RowIcon name={ROW_ICONS.share} />}
            onPress={() =>
              void Share.share({ message: reportText(review, pin) }).catch(() =>
                Alert.alert('Unable to share this review'),
              )
            }
          >
            {pin ? 'Share comparison' : 'Share site review'}
          </ListItem>
        )}
        <ListItem
          testID="forestry-online"
          leading={<RowIcon name={ROW_ICONS.online} />}
          onPress={online}
          supportingText={<Supporting>Landscape modelling, detailed engineering and reports</Supporting>}
        >
          More forestry tools online
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>{'BC Data Catalogue · ' + BC_OPEN_LICENCE + '.'}</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
