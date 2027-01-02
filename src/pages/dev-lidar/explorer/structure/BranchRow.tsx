import { lazy, Suspense, useState } from 'react'
import { Trees } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { downloadText } from '@/lib/download'
import { useRowOpen } from '../extras/rowFocus'
import type { SceneExtras } from '../extras/useSceneExtras'
import type { SceneController } from '../useScene'
import { LayerFile } from './LayerFile'

const FormatGuide = lazy(() => import('./FormatGuide').then((m) => ({ default: m.FormatGuide })))
const downloadExample = async () => {
  const { exampleModel } = await import('./parts')
  downloadText(JSON.stringify(exampleModel()), 'synthetic-branch-models.json', 'application/json')
}

export function BranchRow({ c, extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.branches
  const { file } = layer.source
  const [open, setOpen] = useRowOpen('branches', layer.asked)
  const [guide, setGuide] = useState(false)
  const Settings = file?.code.BranchSettings
  return (
    <li data-scene-layer="branches">
      <LayerBranch
        name="Tree models"
        title="Fitted stems and branches from a local file"
        icon={<Trees className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={
          <LayerEye
            visible={layer.visible}
            label="tree models"
            title={file ? undefined : 'Choose a file or the example'}
            onToggle={() => (file ? layer.show(!layer.visible) : setOpen(true))}
          />
        }
      >
        <div className="-ml-3 space-y-3 pb-3 pr-1 pt-1 text-xs">
          <LayerFile
            file={layer.source}
            name={file ? { synthetic: file.data.synthetic, title: file.data.source } : undefined}
            about="No tree models come with this plot. Open a file of fitted cylinders or meshes, or try the example."
            inputLabel="Local tree model JSON"
            onExample={() => void layer.source.example()}
            onClose={layer.close}
            onDownload={() => void downloadExample()}
            onGuide={() => setGuide(true)}
          />
          {Settings && <Settings c={c} extras={extras} layer={layer} />}
        </div>
      </LayerBranch>
      {guide && (
        <Suspense fallback={null}>
          <FormatGuide close={() => setGuide(false)} />
        </Suspense>
      )}
    </li>
  )
}
