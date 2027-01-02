import { useState } from 'react'
import { Focus, Table2, ZoomIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ACTION } from '../DisplayControls'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { PlacementNote, takeCard, zoomTo } from './LayerFile'
import { supports, type Mode, type Tree } from './model'
import { TreeTable } from './TreeTable'
import type { BranchLayer } from './useBranches'

/** What the open file offers: its position, how it is drawn and which trees are shown. */
export function BranchSettings({ c, extras, layer }: { c: SceneController; extras: SceneExtras; layer: BranchLayer }) {
  const [all, setAll] = useState(false)
  const { view, available, rows, placement } = layer
  const data = layer.source.file?.data
  if (!data || !placement) return null
  const { mode, selection, only } = view
  const has = (m: Mode) => data.trees.some((t) => supports(t, m))
  const look = (trees: readonly Tree[]) => {
    const box = layer.boxOf(trees)
    if (!box) return
    layer.show(true)
    zoomTo(c, extras, box)
  }
  const select = (tree: Tree) => {
    layer.show(true)
    takeCard(c, extras)
    layer.select({ tree, index: null })
  }
  const target = selection?.tree ?? only
  const table = {
    trees: available,
    rows,
    selected: selection?.tree ?? null,
    ranges: view.ranges,
    linked: view.linked,
    onFilter: layer.filter,
  }
  return (
    <>
      <PlacementNote
        c={c}
        synthetic={data.synthetic}
        placement={placement}
        onChange={layer.setChoice}
        onLook={() => look(only ? [only] : rows.length ? rows : available)}
      />
      <SegmentedControl<Mode>
        label="Branch geometry"
        size="sm"
        value={mode}
        onChange={layer.setMode}
        options={[
          { value: 'cylinders', label: 'Cylinders', disabled: !has('cylinders') },
          { value: 'axes', label: 'Axes', disabled: !has('cylinders') },
          { value: 'mesh', label: 'Mesh', disabled: !has('mesh') },
        ]}
      />
      {available.length !== data.trees.length && (
        <p className="text-[11px] text-muted-foreground">
          {available.length} of {data.trees.length} trees include {mode === 'mesh' ? 'meshes' : 'cylinders'}.
        </p>
      )}
      <TreeTable {...table} compact onSelect={select} />
      <div className="flex flex-wrap gap-1.5">
        {target && (
          <>
            <Button
              variant={only ? 'secondary' : 'outline'}
              size="field"
              touchSize="default"
              className={ACTION}
              aria-pressed={!!only}
              onClick={() => layer.isolate(only ? null : target)}
            >
              <Focus aria-hidden />
              {only ? 'Show other trees' : 'Show only ' + target.id}
            </Button>
            <Button
              variant="outline"
              size="field"
              touchSize="default"
              className={ACTION}
              onClick={() => look([target])}
            >
              <ZoomIn aria-hidden />
              Zoom to {target.id}
            </Button>
          </>
        )}
        <Button variant="outline" size="field" touchSize="default" className={ACTION} onClick={() => setAll(true)}>
          <Table2 aria-hidden />
          All measurements…
        </Button>
      </div>
      {all && (
        <PanelDialog
          title="Tree measurements"
          subtitle={
            (data.synthetic ? 'Synthetic example · ' : '') + data.source + ' · ' + num(available.length) + ' trees'
          }
          size="lg"
          onOpenEffect={() => undefined}
          onClose={() => setAll(false)}
          bodyClassName="text-sm"
        >
          <TreeTable {...table} onSelect={select} />
          <p className="pt-3 text-xs leading-relaxed text-muted-foreground">
            Height uses the vertical span of cylinder axes, or vertices for mesh-only trees. QSM volume sums the
            cylinders including overlaps. DBH and other model descriptors come from the file.
          </p>
        </PanelDialog>
      )}
    </>
  )
}
