import { useState } from 'react'
import { Alert } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import * as Sharing from 'expo-sharing'
import { itemLabel } from '@/lib/library/model'
import { addItemsToPlan, planItems } from '@/maps/outdoors/planLibrary'
import { PLAN_STAGES, planStage, stageFor, type PlanStage } from '@/maps/outdoors/planStages'
import {
  ACTIVITY_LABELS,
  PLAN_ACTIVITIES,
  createEmptyPlan,
  parseOutdoorsPlanFile,
  planFileName,
  planToGeoJson,
  serializeOutdoorsPlan,
  type OutdoorsPlan,
} from '@/maps/outdoors/planModel'
import { Input } from '../field/Fields'
import { Menu } from '../components/native/Menu'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { privatePlan } from '@/maps/outdoors/planPrivacy'
import { describeLeftOut } from '@/lib/share/privacy'
import { SharePrivacySection, useSharePrivacy } from '../library/SharePrivacy'
import { useLibrary } from '../library/useLibrary'
import type { LibraryMapData } from '../library/mapData'
import { readDocument } from '../native/documents'
import { writeExport } from '../storage/expoStorage'
import type { Area } from '../offline/area'
import { BeforeYouGoSection } from './BeforeYouGo'
import { CampCheckSection } from './CampCheck'
import { categories, changeEntry, checkedTrip, placeAtCentre, tripDrawing, type Category } from './trip'

interface TripProps {
  initial?: OutdoorsPlan
  initialStage?: PlanStage
  centre?: { lat: number; lng: number }
  areas: readonly Area[]
  save(plan: OutdoorsPlan, drawing: LibraryMapData, stage?: PlanStage): Promise<void>
  close(): void
}

export function TripSheet({ initial, initialStage, centre, areas, save, close }: TripProps) {
  const [start] = useState(() => initial ?? createEmptyPlan())
  const [plan, setPlan] = useState(start)
  const [stage, setStage] = useState(initialStage)
  const step = planStage(stage)
  const [revision, reset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [editing, edit] = useState<{ group: Category; index: number }>()
  const [browse, setBrowse] = useState(false)
  const [filter, search] = useState('')
  const { store, records, error } = useLibrary(browse)
  const { privacy } = useSharePrivacy()
  const dirty = plan !== start
  const change = (patch: Partial<OutdoorsPlan>) => setPlan((current) => ({ ...current, ...patch }))
  const size = plan.waypoints.length + plan.routes.length + plan.areas.length
  // Preserve full-plan indices when editing a filtered row.
  const rows = (Object.keys(categories) as Category[]).flatMap((group) =>
    plan[group].flatMap((item, index) => (!stage || stageFor[item.kind] === stage ? [{ group, item, index }] : [])),
  )
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await task()
    } catch (e) {
      Alert.alert('Outdoors planner', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function replace(next: OutdoorsPlan, description: string) {
    const apply = () => {
      setPlan(next)
      setStage(undefined)
      reset((r) => r + 1)
      edit(undefined)
    }
    if (!initial && !dirty) return apply()
    Alert.alert('Replace the open plan?', description + ' The saved plan changes only when you tap Save.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: apply },
    ])
  }
  async function importTrip() {
    const file = await readDocument('notes', async (file) => {
      if (file.size > 8 * 1024 * 1024) throw Error('Choose a file up to 8 MB.')
      const read = parseOutdoorsPlanFile(await file.text())
      if (!read) throw Error('Choose a PGMaps plan or GeoJSON with trip features.')
      return read
    })
    if (file)
      replace(
        file.plan,
        (file.plan.name || 'Imported trip') + (file.skippedCount ? ' · ' + file.skippedCount + ' skipped.' : '.'),
      )
  }
  async function share(geo: boolean) {
    const { plan: trip, left } = privatePlan(checkedTrip(plan), privacy)
    if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
    const uri = await writeExport(
      planFileName(trip, geo ? 'geojson' : 'plan.json'),
      geo ? JSON.stringify(planToGeoJson(trip)) : serializeOutdoorsPlan(trip),
    )
    await Sharing.shareAsync(uri, {
      mimeType: geo ? 'application/geo+json' : 'application/json',
      UTI: 'public.json',
      dialogTitle: 'Share trip',
    })
    const leftOut = describeLeftOut(left)
    if (leftOut) Alert.alert('Private copy shared', leftOut)
  }
  function done() {
    if (busy) return
    if (editing) {
      const item = plan[editing.group][editing.index]
      if (stage && item) setStage(stageFor[item.kind])
      return edit(undefined)
    }
    if (browse) {
      setBrowse(false)
      search('')
      return
    }
    if (!dirty) return close()
    Alert.alert('Discard trip edits?', 'The saved plan will stay on this device.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: close },
    ])
  }
  const entry = editing && plan[editing.group][editing.index]
  const matching =
    records?.items.filter(
      (item) => item.geometry && itemLabel(item).toLowerCase().includes(filter.trim().toLowerCase()),
    ) ?? []
  const labels = editing ? Object.entries(categories[editing.group]) : []
  return (
    <Sheet
      full
      visible
      locked={busy || dirty || !!editing || browse}
      onClose={done}
      title={editing ? 'Trip feature' : browse ? 'Add from library' : 'Outdoors planner'}
      action={{
        label: editing || browse ? 'Done' : 'Save',
        disabled: busy,
        onPress:
          editing || browse
            ? done
            : () =>
                void run(async () => {
                  const trip = checkedTrip(plan)
                  await save(trip, tripDrawing(trip, stage), stage)
                }),
      }}
    >
      {editing && entry ? (
        <FieldGroup.Section title={entry.kind}>
          <Input
            label="Feature name"
            max={120}
            initial={entry.name}
            change={(name) => setPlan((p) => changeEntry(p, editing.group, editing.index, { name }))}
          />
          <Menu
            title="Kind"
            options={labels.map(([, label]) => label)}
            value={labels.findIndex(([kind]) => kind === entry.kind)}
            onChange={(i) =>
              setPlan((p) => changeEntry(p, editing.group, editing.index, { kind: labels[i][0] as typeof entry.kind }))
            }
          />
          <Input
            label="Feature notes"
            max={2000}
            lines={3}
            initial={entry.notes ?? ''}
            change={(notes) => setPlan((p) => changeEntry(p, editing.group, editing.index, { notes }))}
          />
          <ListItem
            onPress={() => {
              setPlan((p) => changeEntry(p, editing.group, editing.index, null))
              edit(undefined)
            }}
          >
            Remove from trip
          </ListItem>
        </FieldGroup.Section>
      ) : browse ? (
        <FieldGroup.Section title="Saved places, routes and areas">
          <Input label="Find a library item" initial={filter} change={search} />
          {error ? (
            <Text>{error}</Text>
          ) : !records ? (
            <Text>Reading library…</Text>
          ) : !matching.length ? (
            <Text>No matching places. Save drawings to the library from Notes.</Text>
          ) : null}
          {matching.slice(0, 50).map((item) => (
            <ListItem
              key={item.id}
              supportingText={<Supporting>{item.kind}</Supporting>}
              onPress={() => {
                const result = addItemsToPlan(plan, [item])
                if (!result.added)
                  return Alert.alert('Could not add this feature', 'Check for duplicates and the plan limits.')
                setPlan(result.plan)
                if (stage) {
                  const group = (Object.keys(categories) as Category[]).find(
                    (g) => result.plan[g].length > plan[g].length,
                  )
                  const added = group && result.plan[group].at(-1)
                  if (added) setStage(stageFor[added.kind])
                }
                done()
              }}
            >
              {itemLabel(item)}
            </ListItem>
          ))}
          {matching.length > 50 && <Text>Search to narrow the first 50 results.</Text>}
        </FieldGroup.Section>
      ) : (
        <FieldGroup.Section key={revision} title="Trip">
          <Input label="Trip name" max={120} initial={plan.name} change={(name) => change({ name })} />
          <Menu
            title="Activity"
            options={PLAN_ACTIVITIES.map((a) => ACTIVITY_LABELS[a])}
            value={PLAN_ACTIVITIES.indexOf(plan.activity)}
            onChange={(i) => change({ activity: PLAN_ACTIVITIES[i] })}
          />
          <Input label="Species" max={120} initial={plan.species} change={(species) => change({ species })} />
          <Input
            label="Start (YYYY-MM-DD)"
            max={10}
            initial={plan.startDate}
            change={(startDate) => change({ startDate })}
          />
          <Input label="End (YYYY-MM-DD)" max={10} initial={plan.endDate} change={(endDate) => change({ endDate })} />
          <Input
            label="Management units, e.g. 7-42, 7-43"
            initial={plan.wmus.map((u) => u.id).join(', ')}
            change={(text) =>
              change({
                wmus: text
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .map((id) => plan.wmus.find((w) => w.id === id) ?? { id }),
              })
            }
          />
          <Input label="Trip notes" lines={3} max={2000} initial={plan.notes} change={(notes) => change({ notes })} />
        </FieldGroup.Section>
      )}
      {entry && entry.kind === 'camp' && 'lng' in entry ? <CampCheckSection lng={entry.lng} lat={entry.lat} /> : null}
      {!editing && !browse && (
        <>
          <FieldGroup.Section title={'On the map · ' + (stage ? rows.length + ' of ' : '') + size}>
            <Menu
              title="Planning step"
              testID="trip-stage"
              options={['All features', ...PLAN_STAGES.map((s) => s.shortLabel)]}
              value={1 + PLAN_STAGES.findIndex((s) => s.id === stage)}
              onChange={(i) => setStage(PLAN_STAGES[i - 1]?.id)}
            />
            {step ? <Text>{step.description}</Text> : null}
            {centre && stage !== 'eligibility' && (
              <ListItem
                testID="trip-place"
                onPress={() =>
                  void run(async () => {
                    const next = placeAtCentre(plan, centre, stage)
                    setPlan(next)
                    edit({ group: 'waypoints', index: next.waypoints.length - 1 })
                  })
                }
              >
                Add waypoint at map centre
              </ListItem>
            )}
            <ListItem onPress={() => setBrowse(true)}>Add from library</ListItem>
            {rows.map(({ group, item, index }) => (
              <ListItem
                key={group + index}
                supportingText={
                  <Supporting>
                    {Object.entries(categories[group]).find(([id]) => id === item.kind)?.[1] ?? item.kind}
                  </Supporting>
                }
                onPress={() => edit({ group, index })}
              >
                {item.name || 'Unnamed'}
              </ListItem>
            ))}
            <FieldGroup.SectionFooter>
              <Text>
                {stage
                  ? 'Save shows this step on the map. Your trip and exports keep all features. Check boundaries and access against official sources.'
                  : 'Save keeps this trip on your device and shows its features on the map. Add routes and areas from saved library drawings.'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <BeforeYouGoSection plan={plan} areas={areas} />
          <FieldGroup.Section title="Trip files">
            <ListItem onPress={() => void run(importTrip)}>Import plan or GeoJSON</ListItem>
            <ListItem onPress={() => void run(() => share(false))}>Share plan for PGMaps</ListItem>
            <ListItem onPress={() => void run(() => share(true))}>Share GeoJSON</ListItem>
            {size > 0 && (
              <ListItem
                onPress={() =>
                  void run(async () => {
                    const saved = await store.save(planItems(checkedTrip(plan)))
                    Alert.alert('Saved to library', saved.length + ' trip features.')
                  })
                }
              >
                Save features to library
              </ListItem>
            )}
            <ListItem onPress={() => replace(createEmptyPlan(), 'Start a new trip.')}>New trip</ListItem>
          </FieldGroup.Section>
          <SharePrivacySection id="trip" lines="routes" />
        </>
      )}
    </Sheet>
  )
}
