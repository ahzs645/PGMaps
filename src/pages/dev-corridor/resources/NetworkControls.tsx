import { Dam, Network as GridIcon, UtilityPole, Wind } from 'lucide-react'
import { ToggleRow } from '@/components/ui/toggle-row'
import { fmt, type Energy, type Grid } from './model'
import { shows, toggleStructure, type Network } from './network'

export function NetworkControls({
  view,
  inventory,
  grid,
  routes,
  toggle,
  select,
}: {
  view: Network
  inventory: Energy
  grid: Grid | null
  routes: boolean
  toggle: () => void
  select: (next: Network) => void
}) {
  return (
    <section className="rc-network" aria-label="Existing grid layers">
      <ToggleRow
        icon={GridIcon}
        active={!!view}
        label="Existing grid"
        aria-label="Existing grid"
        description="Layer turbines and dams over plants"
        trailing={view ? 'On' : 'Off'}
        onClick={() => select(view ? null : '1')}
      />
      {view && (
        <>
          <div className="grid grid-cols-2 gap-1">
            <ToggleRow
              icon={Wind}
              active={shows(view, 'turbines')}
              label={fmt(inventory.turbines.length) + ' turbines'}
              aria-label="Wind turbines"
              description="NRCan · 2025"
              tone="teal"
              onClick={() => select(toggleStructure(view, 'turbines'))}
            />
            <ToggleRow
              icon={Dam}
              active={shows(view, 'dams')}
              label={fmt(inventory.dams.length) + ' dams'}
              aria-label="Large dams"
              description="≥ 15 m · Dec 2026"
              tone="amber"
              onClick={() => select(toggleStructure(view, 'dams'))}
            />
          </div>
          <ToggleRow
            icon={UtilityPole}
            label="Transmission lines"
            aria-label="Transmission lines"
            trailing={grid ? fmt(grid.km) + ' km' : routes ? 'On' : 'Off'}
            active={routes}
            onClick={toggle}
          />
          <p className="rc-muted">
            The MW total and source filters cover plants only. Gold crests mark dams. Rotors show individual turbines
            where space allows. Zoom in to separate nearby symbols or search all visible registers below.
          </p>
        </>
      )}
    </section>
  )
}
