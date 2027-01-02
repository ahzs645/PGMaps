import { Route } from 'lucide-react'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { CollectionRow } from './CollectionRow'

export function ScannerRow({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const Settings = extras.acquisition.source.file?.code.ScannerSettings
  return (
    <CollectionRow
      extras={extras}
      layerKey="scanner"
      name="Scanner path"
      title="Where the scanner went and stood, from a local file"
      icon={<Route className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
      about="No scanner path comes with this plot. Open a file of positions, or try the example."
      missing="This file has no scanner path or stations."
    >
      {Settings && <Settings c={c} extras={extras} />}
    </CollectionRow>
  )
}
