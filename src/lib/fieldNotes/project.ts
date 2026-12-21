/** One local file. No remote assets or file paths are followed when reopening a project. */
import type { ProjectMap } from './projectMaps'
import { formKey, addForm, type FieldForm } from './forms'
import { maxFile, readNotes, serializeNotes, type FieldNote } from './notebook'
import { readScene, type Scene } from './scene'
import { readPhotoSheet, type PhotoSheet } from './photoSheet'
import { validCamera, type MapCamera } from '../mapApps/links'

export const mapLabel = (m: ProjectMap) => m.name + (m.kind === 'pdf' ? ' · page ' + m.registration.page : '')
export function inventory(p: FieldProject) {
  return [
    ...(p.maps ?? []).map((m) => ({ key: 'map:' + mapLabel(m), label: mapLabel(m) })),
    ...p.notes.map((n) => ({ key: n.kind + ':' + n.id, label: n.title || n.kind + ' ' + n.id })),
    ...p.forms.map((f) => ({ key: 'form:' + formKey(f), label: f.title + ' v' + f.version })),
    ...p.sheets.map((_, i) => ({ key: 'view:' + i, label: 'Photo view ' + (i + 1) })),
    ...(p.scene ? [{ key: 'terrain', label: 'Terrain' }] : []),
  ]
}

export type ProjectAssets = {
  maps?: ProjectMap[]
  activeMap?: number
  name: string
  scene?: Scene
  sheets: PhotoSheet[]
}
export type FieldProject = ProjectAssets & { notes: FieldNote[]; forms: FieldForm[]; camera?: MapCamera }
/** Local exclusions never go in the file. New records join the current project. */
export type ProjectSession = ProjectAssets & {
  outside?: { ids: Set<string>; templates: Set<string> }
  includeAll?: boolean
  required?: ReturnType<typeof inventory>
}
export function openSession(project: FieldProject, ids: Iterable<string>, forms: FieldForm[]): ProjectSession {
  const { name, scene, sheets } = project
  const outside = { ids: new Set(ids), templates: new Set(forms.map(formKey)) }
  for (const n of project.notes) outside.ids.delete(n.id)
  for (const f of project.forms) outside.templates.delete(formKey(f))
  return {
    name,
    scene,
    sheets,
    required: inventory(project),
    maps: project.maps,
    activeMap: project.activeMap,
    outside: outside.ids.size || outside.templates.size ? outside : undefined,
  }
}
export function inProject(session: ProjectSession) {
  const outside = session.includeAll ? undefined : session.outside
  return {
    record: (id: string) => !outside?.ids.has(id),
    template: (form: FieldForm) => !outside?.templates.has(formKey(form)),
  }
}
export const newAssets = (): ProjectSession => ({ name: 'Field project', sheets: [] })
const format = 'pgmaps-field-project'
const invalid = 'Choose a PGMaps Field project v1.'
function bounded(text: string) {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 128) bytes++
    else if (code < 2048) bytes += 2
    else if (code >= 0xd800 && code < 0xdc00 && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) < 0xe000) {
      bytes += 4
      i++
    } else bytes += 3
    if (bytes > maxFile) throw Error('A project can hold up to 32 MB. Remove photos or use a smaller grid.')
  }
  return text
}
export function mergeForms(current: FieldForm[], incoming: FieldForm[]) {
  if (!Array.isArray(incoming) || incoming.length > 100) throw Error('Expected up to 100 form templates.')
  return incoming.reduce(addForm, current)
}
export function readProject(text: string, bundled = false): FieldProject {
  const p = JSON.parse(bounded(text))
  if (
    !p ||
    p.format !== format ||
    p.version !== 1 ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    p.name.length > 100 ||
    !Array.isArray(p.sheets) ||
    p.sheets.length > 8 ||
    (p.camera !== undefined && (!p.camera || !validCamera(p.camera)))
  )
    throw Error(invalid)
  const forms = mergeForms([], p.forms)
  const notes = p.notes === null ? [] : readNotes(JSON.stringify(p.notes))
  const scene = p.scene == null ? undefined : readScene(JSON.stringify(p.scene))
  const sheets = p.sheets.map(readPhotoSheet)
  const camera = p.camera && { lng: p.camera.lng, lat: p.camera.lat, z: p.camera.z }
  if (!bundled && !scene && !notes.length && !forms.length && !sheets.length)
    throw Error('Add notes, a form, terrain or photo layers to this project.')
  return { name: p.name.trim(), camera, forms, notes, scene, sheets }
}
export function writeProject(p: FieldProject, bundled = false) {
  if (p.maps?.length) throw Error('Export a project ZIP to keep offline maps.')
  const text = bounded(
    JSON.stringify({
      format,
      version: 1,
      name: p.name.trim(),
      camera: p.camera,
      forms: p.forms,
      notes: p.notes.length ? JSON.parse(serializeNotes(p.notes)) : null,
      scene: p.scene && { ...p.scene, format: 'pgmaps-forest-scene', version: 1 },
      sheets: p.sheets,
    }),
  )
  readProject(text, bundled)
  return text
}
export function withResource(assets: ProjectSession, resource: PhotoSheet | Scene) {
  if (!('format' in resource)) return { ...assets, scene: resource }
  if (assets.sheets.length >= 8) throw Error('A project holds up to eight photo layer views.')
  return { ...assets, sheets: [...assets.sheets, resource] }
}
export const itemCount = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
export function terrainSummary(p: ProjectAssets) {
  const count = p.maps?.filter((m) => m.kind === 'geotiff' && m.elevation).length ?? 0
  return [
    ...(count ? [itemCount(count, 'elevation grid')] : []),
    p.scene ? 'offline 3D terrain' : 'no 3D terrain',
  ].join(' · ')
}
export function contents(p: FieldProject) {
  return [
    itemCount(p.notes.length, 'record'),
    itemCount(
      p.notes.reduce((sum, n) => sum + (n.image ? 1 : 0) + (n.morePhotos?.length ?? 0), 0),
      'photo',
    ),
    itemCount(p.forms.length, 'template'),
    itemCount(p.sheets.length, 'photo view'),
    itemCount(p.maps?.length ?? 0, 'offline map'),
    terrainSummary(p),
  ].join(' · ')
}
