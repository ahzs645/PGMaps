import type { Page } from '@playwright/test'
import teachingPlan from './fixtures/teaching-plan.json' with { type: 'json' }

/** The same landscape as if its whole reporting unit had been read, which is when shares are held to the targets. */
export const wholeUnitPlan = {
  ...teachingPlan,
  area: {
    ...teachingPlan.area,
    unit: {
      source: 'Made-up unit',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122.9, 53.9],
            [-122.6, 53.9],
            [-122.6, 54.1],
            [-122.9, 54.1],
            [-122.9, 53.9],
          ],
        ],
      },
    },
    baselineRead: { fromYear: teachingPlan.area.startYear - 20, marginMetres: 5000, readOn: '2026-12-23' },
  },
  baseline: teachingPlan.baseline.map((d) => ({ ...d, source: 'DataBC consolidated cutblocks, made-up record' })),
}

/**
 * Opens the small made-up landscape the planner's tests measure against (`samplePlan`, `block-planning/plan.ts`):
 * two past openings and Block 1. The example a person opens is on real ground (`forestry-plan/scenarios.ts`).
 */
export async function openTeachingPlan(page: Page, plan: unknown = teachingPlan) {
  await page.locator('input[aria-label="Open a plan file"]').setInputFiles({
    name: 'Teaching plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  })
  await page.getByTestId('block-planning-start').waitFor({ state: 'detached' })
}
