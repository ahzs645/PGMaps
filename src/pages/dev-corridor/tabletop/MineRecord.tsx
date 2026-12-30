import { ArrowUpRight } from 'lucide-react'
import { useMemo } from 'react'
import proj4 from 'proj4'
import { projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useRegister } from '../resources/state/web'
import { group, type Mine as RegisterMine } from '../resources/model'
import { isMine, mines, type Grid, type Mine, type Model, type NodeXY } from './catalogue'
import { corridorData } from '../corridorData'

const mineRecords = corridorData('resources/mines.json')

export const recordLink = (id: Mine, geology = false) =>
  '?view=mining' + (geology ? '&mode=geology' : '') + '&feature=' + mines[id].feature

/** Only a matching provincial record can provide the local return context. Never
 * navigate to an incoming URL or share filters in tabletop QR codes. */
export function miningOrigin(state: unknown, id: Model) {
  if (!isMine(id) || !state || typeof state !== 'object' || !('mining' in state) || typeof state.mining !== 'string')
    return null
  const text = state.mining
  if (!text.startsWith('?') || text.length > 2048) return null
  const params = new URLSearchParams(text)
  if (['view', 'mode', 'feature', 'groups'].some((key) => params.getAll(key).length > 1)) return null
  if (params.get('view') !== 'mining' || params.get('feature') !== mines[id].feature) return null
  const mode = params.get('mode')
  if (mode && mode !== 'mines' && mode !== 'geology') return null
  const geology = mode === 'geology'
  const kinds = geology
    ? ['sedimentary rocks', 'volcanic rocks', 'intrusive rocks', 'Unknown']
    : ['coal', 'copper', 'precious', 'industrial', 'exploration', 'smelter']
  const valid = kinds.map((kind) => group(kind).group)
  if (geology) valid.push('Metamorphic', 'Ultramafic')
  const omitted = params
    .get('groups')
    ?.split('|')
    .filter((label) => valid.includes(label))
  const query = new URLSearchParams(recordLink(id, geology))
  if (omitted?.length) query.set('groups', [...new Set(omitted)].join('|'))
  return '?' + query.toString()
}

/** Keep the regional inventory's published point independent of the model centre.
 * Never clamp a marker to the edge or imply that the crop covers the whole site. */
export function markerPosition(grid: Grid, record: RegisterMine) {
  const definition = projectedCrsDefinition(grid.epsg)
  if (!definition || record.name !== mines[grid.site].name || !record.at?.every(Number.isFinite)) return null
  const [east, north] = proj4('EPSG:4326', definition, record.at)
  const x = (east - grid.west) / grid.step
  const y = (grid.north - north) / grid.step
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const beyond = grid.step * Math.hypot(Math.max(0, -x, x - grid.columns + 1), Math.max(0, -y, y - grid.rows + 1))
  const at: NodeXY | null = beyond > 0 ? null : [x, y]
  return { at, beyond }
}

export function useMineRecord(grid: Grid | null) {
  const { data, error, retry, loading } = useRegister<RegisterMine[]>(grid ? mineRecords : null)
  const record = grid ? data?.find((item) => item.name === mines[grid.site].name) : null
  const marker = useMemo(() => (grid && record ? markerPosition(grid, record) : null), [grid, record])
  return { record, marker, error, retry, loading }
}

export function MineRecord({ grid }: { grid: Grid }) {
  const id = grid.site
  const { record, marker, error, retry, loading } = useMineRecord(grid)
  return (
    <details className="tt-record">
      <summary>2025 mine record</summary>
      {record ? (
        <>
          <strong>{record.product}</strong>
          <p>{[record.facility, record.town].filter(Boolean).join(' · ')}</p>
          {record.owner && <p>Recorded owner · {record.owner}</p>}
          {record.rock && <p>Bedrock at the provincial marker · {record.rock}</p>}
          {marker && (
            <p>
              {marker.at
                ? 'Choose Elevation, then “2025 mine marker” in the viewpoint list to locate the published point.'
                : 'The published point is about ' + (marker.beyond / 1000).toFixed(1) + ' km outside this crop.'}
            </p>
          )}
          <p>NRCan 900A and BC Geological Survey. Current operations are unverified.</p>
          <div>
            <Link to={recordLink(id)}>
              Mine map <ArrowUpRight size={13} />
            </Link>
            {record.rock && (
              <Link to={recordLink(id, true)}>
                Bedrock map <ArrowUpRight size={13} />
              </Link>
            )}
          </div>
        </>
      ) : loading ? (
        <p>Loading record…</p>
      ) : (
        <p>
          Mine record unavailable.{' '}
          {error && (
            <Button size="xs" variant="outline" onClick={retry}>
              Retry record
            </Button>
          )}
        </p>
      )}
    </details>
  )
}
