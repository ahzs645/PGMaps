import { useState, type Dispatch, type SetStateAction } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { File, FileMode, Paths } from 'expo-file-system'
import { maxFile, largeFile } from '@/lib/fieldNotes/notebook'
import { readFieldPreview } from '@/lib/fieldNotes/scene'
import {
  openSession,
  inProject,
  mergeForms,
  writeProject,
  withResource,
  contents,
  type ProjectSession,
  type FieldProject,
} from '@/lib/fieldNotes/project'
import type { MapCamera } from '@/lib/mapApps/links'
import type { AppState } from '../storage/state'
import { writeExport } from '../storage/expoStorage'
import { ScenePreview } from '../widgets/ScenePreview'
import { collectNotes, installNotes } from './exchange'
import { projectParts, projectReader } from '@/lib/fieldNotes/projectMaps'
import { discardProjectMap, stageMap } from './projectMapFiles'
import { ProjectBasemaps, focusMap } from './ProjectBasemaps'
import { Input } from './Fields'
import { entries } from './notes'
export type ProjectProps = {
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
  const polygons = (state.surveys ?? []).filter((s) => s.kind === 'polygon').map((s) => s.points)
  const current = entries(state)
  const scope = inProject(assets)
  const count = Array.from(current.keys()).filter(scope.record).length
  const forms = (state.forms ?? []).filter(scope.template)
  async function load(resource: boolean) {
    const f = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
    if (f.canceled) return
    const file = new File(f.assets[0].uri)
    try {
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
    } finally {
      if (file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/DocumentPicker/') && file.exists) file.delete()
    }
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
    if (p.camera) show(p.camera)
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
          <Input
            label="Project name"
            key={'project-' + revision}
            max={100}
            initial={assets.name}
            change={(name) => set((p) => ({ ...p, name }))}
          />
          <Text>
            {count +
              ' records · ' +
              forms.length +
              ' templates · ' +
              assets.sheets.length +
              ' photo views · ' +
              (assets.maps?.length ?? 0) +
              ' offline maps · ' +
              (assets.scene ? 'offline terrain' : 'no terrain')}
          </Text>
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
              <ListItem
                testID="save-project"
                onPress={
                  busy
                    ? undefined
                    : () =>
                        Alert.alert(
                          'Export project?',
                          'Includes ' +
                            count +
                            ' field records with original photos and coordinates, ' +
                            forms.length +
                            ' templates and ' +
                            (assets.maps?.length ?? 0) +
                            ' offline maps. Attached PDF files include all pages.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Continue', onPress: () => void run(save) },
                          ],
                        )
                }
              >
                Save project…
              </ListItem>
            </>
          )}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
