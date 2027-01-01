import { Trees } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { SceneController } from '../useScene'
import type { SceneExtras } from '../extras/useSceneExtras'
import { useRowOpen } from '../extras/rowFocus'

export function BranchRow({ extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.branches
  const [open, setOpen] = useRowOpen('branches')
  return (
    <li data-scene-layer="branches">
      <LayerBranch
        name="Tree models"
        icon={<Trees className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={<LayerEye visible={layer.visible} label="Tree models" onToggle={() => layer.show(!layer.visible)} />}
      >
        <p>Settings</p>
      </LayerBranch>
    </li>
  )
}
