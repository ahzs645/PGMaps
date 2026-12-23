import { fetchGzipText } from '@/lib/fetchJson'
import { PatchWork } from '../forest-patches/patchWork'
import { analyzePlan } from './planAnalysis'
import { footprintName, type Plan } from './plan'
import { keptWork } from './readyUnit'

/** Stays between calculations, so one edit only joins again the openings that edit touches. */
const workFor = keptWork(async (path) => JSON.parse(await fetchGzipText(path)))

/** Runs every schedule's patch calculation off the page's thread. */
self.onmessage = async ({
  data: { id, plan, shown },
}: MessageEvent<{ id: number; plan: Plan; shown: { schedule: string; year: number } }>) => {
  try {
    const work = await workFor(plan.area, plan.baseline.length, () => new PatchWork())
    self.postMessage({ id, result: analyzePlan(plan, shown, work) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The patch calculation failed.'
    // The engine names footprints by their internal ids; give the planner the names they chose.
    self.postMessage({ id, error: message.replace(/\b[db]:[\w-]+/g, (part) => `“${footprintName(plan, part)}”`) })
  }
}
