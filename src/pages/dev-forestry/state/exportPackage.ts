/**
 * Save & export's opener and the package's two choices (`docs/forestry-visual-quality.md`, **Save & export**): whether
 * the dialog is open and on which output, who draws the figures, and the package's recipe. They are made before the
 * panels that open the dialog, read by the views panel while it is closed, and kept and restored by the project file
 * (`projectState`), so they outlive the dialog. The choices each output keeps while open stay in `useVisualsExport`.
 *
 * Portable: no DOM, network or browser storage.
 */
import { Atom } from 'effect/reactivity'

import type { FigureRendererId } from '../externalRenderers'
import type { VisualsExport } from '../visualsExports'

/** Whether Save & export is open, the output it opens on, and whether it opens on the package's entry instead. */
export type ExportDialogOpening = {
  readonly open: boolean
  readonly initialOutput: VisualsExport
  /** Opened on the package's entry rather than an output (_Figures drawn by · Change_ in the views panel). */
  readonly initialPackage: boolean
}

export const CLOSED_EXPORT: ExportDialogOpening = { open: false, initialOutput: 'block-note', initialPackage: false }

export const exportOpeningAtom = Atom.make<ExportDialogOpening>(CLOSED_EXPORT).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:export-opening'),
)

/** Who draws the figures of the sheet, the document and the report: PGMaps as saved, or another engine. */
export const figureRendererAtom = Atom.make<FigureRendererId>('pgmaps').pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:figure-renderer'),
)

/** The package's recipe (`packageRecipeId`), null for the default. */
export const packageRecipeIdAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('visual-quality:package-recipe'),
)

/** Opens the dialog on an output. */
export const openedOn = (kind: VisualsExport): ExportDialogOpening => ({
  open: true,
  initialOutput: kind,
  initialPackage: false,
})

/** Opens the dialog on the package's entry, keeping the output it last opened on. */
export const openedOnPackage = (current: ExportDialogOpening): ExportDialogOpening => ({
  ...current,
  open: true,
  initialPackage: true,
})

/** Closes or opens the dialog, keeping what it opens on. */
export const withOpen = (current: ExportDialogOpening, open: boolean): ExportDialogOpening =>
  current.open === open ? current : { ...current, open }
