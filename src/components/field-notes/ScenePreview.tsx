import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { Effect } from 'effect'
import { Atom } from 'effect/reactivity'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { readFieldPreview, demoScene, sceneLimit, type Rings } from '@/lib/fieldNotes/scene'
import { savePhotoView } from './savePhotoView'
import { PhotoLayerView, type PhotoFields } from './PhotoLayerView'
import { StyledSelect } from '@/components/ui/styled-select'
import { ColorField } from '@pgmaps/geo-toolkit/ui/color-field'
import type { Alignment } from '@/lib/fieldNotes/alignment'
import type { Scene } from '@/lib/fieldNotes/scene'
import type { PhotoSheet, PhotoEdits } from '@/lib/fieldNotes/photoSheet'
import type { LngLat } from '@/lib/geo/mapSketch'
import type { Match } from './matchTypes'
import { SceneView } from './SceneView'
const photoFields: PhotoFields = {
  Select: StyledSelect,
  Colour: ({ value, change }) => (
    <ColorField
      label="Custom colour"
      value={value}
      resettable={false}
      onChange={(v) => {
        if (v) change(v)
      }}
    />
  ),
}
const sample = demoScene()
const readSceneAtom = toolRuntime
  .fn((file: LocalFile) =>
    Effect.gen(function* () {
      if (file.size > sceneLimit) return yield* Effect.fail(Error('Use a scene under 32 MB.'))
      const { bytes } = yield* LocalFiles
      const data = yield* bytes(file)
      return yield* Effect.try({
        try: () => readFieldPreview(new TextDecoder().decode(data)),
        catch: (e) => (e instanceof Error ? e : Error('Check the scene file.')),
      })
    }),
  )
  .pipe(Atom.withLabel('field:scene'))
export function ScenePreview({
  polygons,
  match,
  capture,
  centre,
  image,
  saved,
  onSave,
  resource,
  onLocate,
  onEdit,
  title,
}: {
  polygons: Rings
  capture?: import('@/lib/fieldNotes/alignment').Capture
  centre?: LngLat
  match?: Match
  image?: string
  saved?: Alignment
  onSave?: (a: Alignment) => void
  resource?: Scene | PhotoSheet
  onLocate?: (p: LngLat) => void
  onEdit?: (v: PhotoEdits) => void
  title?: string
}) {
  const [revision, refresh] = useState(0)
  const [open, toggle] = useState(false)
  const [read, load] = useOwnedRun(readSceneAtom)
  const manual = settledSuccess(read)
  const scene = manual ?? resource
  const error = failureText(read, 'Could not open the scene.')
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => toggle(true)}>
        {title ?? (image ? 'Align 3D outlines' : '3D terrain & photo layers')}
      </Button>
      {open && (
        <DialogShell
          title={image ? 'Align polygon outlines' : '3D terrain & photo layers'}
          subtitle="Visual Quality scene or photo layers · JSON up to 32 MB"
          onClose={() => {
            toggle(false)
            load(Atom.Reset)
          }}
        >
          <div className="space-y-3 text-sm">
            {!title && (
              <FileButton
                label="Open 3D scene or photo layers"
                accept=".json"
                onFiles={(f) => {
                  refresh((r) => r + 1)
                  load(f[0])
                }}
              >
                Open scene or photo layers
              </FileButton>
            )}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
            {scene && 'format' in scene ? (
              <>
                <PhotoLayerView
                  onEdit={manual ? undefined : onEdit}
                  fields={photoFields}
                  save={savePhotoView}
                  key={revision}
                  sheet={scene}
                />
                <p className="text-xs text-muted-foreground">
                  {onEdit && !manual
                    ? 'Save the project to keep changes.'
                    : 'Use Export to keep changes before closing or switching files.'}{' '}
                  Fills follow estimated visible ground. Tree cover can obscure features.
                </p>
              </>
            ) : (
              <>
                <p>
                  {scene
                    ? 'Scene camera · ' + polygons.length + ' Field areas to check against the terrain grid.'
                    : 'Sample terrain · Open a scene exported from Visual Quality to see your data.'}
                </p>
                <SceneView
                  key={scene ? revision : 'sample'}
                  match={match}
                  capture={capture}
                  centre={centre}
                  saved={saved}
                  onSave={onSave}
                  onLocate={
                    scene && onLocate
                      ? (p) => {
                          onLocate(p)
                          toggle(false)
                          load(Atom.Reset)
                        }
                      : undefined
                  }
                  scene={scene ?? sample}
                  polygons={scene ? polygons : []}
                  image={scene ? image : undefined}
                  height={410}
                />
                <p className="text-xs text-muted-foreground">
                  {image
                    ? 'Use a scene captured from the same viewpoint as this photo. Adjust the camera and fade the terrain to check the alignment. '
                    : ''}
                  Check viewpoint and vertical field of view before matching. Trees, lens distortion and gaps can affect
                  alignment.
                </p>
              </>
            )}
          </div>
        </DialogShell>
      )}
    </>
  )
}
