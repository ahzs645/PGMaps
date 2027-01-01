import { Boxes } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { SceneController } from '../useScene'
import type { SceneExtras } from '../extras/useSceneExtras'
import { useRowOpen } from '../extras/rowFocus'

export function SourceRow({ extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.source
  const [open, setOpen] = useRowOpen('source')
  return (
    <li data-scene-layer="source">
      <LayerBranch
        name="Source voxels"
        icon={<Boxes className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={<LayerEye visible={layer.visible} label="Source voxels" onToggle={() => layer.show(!layer.visible)} />}
      >
        <p>Settings</p>
      </LayerBranch>
    </li>
  )
}
