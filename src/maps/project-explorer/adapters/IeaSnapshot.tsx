import { useEffect, useState } from 'react'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { FileButton } from '@/components/ui/file-button'
import { Map as MapView, MapControls, MapScaleBar } from '@/components/ui/map'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectPackages'
import { LineOverlaysFeature, LineOverlaysMapFeature, useLineOverlays } from '../features/LineOverlaysFeature'

type Workspace = ProjectMapExplorerWorkspaceDef

// A clean Pages build has no private files. A private build or the local dev
// server can serve them directly. Imported files stay in this tab.
export function needsIeaSnapshot(source: Workspace['data']) {
  return (
    source.adapter === 'iea-hubs-v1' &&
    source.baseUrl === '/data/projects/iea-data-centres/' &&
    import.meta.env.IEA_PICK_LOCAL_FILES
  )
}

// Show only the live network while the local files are absent. Reporting
// zero hubs would imply that a snapshot had been loaded and searched.
export function IeaGridPreview({
  config,
  title,
  onBack,
  backLabel,
  picker,
}: {
  config: Workspace
  title: string
  onBack: () => void
  backLabel?: string
  picker: React.ReactNode
}) {
  const feature = config.features.find((f) => f.type === 'line-overlays')
  const lines = useLineOverlays(feature)
  const live = { ...lines, layers: lines.layers.filter((layer) => layer.format === 'vector') }
  return (
    <MapSectionLayout
      sidebar={
        <div className="h-full overflow-y-auto">
          <div className="space-y-4 p-4">
            <ProjectBackButton onBack={onBack} label={backLabel} />
            <h2 className="text-base font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">Gold lines show the live power grid. Zoom in for detail.</p>
            {picker}
          </div>
          {feature && <LineOverlaysFeature title={feature.title} state={live} />}
        </div>
      }
      desktopSidebarWidth={360}
      mobileInitialSheetState="half"
    >
      <MapView {...config.map} controls={<MapControls position="top-right" showZoom showCompass showFullscreen />}>
        <MapScaleBar position="bottom-left" />
        <LineOverlaysMapFeature state={live} />
      </MapView>
    </MapSectionLayout>
  )
}

export function useIeaSnapshot(config: Workspace) {
  const [files, setFiles] = useState<{ source: Workspace; config: Workspace; urls: string[] }>()
  const [warning, setWarning] = useState('')
  useEffect(() => () => files?.urls.forEach((url) => URL.revokeObjectURL(url)), [files])

  function open(selected: File[]) {
    const source = config.data
    if (source.adapter !== 'iea-hubs-v1') return
    const byName = new Map(selected.map((file) => [file.name, file]))
    const paths = [source.files.records]
    for (const feature of config.features) {
      if (feature.type !== 'line-overlays') continue
      for (const layer of feature.layers) if (layer.format === 'geojson') paths.push(layer.data)
    }
    const urls = new Map<string, string>()
    const missing = paths.map((path) => path.split('/').pop()!).filter((name) => !byName.has(name))
    if (missing.length) {
      setWarning('Select all files together. Missing ' + missing.join(', '))
      return
    }
    for (const path of paths) urls.set(path, URL.createObjectURL(byName.get(path.split('/').pop()!)!))
    setWarning('')
    setFiles({
      source: config,
      urls: [...urls.values()],
      config: {
        ...config,
        data: { ...source, baseUrl: '', files: { records: urls.get(source.files.records)! } },
        features: config.features.map((feature) =>
          feature.type !== 'line-overlays'
            ? feature
            : {
                ...feature,
                layers: feature.layers.map((layer) =>
                  layer.format === 'geojson' ? { ...layer, data: urls.get(layer.data)! } : layer,
                ),
              },
        ),
      },
    })
  }
  return {
    config: files?.source === config ? files.config : config,
    picker:
      config.data.adapter === 'iea-hubs-v1' ? (
        <div className="space-y-3 text-sm">
          <p>
            Run <code>npm run projects:iea</code> in PGMaps. Select the three .gz files in{' '}
            <code className="break-all">public/data/projects/iea-data-centres/</code> to add hubs and fibre routes. The
            files stay on this device.
          </p>
          <FileButton label="IEA snapshot files" accept=".gz" multiple variant="default" onFiles={open}>
            Open snapshot files
          </FileButton>
          {warning && (
            <p role="alert" className="break-words text-destructive">
              {warning}
            </p>
          )}
        </div>
      ) : null,
  }
}
