import { useState, useSyncExternalStore } from 'react'
import { Alert } from 'react-native'
import { FieldGroup, ListItem, Slider, Text } from '@expo/ui'
import { randomUUID } from 'expo-crypto'
import * as Sharing from 'expo-sharing'
import { appendSketchPoint, removeSketchVertex, type LngLat } from '@/lib/geo/mapSketch'
import { blockFacts } from '@/lib/forestry/blockSheet/blockFacts'
import { blockFile, blockFiles, entryOf, periodYears } from '@/pages/block-planning/fieldPlan'
import { exportBasename, exportFileType } from '@/pages/dev-forestry-roads/exportFiles'
import { fieldPackKml } from '@/pages/dev-forestry-roads/fieldReview'
import { formatStationLabel } from '@/pages/dev-forestry-roads/roadStationing'
import { FIELD_CHECK_KINDS, issuedPositionAt, type FieldCheckKind } from '../shared/roadDesigner'
import { writeExport } from '../storage/expoStorage'
import { Input } from '../field/Fields'
import { Menu, OptionalMenu } from '../components/native/Menu'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { coordinate, distance, type ForestSurvey, type PlanningContext } from './siteReview'
import {
  addCheck,
  blockFromBoundary,
  cutSummary,
  defer,
  issueDraft,
  newDraft,
  newRoad,
  pegRoad,
  roadProject,
  scheduleCut,
  type Draft,
} from './design'

type Props = { survey: ForestSurvey; planning: PlanningContext; focus: (point: LngLat, zoom: number) => void }
type Editor = { draft: Draft; change: (patch: Partial<Draft>) => void; focus: Props['focus'] }

async function attempt(action: () => void | Promise<void>) {
  try {
    await action()
  } catch (error) {
    Alert.alert('Forestry tools', error instanceof Error ? error.message : 'Unable to finish that step.')
  }
}

async function share(name: string, content: string, mimeType: string, UTI = 'public.json') {
  if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
  const uri = await writeExport(name, content)
  await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle: 'Share ' + name })
}

export default function PlanControls({ survey, planning, focus }: Props) {
  const { site, tab, draft: active } = useSyncExternalStore(survey.subscribe, survey.get)
  const [empty] = useState(() => newDraft(randomUUID(), new Date().getFullYear()))
  const draft = active ?? empty
  const change = (patch: Partial<Draft>) => survey.update({ draft: { ...(survey.get().draft ?? empty), ...patch } })
  const blocks = tab === 'blocks'
  const points = blocks ? draft.boundary : draft.road.alignment.points.map((p) => p.coordinate)
  const pointName = blocks ? 'corner' : 'peg'
  const locked = !blocks && !!draft.road.checks.length
  const place = (next: LngLat[]) => change(blocks ? { boundary: next } : { road: pegRoad(draft.road, next) })
  const sketches = planning.sketches.filter((s) => (s.kind === 'polygon') === blocks)
  const editor = { draft, change, focus }
  return (
    <>
      <FieldGroup.Section
        title={
          (blocks ? 'Block boundary' : 'Horizontal alignment') +
          ' · ' +
          points.length +
          ' ' +
          pointName +
          (points.length === 1 ? '' : 's')
        }
      >
        {locked ? (
          <Text>Issue the field pack or clear its checks before moving pegs.</Text>
        ) : (
          <>
            {site ? (
              <ListItem
                testID="forestry-place"
                leading={<RowIcon name={ROW_ICONS.add} />}
                supportingText={<Supporting>{'Pan to position the marker · ' + coordinate(site.point)}</Supporting>}
                onPress={() =>
                  void attempt(() => {
                    const next = appendSketchPoint(points, site.point)
                    if (next === points) throw Error('Move the marker to the next ' + pointName + '.')
                    place(next)
                  })
                }
              >
                {'Add ' + pointName}
              </ListItem>
            ) : (
              <Text>Move the map to choose a location.</Text>
            )}
            {site && site.zoom < 14 && <ListItem onPress={() => focus(site.point, 15)}>Zoom to marker</ListItem>}
            {points.length ? (
              <ListItem onPress={() => void attempt(() => place(removeSketchVertex(points)))}>
                {'Remove last ' + pointName}
              </ListItem>
            ) : sketches.length ? (
              <OptionalMenu
                title="From a saved drawing"
                placeholder={blocks ? 'Use a saved area' : 'Use a saved line or track'}
                options={sketches.map((s, i) => ({
                  value: String(i),
                  label: s.title || s.kind + ' · ' + s.at.slice(0, 10),
                }))}
                onChange={(key) => {
                  if (key)
                    void attempt(() => {
                      const s = sketches[Number(key)]
                      place(s.points)
                      focus(s.points[0], 15)
                    })
                }}
              />
            ) : null}
          </>
        )}
      </FieldGroup.Section>
      {blocks ? <Blocks {...editor} /> : <Road {...editor} planning={planning} />}
      <FieldGroup.Section>
        <FieldGroup.SectionFooter>
          <Text>Drafts stay here while Field is open. Share a file to keep your work.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}

function Blocks({ draft: { plan, prior, boundary }, change, focus }: Editor) {
  const [name, setName] = useState('')
  const years = periodYears(plan.area.startYear)
  const [through, setThrough] = useState(years[0])
  const edit = (next: Draft['plan'], finish = false) =>
    change({ plan: next, prior: [...prior, plan].slice(-20), ...(finish ? { boundary: [] } : {}) })
  function exportPlan(kind: keyof typeof blockFiles) {
    const info = blockFiles[kind]
    return share(info.fileName, blockFile(plan, kind), info.type.mime)
  }
  return (
    <>
      {boundary.length >= 3 && (
        <FieldGroup.Section title="Proposed block">
          <Input
            id="forestry-block-name"
            label={'Block ' + (plan.blocks.length + 1)}
            initial={name}
            max={120}
            change={setName}
          />
          <ListItem
            testID="forestry-finish-block"
            onPress={() =>
              void attempt(() => {
                edit(blockFromBoundary(plan, boundary, name), true)
                setName('')
              })
            }
          >
            Finish block
          </ListItem>
        </FieldGroup.Section>
      )}
      {plan.blocks.map((block) => {
        const { areaHa, centroid, mapsheet } = blockFacts(block.shapes[0].geometry)
        const { year } = entryOf(plan, plan.reviewSchedule, block.id)
        return (
          <FieldGroup.Section key={block.id} title={block.name}>
            <ListItem leading={<RowIcon name={ROW_ICONS.place} />} onPress={() => focus(centroid, 15)}>
              {areaHa.toFixed(2) + ' ha gross' + (mapsheet ? ' · ' + mapsheet : '')}
            </ListItem>
            <Menu
              title={'Harvest year for ' + block.name}
              options={['No harvest', ...years.map((y) => 'Harvest in ' + y)]}
              value={year === null ? 0 : 1 + years.indexOf(year)}
              onChange={(i) => edit(scheduleCut(plan, block.id, years[i - 1] ?? null))}
            />
          </FieldGroup.Section>
        )
      })}
      {!!plan.blocks.length && (
        <FieldGroup.Section title="Compare schedules">
          <Menu
            title="Through year"
            options={years.map((y) => 'Through ' + y)}
            value={years.indexOf(through)}
            onChange={(i) => setThrough(years[i])}
          />
          {plan.schedules.map((s) => {
            const { count, grossHa } = cutSummary(plan, s.id, through)
            return (
              <ListItem
                key={s.id}
                supportingText={
                  <Supporting>
                    {count + ' of ' + plan.blocks.length + ' blocks · ' + grossHa.toFixed(2) + ' ha'}
                  </Supporting>
                }
              >
                {s.name}
              </ListItem>
            )
          })}
          {[5, 10]
            .filter((y) => !plan.schedules.some((s) => s.follows?.years === y))
            .map((y) => (
              <ListItem key={y} leading={<RowIcon name={ROW_ICONS.compare} />} onPress={() => edit(defer(plan, y))}>
                {'Compare a ' + y + '-year delay'}
              </ListItem>
            ))}
          <FieldGroup.SectionFooter>
            <Text>
              Gross BC Albers areas include overlaps. These scenarios exclude past harvests, retention and legal review.
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      )}
      {!!prior.length && (
        <FieldGroup.Section>
          <ListItem onPress={() => change({ plan: prior[prior.length - 1], prior: prior.slice(0, -1) })}>
            Undo last plan change
          </ListItem>
        </FieldGroup.Section>
      )}
      {!!plan.blocks.length && (
        <FieldGroup.Section title="Finished blocks">
          <ListItem onPress={() => void attempt(() => exportPlan('plan'))} leading={<RowIcon name={ROW_ICONS.share} />}>
            Share editable block plan
          </ListItem>
          <ListItem onPress={() => void attempt(() => exportPlan('geojson'))}>Share blocks as GeoJSON</ListItem>
        </FieldGroup.Section>
      )}
    </>
  )
}

const radii = [25, 40, 60, 100]
const kinds = Object.keys(FIELD_CHECK_KINDS) as FieldCheckKind[]
function Road({ draft: { road }, change, focus, planning }: Editor & { planning: PlanningContext }) {
  const { alignment, centre, checks, issues, curves } = road
  const [kind, pick] = useState<FieldCheckKind>('other')
  const [percent, move] = useState(50)
  const [saving, setSaving] = useState(false)
  const chainage = ((centre?.length ?? 0) * percent) / 100
  const station = (m: number) => formatStationLabel(m, alignment.stationing)
  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      const made = issueDraft(road, planning.issues, new Date(), randomUUID)
      await planning.keep(made.issue.label, made.kml)
      change({ road: made.road })
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <FieldGroup.Section title="Curve radius">
        <Menu
          key={road.minRadius}
          title="Curve radius"
          value={radii.indexOf(road.minRadius)}
          options={radii.map((r) => r + ' m')}
          onChange={(i) =>
            void attempt(() =>
              change({
                road: pegRoad(
                  road,
                  alignment.points.map((p) => p.coordinate),
                  radii[i],
                ),
              }),
            )
          }
        />
        {centre && <Text>{distance(centre.length) + ' fitted length · ' + curves.length + ' curves'}</Text>}
        {curves.map((c) => (
          <Supporting key={c.pointId}>
            {station(c.start) + ' – ' + station(c.end) + ' · ' + c.direction + ' · ' + c.radius + ' m radius'}
          </Supporting>
        ))}
        <FieldGroup.SectionFooter>
          <Text>Preliminary horizontal geometry only. No ground, grade, crossing or construction review.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {centre && (
        <>
          <FieldGroup.Section title="Road name">
            <Input
              key={alignment.id}
              label="Road name"
              initial={alignment.name}
              change={(v) => change({ road: { ...road, alignment: { ...alignment, name: v.trim() || 'Field road' } } })}
              max={120}
            />
          </FieldGroup.Section>
          {saving ? (
            <Text>Saving field pack…</Text>
          ) : (
            <FieldGroup.Section title="Field checks">
              <Menu
                title="Check type"
                options={kinds.map((k) => FIELD_CHECK_KINDS[k].label)}
                value={kinds.indexOf(kind)}
                onChange={(i) => pick(kinds[i])}
              />
              <Supporting>{FIELD_CHECK_KINDS[kind].question}</Supporting>
              <ListItem
                leading={<RowIcon name={ROW_ICONS.place} />}
                onPress={() =>
                  focus(issuedPositionAt({ centreline: centre.line, chainages: centre.chainages }, chainage), 16)
                }
              >
                {'Show station ' + station(chainage)}
              </ListItem>
              <Slider min={0} max={100} step={1} value={percent} onValueChange={move} />
              <ListItem
                leading={<RowIcon name={ROW_ICONS.add} />}
                onPress={() => void attempt(() => change({ road: addCheck(road, { kind, chainage }) }))}
              >
                Add field check
              </ListItem>
              {checks.map((c, i) => (
                <ListItem
                  key={i}
                  supportingText={<Supporting>Tap to remove</Supporting>}
                  onPress={() => change({ road: { ...road, checks: checks.filter((_, j) => j !== i) } })}
                >
                  {station(c.chainage) + ' · ' + FIELD_CHECK_KINDS[c.kind].label}
                </ListItem>
              ))}
              {!!checks.length && (
                <ListItem
                  testID="forestry-issue"
                  onPress={() => void attempt(save)}
                  supportingText={
                    <Supporting>Keep a fixed copy of this road and checks on this device for observations.</Supporting>
                  }
                >
                  Issue and save field pack
                </ListItem>
              )}
            </FieldGroup.Section>
          )}
          <FieldGroup.Section title="Road designer">
            {issues.map((issue) => (
              <ListItem
                key={issue.id}
                onPress={() =>
                  void attempt(() =>
                    share(
                      issue.label + '.kml',
                      fieldPackKml(issue),
                      'application/vnd.google-earth.kml+xml',
                      'com.google.earth.kml',
                    ),
                  )
                }
              >
                {'Share ' + issue.label + ' field pack'}
              </ListItem>
            ))}
            {!checks.length && (
              <ListItem
                leading={<RowIcon name={ROW_ICONS.share} />}
                onPress={() =>
                  void attempt(() => {
                    const file = exportFileType('project', exportBasename(alignment.name))
                    return share(file.name, JSON.stringify(roadProject(road), null, 2), file.mime)
                  })
                }
              >
                Share editable road project
              </ListItem>
            )}
            <FieldGroup.SectionFooter>
              <Text>
                {checks.length
                  ? 'Issue or remove pending checks to export the project.'
                  : 'Open the project in the web designer to load regional terrain and match observations to issued checks.'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </>
      )}
      {!!alignment.points.length && !saving && (
        <FieldGroup.Section>
          <ListItem
            onPress={() =>
              Alert.alert(
                'Start a new road?',
                'Share the current project first to keep it. Already saved field packs stay on this device.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Start new', style: 'destructive', onPress: () => change({ road: newRoad(randomUUID()) }) },
                ],
              )
            }
          >
            Start a new road
          </ListItem>
        </FieldGroup.Section>
      )}
    </>
  )
}
