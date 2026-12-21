import { Atom } from 'effect/reactivity'
import { newAssets } from '@/lib/fieldNotes/project'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import type { FieldForm } from '@/lib/fieldNotes/forms'
export { readFieldFileAtom } from '@/lib/fieldNotes/readFile'
import type { MapCamera } from '@/lib/mapApps/links'

export const projectAtom = Atom.make(newAssets()).pipe(Atom.keepAlive, Atom.withLabel('explorer:field-project'))
export const formsAtom = Atom.make<FieldForm[]>([]).pipe(Atom.keepAlive, Atom.withLabel('explorer:forms'))
export const cameraAtom = Atom.make<MapCamera | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('explorer:field-camera'),
)
export const photoPointAtom = Atom.make<import('@/lib/geo/mapSketch').LngLat | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('explorer:photo-point'),
)
export const jumpAtom = Atom.make<MapCamera | null>(null).pipe(Atom.keepAlive, Atom.withLabel('explorer:field-jump'))
export type Draft = {
  item: FieldNote
  drawing: boolean
  photoFirst?: boolean
  vertex?: number
  snap?: boolean
  snapped?: boolean
}
export const notebookAtom = Atom.make<FieldNote[]>([]).pipe(Atom.keepAlive, Atom.withLabel('explorer:field-notes'))
export const draftAtom = Atom.make<Draft | null>(null).pipe(Atom.keepAlive, Atom.withLabel('explorer:note-draft'))
export const frameAtom = Atom.make<[number, number, number, number] | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('explorer:frame-notes'),
)
export const unsavedAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('explorer:unsaved-notes'))
