import { Route } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { SceneController } from '../useScene'
import type { SceneExtras } from '../extras/useSceneExtras'
import { useRowOpen } from '../extras/rowFocus'

export function ScannerRow({ extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.scanner
  const [open, setOpen] = useRowOpen('scanner')
  return (
    <li data-scene-layer="scanner">
      <LayerBranch
        name="Scanner path"
        icon={<Route className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={<LayerEye visible={layer.visible} label="Scanner path" onToggle={() => layer.show(!layer.visible)} />}
      >
        <p>Settings</p>
      </LayerBranch>
    </li>
  )
}
