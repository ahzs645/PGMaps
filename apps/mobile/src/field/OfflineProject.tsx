import { useState, type Dispatch, type SetStateAction } from 'react'
import { FieldGroup, ListItem, Switch, Text } from '@expo/ui'
import { Alert } from 'react-native'
import { readDocument } from '../native/documents'
import * as Sharing from 'expo-sharing'
import { FileMode } from 'expo-file-system'
import { maxFile, largeFile } from '@/lib/fieldNotes/notebook'
import { readFieldPreview } from '@/lib/fieldNotes/scene'
import {
  openSession,
  inProject,
  mergeForms,
  writeProject,
  withResource,
  contents,
  terrainSummary,
  itemCount,
  type ProjectSession,
  type FieldProject,
} from '@/lib/fieldNotes/project'
import type { MapCamera } from '@/lib/mapApps/links'
import type { AppState } from '../storage/state'
import { checkDeparture, departureScope } from '@/lib/fieldNotes/departure'
import type { FieldIssue } from '../shared/roadDesigner'
import { matchingRecords, missingPhotos, packDestinations } from './exportReview'
import { phoneItems } from '@/maps/outdoors/tripReadiness'
import { readPhone } from '../outdoors/readiness'
import { checkDownloads } from './checkDownloads'
import { selectedSheet } from './sheets'
import { loadImage, writeExport } from '../storage/expoStorage'
import { ScenePreview } from '../widgets/ScenePreview'
import { collectNotes, installNotes, shareNotes } from './exchange'
import { projectParts, projectReader } from '@/lib/fieldNotes/projectMaps'
import { discardProjectMap, stageMap, stagedMapAvailable } from './projectMapFiles'
import { projectCamera } from '@/lib/fieldNotes/projectMaps'
import { ProjectBasemaps, focusMap } from './ProjectBasemaps'
import { Input } from './Fields'
import { entries } from './notes'
export type ProjectProps = {
  tiff: ReturnType<typeof import('./useGeoTiff').useGeoTiff>
  issue?: FieldIssue | null
  state: AppState
  update: (edit: (s: AppState) => AppState) => Promise<void>
  busy: boolean
  run: (work: () => Promise<void>) => Promise<void>
  assets: ProjectSession
  set: Dispatch<SetStateAction<ProjectSession>>
  camera: () => MapCamera | null | undefined
  onLocate: (p: import('@/lib/geo/mapSketch').LngLat) => void
  show: (camera: MapCamera) => void
}
export function OfflineProject(props: ProjectProps) {
  const { state, update, busy, run, assets, set, camera, show, onLocate } = props
  const [open, toggle] = useState(false)
  const [incoming, preview] = useState<FieldProject>()
  const [revision, bump] = useState(0)
  const [picking, showDownloads] = useState(false)
  const [choices, choose] = useState<Record<string, boolean>>({})
  const areas = state.areas ?? []
  const included = (id: string) => choices[id] ?? id === state.activeArea
  const required = areas.filter((area) => included(area.id))
  const polygons = (state.surveys ?? []).filter((s) => s.kind === 'polygon').map((s) => s.points)
  const current = entries(state)
  const scope = inProject(assets)
  const matches = incoming && matchingRecords(incoming.notes, current)
  const selected = Array.from(current.values()).filter((v) =>
    matches ? matches.ids.has(v.note.id) : scope.record(v.note.id),
  )
  const count = selected.length
  const attachments = selected.map(({ note, photo, morePhotos }) => ({
    label: note.title || note.kind + ' ' + note.id,
    files: [...(photo ? [photo] : []), ...(morePhotos ?? []).map((p) => p.photo)],
  }))
  const previewText = [
    itemCount(selected.filter((v) => v.note.kind === 'point').length, 'point'),
    itemCount(selected.filter((v) => v.note.kind === 'line' || v.note.kind === 'track').length, 'path'),
    itemCount(selected.filter((v) => v.note.kind === 'polygon').length, 'area'),
    itemCount(
      attachments.reduce((sum, a) => sum + a.files.length, 0),
      'photo',
    ),
    itemCount(selected.filter((v) => v.note.submission).length, 'completed form'),
  ].join(' · ')
  async function review(departure: boolean) {
    const problems = await missingPhotos(attachments, loadImage)
    if (departure) {
      const activeSheet = assets.maps?.[assets.activeMap ?? -1] ? undefined : selectedSheet(state)
      const downloads = await checkDownloads(required, areas, activeSheet)
      const result = checkDeparture(
        { ...assets, notes: selected.map((v) => v.note), forms },
        assets.required,
        [...packDestinations(props.issue), ...downloads.routes],
        stagedMapAvailable,
        downloads.coverage,
      )
      problems.push(...downloads.problems, ...result.problems)
      for (const item of phoneItems(await readPhone()))
        if (item.state === 'check') problems.push(item.title + ' · ' + item.detail)
      if (state.activeIssueId && !props.issue) problems.push('Reopen the missing active field pack.')
      Alert.alert(
        problems.length ? 'Check before leaving' : 'Project checks passed',
        [
          result.summary,
          props.issue
            ? props.issue.label + ' · ' + itemCount(props.issue.checks.length, 'check')
            : 'No active road pack',
          ...downloads.summary,
          ...problems,
          departureScope,
        ].join('\n'),
      )
      return
    }
    if (problems.length) {
      Alert.alert('Replace missing attachments', problems.join('\n'))
      return
    }
    if (incoming && matches) {
      Alert.alert(
        'Export records for ' + incoming.name + '?',
        [
          previewText,
          'Only matching device records, with their current coordinates, answers and original photos. This leaves the open project unchanged.',
          ...matches.missing.map((label) => 'Missing on device · ' + label),
        ].join('\n'),
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Share GeoJSON',
            onPress: () => void run(() => shareNotes(state, undefined, (id) => matches.ids.has(id))),
          },
        ],
      )
      return
    }
    Alert.alert(
      'Export ' + assets.name + '?',
      [
        previewText,
        itemCount(forms.length, 'template') + ' · ' + itemCount(assets.sheets.length, 'photo view'),
        ...(assets.maps ?? []).map((m) => m.name),
        'Includes original photos, coordinates and every page of attached PDFs. Issued road packs stay separate.',
      ].join('\n'),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', onPress: () => void run(save) },
      ],
    )
  }
  const forms = (state.forms ?? []).filter(scope.template)
  async function load(resource: boolean) {
    await readDocument('project', async (file) => {
      if (!resource) {
        const reader = projectReader(file.size)
        const handle = file.open(FileMode.ReadOnly)
        try {
          let next = reader.next()
          while (!next.done) {
            const { start, end } = next.value
            handle.offset = start
            next = reader.next(await handle.readBytes(end - start))
          }
          preview(next.value)
        } finally {
          handle.close()
        }
        return
      }
      if (file.size > maxFile) throw Error(largeFile)
      const text = await file.text()
      const value = readFieldPreview(text)
      const next = withResource(assets, value)
      if (assets.scene && !('format' in value))
        Alert.alert('Replace terrain?', 'Saved alignments require the original grid.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: () => set(next) },
        ])
      else set(next)
    })
  }
  async function merge(p: FieldProject) {
    const withForms = (s: AppState) => ({ ...s, forms: mergeForms(s.forms ?? [], p.forms) })
    withForms(state)
    let installed = false
    try {
      for (const map of p.maps ?? []) await stageMap(map)
      if (p.notes.length) {
        if (!(await installNotes(p.notes, state, update, withForms))) return
      } else if (p.forms.length) await update(withForms)
      set(openSession(p, current.keys(), state.forms ?? []))
      installed = true
      for (const map of assets.maps ?? []) discardProjectMap(map)
    } finally {
      if (!installed) for (const map of p.maps ?? []) discardProjectMap(map)
    }
    bump((v) => v + 1)
    preview(undefined)
    const active = p.maps?.[p.activeMap ?? -1]
    const view = projectCamera(p)
    if (view) show(view)
    else if (active) show(focusMap(active))
  }
  async function save() {
    if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable.')
    const project = {
      ...assets,
      forms,
      notes: await collectNotes(state, undefined, scope.record),
      camera: camera() ?? undefined,
    }
    const zip = !!project.maps?.length
    const data = zip ? projectParts(project) : writeProject(project)
    const uri = await writeExport('Field-project-' + Date.now() + (zip ? '.pgmaps.zip' : '.pgmaps.json'), data)
    await Sharing.shareAsync(uri, {
      mimeType: zip ? 'application/zip' : 'application/json',
      UTI: zip ? 'public.zip-archive' : 'public.json',
      dialogTitle: 'Save or share project',
    })
  }
  function remove(name: string, apply: () => void) {
    Alert.alert('Remove ' + name + '?', 'This changes the current project. Files already saved stay unchanged.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: apply },
    ])
  }
  return (
    <FieldGroup.Section>
      <ListItem testID="project-files" onPress={() => toggle(!open)}>
        {open ? 'Hide project files' : 'Offline project'}
      </ListItem>
      {open ? (
        <>
          {!incoming && (
            <Input
              label="Project name"
              key={'project-' + revision}
              max={100}
              initial={assets.name}
              change={(name) => set((p) => ({ ...p, name }))}
            />
          )}
          {!incoming && (
            <Text>
              {[
                itemCount(count, 'record'),
                itemCount(forms.length, 'template'),
                itemCount(assets.sheets.length, 'photo view'),
                itemCount(assets.maps?.length ?? 0, 'offline map'),
                terrainSummary(assets),
              ].join(' · ')}
            </Text>
          )}
          {!incoming && <Text>{previewText}</Text>}
          {assets.outside && !incoming ? (
            <ListItem onPress={() => set((p) => ({ ...p, includeAll: !p.includeAll }))}>
              {assets.includeAll ? 'Use project and new records only' : 'Include other device records and forms'}
            </ListItem>
          ) : null}
          {incoming ? (
            <>
              <Text>
                {incoming.name +
                  ' · ' +
                  contents(incoming) +
                  '. Merge notes and templates and switch to these project files? Other records stay here.'}
              </Text>
              {incoming.notes.length && matches ? (
                <>
                  <Text>
                    {'Matching device records · ' + previewText + ' · ' + matches.missing.length + ' missing'}
                  </Text>
                  {count ? (
                    <ListItem testID="export-matching" onPress={busy ? undefined : () => void run(() => review(false))}>
                      Preview matching GeoJSON without merging…
                    </ListItem>
                  ) : null}
                </>
              ) : null}
              <ListItem testID="merge-project" onPress={busy ? undefined : () => void run(() => merge(incoming))}>
                Merge project
              </ListItem>
              <ListItem onPress={() => preview(undefined)}>Cancel</ListItem>
            </>
          ) : (
            <>
              <ListItem testID="open-project" onPress={busy ? undefined : () => void run(() => load(false))}>
                Open project…
              </ListItem>
              <Text>Choose a project file to merge it or export just its matching records from this device.</Text>
              <ListItem onPress={busy ? undefined : () => void run(() => load(true))}>
                Add terrain or photo layers…
              </ListItem>
              <ProjectBasemaps {...props} />
              {assets.scene ? (
                <>
                  <ScenePreview
                    resource={assets.scene}
                    polygons={polygons}
                    title="View project terrain"
                    onLocate={onLocate}
                  />
                  <ListItem onPress={() => remove('terrain', () => set({ ...assets, scene: undefined }))}>
                    Remove terrain
                  </ListItem>
                </>
              ) : null}
              {assets.sheets.map((s, i) => (
                <ScenePreview
                  key={'view-' + i}
                  resource={s}
                  polygons={polygons}
                  title={'Photo view ' + (i + 1)}
                  onUpdate={(edits) =>
                    set((p) => ({ ...p, sheets: p.sheets.map((sheet, j) => (j === i ? { ...sheet, edits } : sheet)) }))
                  }
                />
              ))}
              {assets.sheets.map((s, i) => (
                <ListItem
                  key={'remove-' + i}
                  onPress={() =>
                    remove('photo view ' + (i + 1), () =>
                      set({ ...assets, sheets: assets.sheets.filter((v) => v !== s) }),
                    )
                  }
                >
                  {'Remove photo view ' + (i + 1)}
                </ListItem>
              ))}
              <Text>
                Save a copy before quitting. Projects with maps include the attached streets and sheets in a ZIP up to
                256 MiB.
              </Text>
              {areas.length ? (
                <>
                  <ListItem onPress={() => showDownloads(!picking)}>
                    {'Required downloads · ' + required.length + ' of ' + areas.length}
                  </ListItem>
                  {picking ? (
                    <>
                      <Text>
                        Choose saved areas for this check. Their data and layers stay on this device. Attach streets
                        separately for export.
                      </Text>
                      {areas.map((area) => (
                        <Switch
                          key={area.id}
                          label={[area.name, ...(area.pack?.sources ?? [])].join(' · ')}
                          value={included(area.id)}
                          onValueChange={(value) => choose((old) => ({ ...old, [area.id]: value }))}
                        />
                      ))}
                    </>
                  ) : null}
                </>
              ) : null}
              <ListItem testID="check-departure" onPress={busy ? undefined : () => void run(() => review(true))}>
                Check offline readiness
              </ListItem>
              <ListItem testID="save-project" onPress={busy ? undefined : () => void run(() => review(false))}>
                Preview and save project…
              </ListItem>
            </>
          )}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
