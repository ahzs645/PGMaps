import { useNavigate } from 'react-router-dom'
import { ArrowRight, FileText, Layers, MapPinned, Route, Upload } from 'lucide-react'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { TIMBER_SALES_MAP } from '../forestryLinks'

/** The ways into a plan. Whichever comes first, the rest of the checks open once a block has a year. */
export function Start({ projectId }: { projectId?: string }) {
  const navigate = useNavigate()
  const planner = FORESTRY_PLANNERS.blocks.href
  const ways = [
    {
      name: 'Find ground to log',
      detail: 'See what is left of an operating area once private land, old growth and logged ground come out.',
      icon: MapPinned,
      open: () => navigate('/dev/forestry/open-ground'),
    },
    {
      name: 'Draw or import blocks',
      detail: 'Sketch a boundary or bring GeoJSON, then set the harvest year.',
      icon: Layers,
      open: () => navigate(planner, { state: { projectId, forestryStep: 'blocks' } }),
    },
    {
      name: 'Start with a road',
      detail: 'Design the access first, then add it here with any blocks drawn beside it.',
      icon: Route,
      open: () => navigate(FORESTRY_PLANNERS.road.href + '?start=new'),
    },
    {
      name: 'Bring blocks and roads from files',
      detail: 'Open shapefiles or GeoJSON of both in the cutblock editor and send the blocks on.',
      icon: Upload,
      open: () => navigate('/dev/forestry/cutblock-editor'),
    },
    {
      name: 'Find a timber sale',
      detail: 'Pick a scheduled BC Timber Sales block and plan from its boundary.',
      icon: FileText,
      open: () => navigate(TIMBER_SALES_MAP),
    },
  ]
  return (
    <div>
      <h2 className="text-xl font-semibold">What do you have so far?</h2>
      <ul className="mt-2 divide-y">
        {ways.map(({ name, detail, icon: Icon, open }) => (
          <li key={name}>
            <button
              type="button"
              aria-label={name}
              onClick={open}
              className="flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="flex-1 text-sm font-semibold">
                {name}
                <span className="block text-xs font-normal text-muted-foreground">{detail}</span>
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="mt-2 text-sm font-medium text-primary underline"
        onClick={() => navigate(planner, { state: { projectId } })}
      >
        Open block planning
      </button>
    </div>
  )
}
