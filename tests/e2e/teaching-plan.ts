import type { Page } from '@playwright/test'
import teachingPlan from './fixtures/teaching-plan.json' with { type: 'json' }

/**
 * Opens the small made-up landscape the planner's tests measure against (`samplePlan`, `block-planning/plan.ts`):
 * two past openings and Block 1. The example a person opens is on real ground (`forestry-plan/scenarios.ts`).
 */
export async function openTeachingPlan(page: Page) {
  await page.locator('input[aria-label="Open a plan file"]').setInputFiles({
    name: 'Teaching plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(teachingPlan)),
  })
  await page.getByTestId('block-planning-start').waitFor({ state: 'detached' })
}
