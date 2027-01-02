import { Boxes } from 'lucide-react'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { CollectionRow } from './CollectionRow'

export function OcclusionRow({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const Settings = extras.acquisition.source.file?.code.OcclusionSettings
  return (
    <CollectionRow
      extras={extras}
      layerKey="occlusion"
      name="Occlusion voxels"
      title="Space the scanner saw, or could not see, from a local file"
      icon={<Boxes className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
      about="No visibility grid comes with this plot. Open a file of classified voxels, or try the example."
      missing="This file has no occlusion grid."
    >
      {Settings && <Settings c={c} extras={extras} />}
    </CollectionRow>
  )
}
