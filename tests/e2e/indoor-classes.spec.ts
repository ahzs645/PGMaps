import { expect } from '@playwright/test'
import { test } from './indoor-browser'
import { choose } from './styled-select'

const path = '/dev/indoor-maps/classes'
test.setTimeout(120_000)
test('the real campus clock, week grid and map share a classroom', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/unbc-schedule/')) requested.push(new URL(r.url()).pathname)
  })
  await page.clock.setFixedTime(new Date('2027-01-08T21:45:00Z'))
  await page.goto('/dev/indoor-maps/?room=08-457&floor=4')
  const classes = page.getByRole('link', { name: 'Classes in 08-457' })
  await expect(classes).toBeVisible({ timeout: 60000 })
  expect(requested).toEqual([])
  await classes.click()
  await expect(page.getByText('65 min left')).toBeVisible()
  await expect(page.getByText('CPSC 101 · L1').first()).toBeVisible()
  expect(requested.some((p) => p.includes('catalogue'))).toBe(false)
  await page.getByRole('button', { name: 'Semester', exact: true }).click()
  await expect(page.getByText('7 meetings · 2 courses')).toBeVisible()
  await page.getByRole('button', { name: /Fri · 14:00–16:00/ }).click()
  await expect(page.getByText('1 meeting · 1 course')).toBeVisible()
  await page.getByRole('button', { name: 'Course description' }).click()
  await expect(page.getByRole('link', { name: 'UNBC course catalogue' })).toBeVisible()
  await page.getByRole('link', { name: 'Show 08-457 on map' }).first().click()
  await expect(classes).toBeVisible({ timeout: 60000 })
  await classes.click()
  await expect(page.getByText('7 meetings · 2 courses')).toBeVisible()
  expect(await page.pageErrors()).toEqual([])
})

test('a phone can change semester, find an old lecture and distinguish its exam', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(path + '?term=202701')
  await choose(page.locator('[data-select-trigger][aria-label="Semester"]'), { value: '200501' })
  await page.getByLabel('Search rooms and courses').fill('ANTH 101')
  await expect(page).toHaveURL(/term=200501/)
  await expect(page.getByRole('link', { name: 'Show 08-166 on map' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Exams only' }).click()
  await expect(page.getByRole('link', { name: 'Show 06-213 on map' }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.goto(path + '?date=2012-01-16&time=12:30')
  await expect(page.getByText(/missing from the schedule archive/)).toBeVisible()
  expect(await page.pageErrors()).toEqual([])
})
