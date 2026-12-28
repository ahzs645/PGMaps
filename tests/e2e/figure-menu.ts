import type { Locator } from '@playwright/test'

/** The graphs in `scope` that have a report figure on their right-click menu. */
export const graphs = (scope: { locator: (selector: string) => Locator }) => scope.locator('[data-figure-menu]')

/** Right-click a graph and open its report figure. */
export async function openFigure(graph: Locator, label = 'Report figure') {
  await graph.click({ button: 'right' })
  await graph.page().getByRole('menuitem', { name: label, exact: true }).click()
}
