import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import { addFeature, reshape, type PlanSeed } from './planDraft'
import { planMaps } from './planMaps'
import { planRows } from './planOnMap'
import { moveCorner, type Shape } from './planOutline'
import { editorMapAtom } from './state/editorView'
import { planAtom, planIdle, planOpenAtom } from './state/plan'
import { letGo, planToolAtom, type PlanTool } from './state/planTool'
import type { XY } from './walking'

export const openMap = (tool: PlanTool) => planMaps.find(({ id }) => id === tool.map) ?? planMaps[0]
const drawnShape = ({ shape, points }: NonNullable<PlanTool['draw']>): Shape =>
  shape === 'line' ? { line: points } : { area: [[...points, points[0]]] }
export const canFinish = ({ draw }: PlanTool) => !!draw && draw.points.length >= (draw.shape === 'line' ? 2 : 3)

/** Choosing, drawing and placing in the campus plan's step, for its panel, its map and the editor's keys. */
export function usePlanActions() {
  const { data: desk } = useRead(useAtomValue(planOpenAtom) ? planAtom : planIdle)
  const act = useAtomSet(planAtom)
  const [tool, setTool] = useAtom(planToolAtom)
  const map = useAtomValue(editorMapAtom)
  const chosen = tool.draw ? undefined : desk?.plan.features.find(({ id }) => id === tool.id)

  /** Opens something, or nothing. `show` brings these places into view. */
  function choose(next: Pick<PlanTool, 'id' | 'building' | 'corner'> = {}, show?: readonly XY[]) {
    act('settle')
    setTool((now) => ({
      ...letGo(now),
      ...next,
      buildings: next.building ? true : next.id ? undefined : now.buildings,
    }))
    if (show?.length) map?.fit(show)
  }
  function add(seed: PlanSeed, shape: Shape) {
    if (!desk) return
    const added = addFeature(desk.plan, seed, shape, openMap(tool))
    act({ edit: () => added.plan })
    // A layer that is switched off comes back with what is drawn in it.
    const own = planRows(openMap(tool), added.plan).filter(({ features }) => features.some(({ id }) => id === added.id))
    setTool((now) => ({ ...now, hidden: now.hidden.filter((row) => !own.some(({ id }) => id === row)) }))
    choose({ id: added.id })
  }
  return {
    desk,
    act,
    tool,
    setTool,
    chosen,
    choose,
    /** Starts one: the next taps on the map draw it. */
    start: (seed: PlanSeed, shape: 'point' | 'line' | 'area') =>
      setTool((now) => ({
        ...letGo(now),
        ...(shape === 'point' ? { tap: { add: seed } } : { draw: { seed, shape, points: [] } }),
      })),
    /** Where a point goes that is added or moved with a tap. */
    put(at: XY) {
      const { tap, corner } = tool
      if (tap && tap !== 'move') return add(tap.add, { point: at })
      if (!tap || !chosen) return
      act({
        edit: (plan) => reshape(plan, chosen.id, (shape) => (corner ? moveCorner(shape, corner, at) : { point: at })),
      })
      choose({ id: chosen.id, corner })
    },
    /** The next corner of what is being drawn. */
    addPoint: (at: XY) =>
      setTool((now) => (now.draw ? { ...now, draw: { ...now.draw, points: [...now.draw.points, at] } } : now)),
    /** Takes back the last corner, or ends the drawing when there is none. */
    takeBack: () =>
      setTool(({ draw, ...now }) =>
        draw?.points.length ? { ...now, draw: { ...draw, points: draw.points.slice(0, -1) } } : now,
      ),
    finish() {
      if (tool.draw && canFinish(tool)) add(tool.draw.seed, drawnShape(tool.draw))
    },
    /** Ends a tap or a drawing that was not wanted. */
    cancel: () => setTool((now) => ({ ...now, draw: undefined, tap: undefined })),
  }
}
export type PlanActions = ReturnType<typeof usePlanActions>
