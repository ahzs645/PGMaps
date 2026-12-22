import { lazy, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { PlanLinkContext, type PlanDesign, type PlanInvite } from '@/components/forestry/PlanLink'
import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import type { Check, CheckRequest } from './selection'

// Only an explicit trip from a forestry plan needs the saved-plan reader. Keep it out of
// ordinary tool loads, including the offline and standalone designers.
const Transfer = lazy(() => import('./Transfer'))
const PLAN_DATABASE = 'pgmaps-block-planning'
// History entries hold a copy. The road engine's longest centreline stays under this.
const MAX_DESIGN_CHARACTERS = 2_000_000

/** Ask the browser whether a plan was ever saved here, without loading the planner to find out. */
async function hasPlan() {
  const list = await globalThis.indexedDB?.databases?.()
  return Boolean(list?.some((db) => db.name === PLAN_DATABASE))
}

/** An ordinary visit: the tool stays separate, and may invite the plan's working block or send work to the plan. */
function OwnVisit({ tool }: { tool: Check }) {
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const [found, setFound] = useState<{ invite: PlanInvite; request: CheckRequest } | null>(null)
  useEffect(() => {
    let live = true
    void hasPlan()
      .then((held) => (held && live ? import('./invite') : null))
      .then((reader) => reader?.findInvite(tool))
      .then((result) => live && result && setFound(result))
      // Without a readable plan the tool works exactly as it does on its own.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [tool])
  const link = useMemo(
    () => ({
      invite: found?.invite,
      accept: () => {
        if (found) navigate({ pathname, search, hash }, { state: { forestryRequest: found.request } })
      },
      send: (design: PlanDesign) => {
        if (JSON.stringify(design).length > MAX_DESIGN_CHARACTERS)
          throw Error('This design is too large to send. Export GeoJSON and import it in Block planning.')
        navigate('/dev/forestry', { state: { arrivingDesign: design } })
      },
    }),
    [found, navigate, pathname, search, hash],
  )
  // In the combined workspace a tool always opens on the working block. The request is lost when the host redirects
  // a reload, and a bookmark never had one. An address that carries something of its own is left to say what opens.
  const follows = usePlanWorkspace() !== null && !search && !hash
  useEffect(() => {
    if (follows && found) navigate(pathname, { replace: true, state: { forestryRequest: found.request } })
  }, [follows, found, navigate, pathname])
  return (
    <PlanLinkContext.Provider value={link}>
      <Outlet />
    </PlanLinkContext.Provider>
  )
}

export function ForestryVisit({ tool }: { tool: Check }) {
  const { state } = useLocation()
  const asked = state?.forestryRequest as CheckRequest | undefined
  // Workspace controls may change search parameters and discard location.state, so the first
  // request stays. A new one, accepted from the tool's own card, replaces it.
  const [request, setRequest] = useState(asked)
  if (asked && JSON.stringify(asked) !== JSON.stringify(request)) setRequest(asked)
  return request ? <Transfer key={JSON.stringify(request)} {...request} /> : <OwnVisit tool={tool} />
}
