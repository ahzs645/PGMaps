import { useMemo, useState } from 'react'
import type { Cloud } from '../cloud'
import type { ExtraStart, SceneExtra } from '../extras/sceneExtra'
import type { Bounds } from '../sceneData'
import { num } from '../viewState'
import type { Selection } from './geometry'
import type { Mode, Ranges, Structure, Tree } from './model'
import { moved, outside, placeFile, type PlacementChoice } from './placement'
import { useLayerFile, type FileKind, type OpenFile } from './useLayerFile'

type Code = typeof import('./parts')
const KIND: FileKind<Structure, Code> = {
  maxBytes: (code) => code.MAX_BYTES,
  tooBig: 'Select a JSON file up to 8 MiB.',
  badJson: 'Invalid JSON. Check the file format.',
  unreadable: 'Unable to read the file.',
  code: () => import('./parts'),
  parse: (code, raw) => code.parseStructure(raw),
  example: (code) => code.parseStructure(code.exampleModel()),
}

interface BranchView {
  mode: Mode
  ranges: Ranges
  /** Whether the ranges also hide trees in the scene. */
  linked: boolean
  selection: Selection | null
  /** The one tree shown, whatever is picked. */
  only: Tree | null
  choice: PlacementChoice
}
const VIEW: BranchView = { mode: 'cylinders', ranges: {}, linked: true, selection: null, only: null, choice: {} }
const firstView = ({ data, code }: OpenFile<Structure, Code>): BranchView => ({
  ...VIEW,
  mode: data.trees.some((t) => code.supports(t, 'cylinders')) ? 'cylinders' : 'mesh',
})
const PARTS: Record<Mode, string> = { cylinders: 'cylinders', axes: 'axes', mesh: 'triangles' }

/** Fitted stems and branches from a local file, drawn over the returns. No plot here ships any. */
export function useBranches(cloud: Cloud, { start }: ExtraStart) {
  const [wanted, setWanted] = useState(start)
  const [view, setView] = useState(VIEW)
  const source = useLayerFile(KIND, (next) => {
    setView(firstView(next))
    setWanted(true)
  })
  const { file } = source
  const { mode, ranges, linked, selection, only, choice } = view
  const patch = (changes: Partial<BranchView>) => setView((old) => ({ ...old, ...changes }))
  const product: Mode = mode === 'mesh' ? 'mesh' : 'cylinders'
  const available = useMemo(
    () => (file ? file.data.trees.filter((t) => file.code.supports(t, product)) : []),
    [file, product],
  )
  const rows = useMemo(
    () => (file ? available.filter((t) => file.code.matches(t, ranges)) : []),
    [file, available, ranges],
  )
  const shown = useMemo(() => (only ? [only] : linked ? rows : available), [only, linked, rows, available])
  const box = useMemo(() => (file ? file.code.treeBox(file.data.trees) : null), [file])
  const synthetic = !!file?.data.synthetic
  const placement = useMemo(
    () => (box ? placeFile(cloud, box, synthetic, choice) : null),
    [cloud, box, synthetic, choice],
  )
  const visible = wanted && !!file
  const shift = placement?.shift
  const geometry = useMemo(
    () => (visible && file && shift ? file.code.structureGeometry(shown, mode, shift, selection) : null),
    [visible, file, shift, shown, mode, selection],
  )
  const bounds = useMemo(() => (box && shift ? outside(cloud, moved(box, shift)) : null), [cloud, box, shift])

  const select = (next: Selection | null) =>
    patch(next && only && next.tree !== only ? { selection: next, only: next.tree } : { selection: next })
  const clear = () => setView((old) => (old.selection ? { ...old, selection: null } : old))
  const isolate = (tree: Tree | null) => patch({ only: tree })
  function setMode(next: Mode) {
    if (next === mode || !file) return
    const surface = next === 'mesh'
    const keep = selection && file.code.supports(selection.tree, next) ? selection : null
    patch({
      mode: next,
      only: only && file.code.supports(only, next) ? only : null,
      // The file links no face to a cylinder, so the part does not carry over between them.
      selection: keep && surface !== (mode === 'mesh') ? { ...keep, index: null } : keep,
    })
  }
  function filter(next: Ranges, link: boolean) {
    const gone = (tree?: Tree | null) => !!tree && link && !file?.code.matches(tree, next)
    patch({
      ranges: next,
      linked: link,
      ...(gone(selection?.tree) && { selection: null }),
      ...(gone(only) && { only: null }),
    })
  }
  const Card = file?.code.Inspection
  const extra: SceneExtra = {
    key: 'branches',
    visible,
    show(on) {
      if (!on) clear()
      setWanted(on)
    },
    geometry,
    bounds,
    // The status bar stays in view when a card replaces the legend.
    summary: geometry
      ? num(geometry.parts.length) +
        (synthetic ? ' synthetic ' : ' ') +
        PARTS[mode] +
        (!synthetic && placement?.spot === 'centre' ? ' (not at real position)' : '')
      : undefined,
    pick: (item) => {
      const part = geometry?.parts[item]
      if (part) select(part)
    },
    clear,
    inspection: visible && Card && selection && (
      <Card
        mode={mode}
        selection={selection}
        pick={select}
        synthetic={synthetic}
        isolated={only === selection.tree}
        isolate={(on) => isolate(on ? selection.tree : null)}
      />
    ),
    legend: visible && placement && (
      <>
        <span className="block font-medium">Tree models</span>
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={'w-3 shrink-0 rounded-sm bg-[#6edbd1] ' + (mode === 'axes' ? 'h-0.5' : 'h-2.5')}
          />
          {mode === 'cylinders' ? 'Cylinders at true radius' : mode === 'axes' ? 'Cylinder axes' : 'Mesh surface'}
        </span>
        {synthetic ? (
          <span className="block text-amber-200">Synthetic example</span>
        ) : (
          placement.spot === 'centre' && <span className="block text-amber-200">Not at its real position</span>
        )}
      </>
    ),
  }
  return {
    ...extra,
    source,
    /** A link named this layer, and there is nothing to draw until a person picks a file or the example. */
    asked: wanted && !file,
    view,
    available,
    rows,
    placement,
    select,
    isolate,
    setMode,
    filter,
    setChoice: (next: PlacementChoice) => patch({ choice: next }),
    close() {
      source.close()
      setWanted(false)
      setView(VIEW)
    },
    /** Where some trees are in the scene. */
    boxOf: (trees: readonly Tree[]): Bounds | null =>
      file && shift && trees.length ? moved(file.code.treeBox(trees), shift) : null,
  }
}
export type BranchLayer = ReturnType<typeof useBranches>
