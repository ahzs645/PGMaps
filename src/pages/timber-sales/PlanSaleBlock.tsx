import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'

interface Props {
  /** Absent where the schedule gives no licence number. */
  licence: string | null
  block: string
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
}

/** Both sale maps have the original schedule rings. Stage those and the licence the block is sold under,
 * never the authority, the auction details or a year inferred from the auction. Block planning asks before adding. */
export function PlanSaleBlock({ licence, block, geometry }: Props) {
  const navigate = useNavigate()
  const name = `${licence ?? 'Unspecified'} · Block ${block}`
  const candidateBlock = useMemo(() => {
    const { type, coordinates } = geometry
    const candidate = {
      name,
      geometry: { type, coordinates },
      source: `DataBC · BCTS sales schedule · ${name}`,
      ...(licence ? { sale: licence } : {}),
    }
    // Keep the navigation entry small. Never simplify a boundary to make it fit.
    return JSON.stringify(candidate).length <= 300_000 ? candidate : null
  }, [name, licence, geometry])

  if (!candidateBlock)
    return (
      <p className="text-xs text-muted-foreground">
        Boundary too large to transfer. Import the full polygon as GeoJSON in Block planning.
      </p>
    )
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Open in Block planning · ${name}`}
      onClick={() => navigate(FORESTRY_PLANNERS.blocks.href, { state: { candidateBlock } })}
    >
      Open in Block planning
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Button>
  )
}
