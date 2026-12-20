import { useMemo } from 'react'
import { Download, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadBlob } from '@/lib/download'
import { areaText } from '@/lib/watershed/fwaCrossing'
import { subbasinCollection, type Subbasin } from '@/lib/watershed/subbasins'

const GEOJSON_TYPE = { mime: 'application/geo+json', extension: 'geojson', description: 'Sub-basins (GeoJSON)' }
const FILE_NAME = 'subbasins.geojson'

/**
 * The break points' sub-basins (breaks' and fresh's method, `subbasins.ts`): each point's watershed less
 * the watersheds of the points above it, with a download of the pieces.
 */
export function SubbasinSection({
  subbasins,
  onRemove,
}: {
  subbasins: readonly Subbasin<{ name: string }>[]
  onRemove: (name: string) => void
}) {
  const blob = useMemo(
    () => () =>
      new Blob([JSON.stringify(subbasinCollection(subbasins.map((s) => ({ ...s, point: { name: s.point.name } }))))], {
        type: GEOJSON_TYPE.mime,
      }),
    [subbasins],
  )
  return (
    <SidebarSection title="Sub-basins" data-testid="subbasins">
      {subbasins.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Read a point, then <strong>Add as break point</strong>. With two or more points the watershed is split into
          the area each point drains on its own, as New Graph's breaks package does.
        </p>
      ) : (
        <>
          <ul className="space-y-1 text-xs">
            {subbasins.map((s) => (
              <li key={s.point.name} className="flex items-center gap-2" data-testid="subbasin-row">
                <span className="min-w-0 flex-1 truncate font-medium">{s.point.name}</span>
                <span className="tabular-nums text-muted-foreground">
                  {areaText(s.areaM2 / 1e4)} of {areaText(s.watershedM2 / 1e4)}
                  {s.upstream ? ` · ${s.upstream} above` : ''}
                </span>
                <Button
                  size="2xs"
                  variant="ghost"
                  aria-label={`Remove ${s.point.name}`}
                  onClick={() => onRemove(s.point.name)}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => downloadBlob(blob(), FILE_NAME)}>
              <Download /> GeoJSON
            </Button>
            <SaveAsButton size="xs" suggestedName={FILE_NAME} fileType={GEOJSON_TYPE} content={blob} />
          </div>
        </>
      )}
    </SidebarSection>
  )
}
