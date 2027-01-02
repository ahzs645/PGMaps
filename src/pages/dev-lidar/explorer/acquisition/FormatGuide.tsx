import { PanelDialog } from '@/components/ui/dialog-shell'

const SAMPLE = {
  format: 'pgmaps-acquisition-v1',
  source: 'synthetic',
  title: 'Walk past a fixed scan',
  frame: 'Local XYZ in metres, east north up',
  stations: [{ id: 'A', quality: 'measured', xyz: [1, 0, 1.8], time: 0 }],
  paths: [
    {
      id: 'Pass 1',
      quality: 'estimated',
      samples: [
        [0, -1, 1.5, 0],
        [1, -1, 1.7, 2],
      ],
    },
  ],
  occlusion: {
    origin: [0, 0, 0],
    size: 0.5,
    cells: [{ index: [1, 1, 2], state: 'hit', hits: 6, misses: 2, blocked: 2, fraction: 0.2 }],
  },
}

export function FormatGuide({ close }: { close: () => void }) {
  return (
    <PanelDialog
      title="Scanner path and occlusion voxels"
      subtitle="Local JSON · Metric coordinates"
      size="md"
      onOpenEffect={() => undefined}
      onClose={close}
      bodyClassName="space-y-4 text-sm leading-relaxed"
    >
      <p>
        One file can hold fixed stations, timed paths and a sparse occlusion grid. Omit products you do not have. The
        Scanner path and Occlusion voxels layers both read it.
      </p>
      <p>
        Download the example and replace its data. Keep the format tag and use source “survey” for real products. Path
        samples are [east, north, up, seconds] with strictly increasing times. Cell indices start at the grid origin.
      </p>
      <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(SAMPLE, null, 2)}</pre>
      <p>
        The file supplies registration and quality. Its <code>frame</code> is a description that PGMaps cannot check.
        Coordinates that fall on the plot are drawn there. Any others are drawn in the middle of the plot, and the layer
        says so.
      </p>
      <p>JSON up to 32 MiB. The file stays in this tab. Choosing another plot closes it.</p>
    </PanelDialog>
  )
}
