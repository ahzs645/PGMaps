/**
 * The plan open in the planner (`docs/state-atoms.md`, **A page's state**). The page's registry
 * starts it with the plan read from this browser (`BlockPlanner`'s `ToolState`), and every change
 * still goes through `edits.ts`: `set(planAtom, (plan) => edit(plan, …))`.
 */
import { Atom } from 'effect/reactivity'
import { emptyPlan, type Plan } from '../plan'

export const planAtom = Atom.make<Plan>(emptyPlan()).pipe(Atom.keepAlive, Atom.withLabel('block-planning:plan'))
