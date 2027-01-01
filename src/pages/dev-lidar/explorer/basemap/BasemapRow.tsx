import { Globe } from 'lucide-react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import type { SceneController } from '../useScene'
import type { SceneExtras } from '../extras/useSceneExtras'
import { useRowOpen } from '../extras/rowFocus'

export function BasemapRow({ extras }: { c: SceneController; extras: SceneExtras }) {
  const layer = extras.basemap
  const [open, setOpen] = useRowOpen('basemap')
  return (
    <li data-scene-layer="basemap">
      <LayerBranch
        name="Basemap"
        icon={<Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={<LayerEye visible={layer.visible} label="Basemap" onToggle={() => layer.show(!layer.visible)} />}
      >
        <p>Settings</p>
      </LayerBranch>
    </li>
  )
}
