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
export function ScenePreview({ polygons, image }: { polygons: Rings; image?: string }) {
  const [revision, refresh] = useState(0)
  const [open, toggle] = useState(false)
  const [read, load] = useOwnedRun(readSceneAtom)
  const scene = settledSuccess(read)
  const error = failureText(read, 'Could not open the scene.')
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => toggle(true)}>
        {image ? 'Align 3D outlines' : '3D terrain & photo layers'}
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
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
            {scene && 'format' in scene ? (
              <>
                <PhotoLayerView fields={photoFields} save={savePhotoView} key={revision} sheet={scene} />
                <p className="text-xs text-muted-foreground">
                  Use Export to keep changes before closing or switching files. Fills follow estimated visible ground.
                  Tree cover can obscure features.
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
                  scene={scene ?? sample}
                  polygons={scene ? polygons : []}
                  image={scene ? image : undefined}
                  height={410}
                />
                <p className="text-xs text-muted-foreground">
                  {image
                    ? 'Use a scene captured from the same viewpoint as this photo. Adjust the camera and fade the terrain to check the alignment. '
                    : ''}
                  Approximate inner terrain only. Trees, lens distortion and gaps can affect visibility. Preview only,
                  no changes saved.
                </p>
              </>
            )}
          </div>
        </DialogShell>
      )}
    </>
  )
}
