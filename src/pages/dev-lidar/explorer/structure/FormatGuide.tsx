import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORMAT } from './model'

export function FormatGuide({ close }: { close: () => void }) {
  return (
    <PanelDialog
      title="Tree models"
      subtitle="Local JSON · Metric coordinates"
      size="md"
      onOpenEffect={() => undefined}
      onClose={close}
      bodyClassName="space-y-4 text-sm leading-relaxed"
    >
      <p>
        A quantitative structure model (QSM) represents stems and branches as linked cylinders. This layer reads models
        already fitted by other software. None of the plots here has a fitted branch product, and the example trees are
        synthetic.
      </p>
      <p>
        Select a local JSON file up to 8 MiB. Use east, north and up coordinates in metres in a single frame. The file
        stays in this tab. Choosing another plot closes it.
      </p>
      <p>
        The format has no field for a coordinate system. Trees whose coordinates fall on the plot are drawn there. Any
        others are drawn in the middle of the plot, and the layer says so.
      </p>
      <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">
        {JSON.stringify(
          {
            format: FORMAT,
            units: 'm',
            source: 'Synthetic stem',
            synthetic: true,
            trees: [{ id: 'T1', cylinders: [{ id: 1, parent: null, start: [0, 0, 0], end: [0, 0, 2], radius: 0.15 }] }],
          },
          null,
          2,
        )}
      </pre>
      <p>
        Each tree needs a unique ID and cylinders or a mesh. Each cylinder has a unique ID within its tree, a parent ID
        and a positive radius. Use one null parent for the root. An indexed <code>mesh</code> has <code>vertices</code>{' '}
        as XYZ triples and <code>faces</code> as triples of zero-based vertex indices.
      </p>
      <p>
        Height is the vertical span of axis endpoints, or mesh vertices for mesh-only trees. QSM volume sums πr² ×
        length for all cylinders, including any overlaps. In the optional <code>metrics</code> object, specify{' '}
        <code>dbhCm</code> in centimetres and <code>crownRadius</code> in metres. Missing values stay unavailable.
      </p>
    </PanelDialog>
  )
}
