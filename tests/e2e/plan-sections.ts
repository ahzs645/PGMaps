import type { Page } from '@playwright/test'

/** Opens a section of the plan on the Forestry page. */
export const openSection = (page: Page, name: 'Block' | 'Roads' | 'Rules' | 'All blocks' | 'Timber sales') =>
  page
    .getByRole('tablist', { name: 'Plan sections' })
    // The tab's count, where it has one, is part of its name.
    .getByRole('tab', { name: new RegExp(`^${name}( ?\\d+)?$`) })
    .click()
