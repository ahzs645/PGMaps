import { useState } from 'react'
import { Atom, AsyncResult } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText } from '@/lib/state/results'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { field } from '@/components/field-notes/FieldEditors'
import { photos } from '@/lib/fieldNotes/markup'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import type { Scene } from '@/lib/fieldNotes/scene'
import type { MapCamera } from '@/lib/mapApps/links'
import { prepareTerrainAtom } from '../state/projectTerrain'

export function PrepareTerrain({
  notes,
  camera,
  install,
  replace,
}: {
  notes: FieldNote[]
  camera?: MapCamera
  install: (s: Scene) => void
  replace: boolean
}) {
  const [open, toggle] = useState(false)
  const [read, run] = useOwnedRun(prepareTerrainAtom)
  const points = notes.filter((n) => n.kind === 'point')
  const cameras = notes.flatMap((note, i) =>
    photos('image', note).flatMap(({ capture }, j) =>
      capture?.point
        ? [
            {
              value: 'photo-' + note.id + '-' + j,
              label:
                (capture.fixAccuracyM ? 'Field GPS · ' : 'Photo GPS · ') +
                (note.title || 'Record ' + (i + 1)) +
                ' · ' +
                (j + 1),
              capture,
            },
          ]
        : [],
    ),
  )
  const [selection, select] = useState(cameras.length === 1 ? cameras[0].value : 'centre')
  const [radius, size] = useState('90000')
  const [eye, height] = useState('1.7')
  const [lens, fov] = useState(String(cameras.find((c) => c.value === selection)?.capture.fov ?? 50))
  const point = points.find((n) => 'note-' + n.id === selection)
  const where =
    cameras.find((c) => c.value === selection)?.capture.point ??
    point?.points[0] ??
    (selection === 'centre' && camera ? [camera.lng, camera.lat] : undefined)
  const step = AsyncResult.isSuccess(read) ? read.value : undefined
  const result = step && 'done' in step ? step.done : undefined
  function close() {
    run(Atom.Reset)
    toggle(false)
  }
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => toggle(true)}>
        Prepare offline terrain
      </Button>
    )
  return (
    <div className="space-y-2 rounded-md border p-2 text-xs">
      <p className="font-medium">Camera viewpoint</p>
      {!read.waiting && !result && (
        <>
          <AppSelect
            triggerAriaLabel="Camera viewpoint"
            value={selection || 'centre'}
            options={[
              { label: 'Current map centre', value: 'centre' },
              ...cameras.map(({ value, label }) => ({ value, label })),
              ...points.map((n, i) => ({
                value: 'note-' + n.id,
                label: n.title || n.note.slice(0, 36) || 'Point ' + (i + 1),
              })),
            ]}
            onValueChange={(v) => {
              select(v)
              const found = cameras.find((c) => c.value === v)
              if (found?.capture.fov) fov(String(+found.capture.fov.toFixed(3)))
            }}
          />
          <AppSelect
            triggerAriaLabel="Terrain coverage"
            value={radius}
            options={[
              { label: 'Distant ridges · 180 km across', value: '90000' },
              { label: 'Valley · 50 km across', value: '25000' },
              { label: 'Local · 10 km across', value: '5000' },
            ]}
            onValueChange={size}
          />
          <div className="grid grid-cols-2 gap-2">
            <label>
              Height above ground (m)
              <input
                value={eye}
                onChange={(e) => height(e.target.value)}
                type="number"
                step="0.1"
                min=".1"
                max="5000"
                className={field}
              />
            </label>
            <label>
              Vertical field of view (°)
              <input
                value={lens}
                onChange={(e) => fov(e.target.value)}
                type="number"
                step="0.1"
                min="1"
                max="175"
                className={field}
              />
            </label>
          </div>
          <p>
            Use the camera location. Wider coverage helps match distant skylines. Local grids show more detail.
            Downloads elevation tiles from AWS Terrain Tiles for this area. Photos stay here.
          </p>
          <Button
            size="sm"
            disabled={!where}
            onClick={() =>
              where &&
              run({ lng: where[0], lat: where[1], radius: Number(radius), eye: Number(eye), fov: Number(lens) })
            }
          >
            Get terrain
          </Button>
        </>
      )}
      {result && (
        <>
          <p>
            Grid ready · {result.terrain.spacing.toFixed(1)} m spacing.{' '}
            {replace ? 'Replacing the terrain can disconnect previous alignments.' : ''}
          </p>
          <Button
            size="sm"
            onClick={() => {
              install(result)
              close()
            }}
          >
            {replace ? 'Replace terrain' : 'Use terrain'}
          </Button>
        </>
      )}
      <Button size="sm" variant="outline" onClick={close}>
        Cancel
      </Button>
      <p role="status">
        {step && 'progress' in step
          ? step.progress
          : read.waiting
            ? 'Preparing terrain…'
            : failureText(read, 'Could not load terrain.')}
      </p>
    </div>
  )
}
