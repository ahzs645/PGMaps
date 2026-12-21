import type { Page } from '@playwright/test'

/** The open step's settings in a tool on the shared ribbon (`StepWorkspace`): the task pane, or the sheet on a phone. */
export const steps = (page: Page, tool: string) => page.getByTestId(tool + '-steps')

/** Open a ribbon tab with its settings, which some tools and every phone keep closed until asked. */
export async function openTab(page: Page, name: string) {
  // On a phone the open sheet covers the tabs.
  const close = page.getByRole('dialog').getByTitle('Close task pane')
  if (await close.count()) await close.click()
  await page.getByRole('tablist', { name: 'Ribbon tabs' }).getByRole('tab', { name, exact: true }).click()
  const open = page.getByRole('button', { name: 'All settings' })
  if (await open.count()) await open.click()
}

/** `openTab` for a step tool, once its settings are on the page. */
export async function openStep(page: Page, tool: string, name: string) {
  await openTab(page, name)
  await steps(page, tool).waitFor()
}
