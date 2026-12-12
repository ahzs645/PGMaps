'use dom'
import { photoFields } from './photoFields'
import type { DOMProps } from 'expo/dom'
import { SceneView } from '@/components/field-notes/SceneView'
import { PhotoLayerView } from '@/components/field-notes/PhotoLayerView'
import { searchScene } from '@/components/field-notes/sceneSearch'
import type { Alignment } from '@/lib/fieldNotes/alignment'
import type { LngLat } from '@/lib/geo/mapSketch'
import type { PhotoEdits, PhotoSheet } from '@/lib/fieldNotes/photoSheet'
import type { Scene, Rings } from '@/lib/fieldNotes/scene'
export default function SceneDOM({
  scene,
  onExport,
  onEdit,
  project,
  saved,
  onSave,
  onLocate,
  capture,
  centre,
  dark,
  polygons,
  image,
}: {
  scene: Scene | PhotoSheet
  polygons: Rings
  image?: string
  onExport: (format: 'png' | 'json', base64: string) => Promise<void>
  project?: boolean
  onEdit?: (edits: PhotoEdits) => Promise<void>
  saved?: Alignment
  onSave?: (view: Alignment) => Promise<void>
  capture?: import('@/lib/fieldNotes/alignment').Capture
  centre?: LngLat
  onLocate?: (p: LngLat) => Promise<void>
  dark?: boolean
  dom?: DOMProps
}) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'auto',
        background: dark ? '#10181f' : 'white',
        color: dark ? 'white' : '#172330',
        colorScheme: dark ? 'dark' : 'light',
        padding: 'format' in scene ? '4px 12px' : 4,
      }}
    >
      {'format' in scene ? (
        <>
          <PhotoLayerView
            fields={photoFields}
            sheet={scene}
            height={Math.max(250, Math.min(650, window.innerHeight - 318))}
            onEdit={(edits) => void onEdit?.(edits)}
            save={async (format, build) => {
              const blob = await build()
              const encoded = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader()
                reader.onload = () => resolve(String(reader.result).split(',')[1])
                reader.onerror = () => reject(Error('Could not prepare the file.'))
                reader.readAsDataURL(blob)
              })
              await onExport(format, encoded)
              return 'Share sheet closed'
            }}
          />
          <p style={{ font: '13px -apple-system, sans-serif', opacity: 0.75 }}>
            Alignment and visible ground are estimates. Trees can obscure mapped features.{' '}
            {project ? 'Save the project to keep changes.' : 'Use Export to keep changes.'}
          </p>
        </>
      ) : (
        <SceneView
          scene={scene}
          polygons={polygons}
          image={image}
          height={image ? Math.max(250, window.innerHeight * 0.48) : 236}
          match={searchScene}
          capture={capture}
          centre={centre}
          saved={saved}
          onSave={onSave}
          onLocate={onLocate}
        />
      )}
    </div>
  )
}
