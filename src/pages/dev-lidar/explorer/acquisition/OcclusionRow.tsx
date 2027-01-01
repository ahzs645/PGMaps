import { Boxes } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { SceneController } from '../useScene'
import type { SceneExtras } from '../extras/useSceneExtras'
import { useRowOpen } from '../extras/rowFocus'

export function OcclusionRow({ extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.occlusion
  const [open, setOpen] = useRowOpen('occlusion')
  return (
    <li data-scene-layer="occlusion">
      <LayerBranch
        name="Occlusion voxels"
        icon={<Boxes className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={
          <LayerEye visible={layer.visible} label="Occlusion voxels" onToggle={() => layer.show(!layer.visible)} />
        }
      >
        <p>Settings</p>
      </LayerBranch>
    </li>
  )
}
