import { Link } from 'react-router-dom'
import { Download, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CollapsibleSection, KeyValueRows, MapSwatch } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { PARTIAL_VALID_PERCENT, type CatalogueAcquisition } from '@/lib/lidar/stacCatalogue'
import { LIDAR_BASE } from '../workspaceTools'
import { bytesText, datesText, fileListName, fileListText, streamLink } from './catalogueView'

/** Tiles listed with their links; the file list (.txt) holds every one. */
const LISTED_TILES = 40
const count = (n: number) => n.toLocaleString(DEFAULT_LOCALE)

function cellsText(cells: number[]) {
  return cells.length ? cells.map((cell) => `${cell} m`).join(', ') : ''
}

/** One delivery over the area: when it was flown, what it left, and every file's link. */
export function AcquisitionCard({
  acquisition: a,
  colour,
  selected,
  onSelect,
}: {
  acquisition: CatalogueAcquisition
  colour: string
  selected: boolean
  onSelect: () => void
}) {
  const title =
    a.delivery === 'albers 2 m' ? 'Provincial 2 m DEM mosaic (BC Albers)' : `${a.year ?? ''} · ${a.delivery}`
  const tiles = new Map<string, { dem?: string; dsm?: string; laz?: string; copc?: string; valid?: number | null }>()
  for (const tile of a.dem)
    tiles.set(tile.maptile ?? tile.id, { dem: tile.dem.href, dsm: tile.dsm?.href, valid: tile.validPercent })
  for (const tile of a.pointclouds) {
    const key = tile.maptile ?? tile.id
    tiles.set(key, { ...tiles.get(key), laz: tile.laz.href, copc: tile.copc?.href })
  }
  const listed = [...tiles.entries()].slice(0, LISTED_TILES)
  return (
    <div
      className={`space-y-2 rounded-md border p-2 ${selected ? 'border-primary bg-primary/5' : 'border-border'}`}
      data-delivery={a.delivery}
    >
      <div className="flex items-start gap-2">
        <MapSwatch color={colour} className="mt-1" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{title}</div>
          <div className="text-xs text-muted-foreground">Flown {datesText(a)}</div>
        </div>
      </div>
      <KeyValueRows
        rows={[
          a.dem.length > 0 && {
            label: 'DEM tiles',
            value: `${count(a.dem.length)} · ${cellsText(a.cellsM)} · ${bytesText(a.demBytes)}`,
          },
          a.dem.length > 0 && {
            label: 'DSM',
            value: a.dsmTiles ? `${count(a.dsmTiles)} of ${count(a.dem.length)} tiles` : 'none published',
          },
          a.partialTiles > 0 && {
            label: 'Partly empty',
            value: `${count(a.partialTiles)} DEM ${a.partialTiles === 1 ? 'tile' : 'tiles'} under ${PARTIAL_VALID_PERCENT}% data`,
          },
          a.pointclouds.length > 0 && {
            label: 'Point clouds',
            value: `${count(a.pointclouds.length)} LAZ · ${bytesText(a.lazBytes)}`,
          },
          a.points.known > 0 && {
            label: 'Points',
            value: `${(a.points.total / 1e6).toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 })} million${
              a.points.known < a.points.of ? ` in ${a.points.known} of ${a.points.of} files` : ''
            }`,
          },
          a.pointclouds.length > 0 && {
            label: 'COPC (streams)',
            value: a.copcTiles
              ? `${count(a.copcTiles)} of ${count(a.pointclouds.length)} · ${bytesText(a.copcBytes)}`
              : 'none',
          },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={selected ? 'default' : 'outline'} onClick={onSelect}>
          <MapPin aria-hidden="true" />
          {selected ? 'Shown on the map' : 'Show on the map'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => downloadText(fileListText(a), fileListName(a))}
          aria-label={`File list for ${title}`}
        >
          <Download aria-hidden="true" />
          File list (.txt)
        </Button>
      </div>
      <CollapsibleSection label={`Files (${count(tiles.size)} tiles)`} collapseOn="always">
        <ul className="space-y-1 text-xs">
          {listed.map(([key, tile]) => (
            <li key={key} className="flex flex-wrap items-center gap-x-2">
              <span className="font-mono">{key}</span>
              {tile.valid != null && tile.valid < PARTIAL_VALID_PERCENT && (
                <span className="text-muted-foreground">{tile.valid.toFixed(0)}% data</span>
              )}
              {tile.dem && <ExternalLink href={tile.dem}>DEM</ExternalLink>}
              {tile.dsm && <ExternalLink href={tile.dsm}>DSM</ExternalLink>}
              {tile.laz && <ExternalLink href={tile.laz}>LAZ</ExternalLink>}
              {tile.copc && (
                <Link
                  className="text-primary underline-offset-2 hover:underline"
                  to={streamLink(LIDAR_BASE, tile.copc)}
                >
                  Stream COPC in 3D
                </Link>
              )}
            </li>
          ))}
        </ul>
        {tiles.size > LISTED_TILES && (
          <p className="mt-1 text-xs text-muted-foreground">
            The first {LISTED_TILES} of {count(tiles.size)}; the file list holds every one.
          </p>
        )}
      </CollapsibleSection>
    </div>
  )
}
