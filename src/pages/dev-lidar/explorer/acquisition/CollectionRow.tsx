import { lazy, Suspense, useState, type ReactNode } from 'react'
import { LayerBranch, LayerEye } from '@/components/map-layers/LayerTree'
import { downloadText } from '@/lib/download'
import { useRowOpen } from '../extras/rowFocus'
import type { SceneExtras } from '../extras/useSceneExtras'
import { LayerFile } from '../structure/LayerFile'
import type { AcquisitionLayer } from './useAcquisition'

const FormatGuide = lazy(() => import('./FormatGuide').then((m) => ({ default: m.FormatGuide })))
const downloadExample = async () => {
  const { acquisitionExample } = await import('./parts')
  downloadText(JSON.stringify(acquisitionExample(), null, 2), 'synthetic-acquisition.json', 'application/json')
}

/** The scanner and occlusion rows are two views of one file, so either can open, replace or close it. */
export function CollectionRow({
  extras,
  layerKey,
  name,
  title,
  icon,
  about,
  missing,
  children,
}: {
  extras: SceneExtras
  layerKey: AcquisitionLayer
  name: string
  title: string
  icon: ReactNode
  /** Why the layer is empty before a file is open. */
  about: string
  /** Said when the open file lacks this layer's product. */
  missing: string
  children: ReactNode
}) {
  const layer = extras[layerKey]
  const { source, ready, asked, synthetic, close } = extras.acquisition
  const data = source.file?.data
  const usable = ready[layerKey]
  const [open, setOpen] = useRowOpen(layerKey, asked[layerKey])
  const [guide, setGuide] = useState(false)
  return (
    <li data-scene-layer={layerKey}>
      <LayerBranch
        name={name}
        title={title}
        icon={icon}
        muted={!layer.visible}
        open={open}
        toggle={() => setOpen(!open)}
        guide={false}
        actions={
          <LayerEye
            visible={layer.visible}
            label={name.toLowerCase()}
            title={usable ? undefined : data ? missing : 'Choose a file or the example'}
            onToggle={() => (usable ? layer.show(!layer.visible) : setOpen(true))}
          />
        }
      >
        <div className="-ml-3 space-y-3 pb-3 pr-1 pt-1 text-xs">
          <LayerFile
            file={{ ...source, open: (chosen) => void source.open(chosen, layerKey) }}
            name={
              data && {
                synthetic,
                title: data.title,
                lines: [
                  data.frame,
                  data.paths.length || data.stations.some((s) => s.time !== undefined)
                    ? (data.timeBase ?? 'Elapsed seconds')
                    : undefined,
                ],
              }
            }
            about={about}
            inputLabel="Acquisition JSON file"
            onExample={() => void source.example(layerKey)}
            onClose={close}
            onDownload={() => void downloadExample()}
            onGuide={() => setGuide(true)}
          />
          {data && (usable ? children : <p className="text-muted-foreground">{missing}</p>)}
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
