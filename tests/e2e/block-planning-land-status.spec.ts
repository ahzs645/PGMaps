import { test, expect, type Locator, type Page, type Route } from '@playwright/test'
import { choose } from './styled-select'
import { openAllRules, openReviewView } from './review-views'

/**
 * The sample's Block 1 lies at -122.7701 to -122.7611, 53.99 to 53.995. ParcelMap BC is stubbed with
 * one private parcel round the whole of it; every other layer holds nothing there.
 */
const PARCEL = {
  type: 'Feature',
  properties: {
    PARCEL_FABRIC_POLY_ID: 1,
    PID_FORMATTED: '000-000-001',
    PLAN_NUMBER: 'EPP1',
    PARCEL_CLASS: 'Subdivision',
    PARCEL_STATUS: 'Active',
    OWNER_TYPE: 'Private',
  },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-122.78, 53.985],
        [-122.75, 53.985],
        [-122.75, 54.0],
        [-122.78, 54.0],
        [-122.78, 53.985],
      ],
    ],
  },
}

async function stubDataBc(page: Page, ownerType = 'Private') {
  const asked: string[] = []
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route: Route) => {
    const body = new URLSearchParams(route.request().postData() ?? new URL(route.request().url()).search)
    const layer = body.get('typeNames') ?? ''
    asked.push(layer)
    const features =
      layer === 'pub:WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW' && !Number(body.get('startIndex'))
        ? [{ ...PARCEL, properties: { ...PARCEL.properties, OWNER_TYPE: ownerType } }]
        : []
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features }),
    })
  })
  return asked
}

const question = (review: Locator, start: RegExp) => review.getByRole('combobox', { name: start })

test('Local Government land is offered as private, answers only on Use, and takes FRPA off private land', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const asked = await stubDataBc(page, 'Local Government')
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review' }).click()

  const review = await openAllRules(page)
  const land = review.getByRole('region', { name: 'BC land status of a block' })
  await expect(land).toBeVisible()
  // Before the ground is read, the question says so; where its candidates come from is behind that line's (i).
  await land.getByRole('button', { name: 'Map not read' }).first().click()
  await expect(page.getByText(/Read On this ground/).first()).toBeVisible()
  const source = page.getByRole('link', { name: 'Parcels by owner type (ParcelMap BC)', exact: true })
  await expect(source).toHaveAttribute(
    'href',
    'https://catalogue.data.gov.bc.ca/dataset/4cf233c2-f020-4f7a-9b87-1923252fbc24',
  )
  await page.keyboard.press('Escape')

  // Read the ground: the parcel, and the reserves and treaty land, which hold nothing here.
  await openReviewView(page, 'Land')
  const ground = page.getByTestId('block-planning-ground')
  await ground.getByRole('button', { name: 'Read the instruments on this ground' }).click()
  const context = ground.getByTestId('block-planning-ground-context')
  // The review is dated 17 November 2026, before today: the ground is read as it stood then, and says which layers keep no dates.
  await expect(ground.getByTestId('block-planning-ground-dated')).toContainText(
    'Read as the ground stood on 2026-11-17',
  )
  await expect(ground.getByTestId('block-planning-ground-dated')).toContainText("Today's map, not dated")
  await expect(context).toContainText('Indian reserves (Canada Lands Survey): none mapped on the footprint')
  await expect(context).toContainText('First Nations treaty lands: none mapped on the footprint')
  expect(asked).toContain('pub:WHSE_ADMIN_BOUNDARIES.CLAB_INDIAN_RESERVES')

  // The offer is a candidate: nothing is answered until Use.
  await openReviewView(page, 'Questions')
  const landOffer = land.getByTestId('land-offer-land')
  await expect(landOffer).toContainText('Private land')
  // What the offer rests on is behind its (i); a click pins it.
  await landOffer.getByRole('button', { name: 'What the mapped answer rests on' }).click()
  await expect(page.getByText(/ParcelMap BC owner type: Local Government/)).toBeVisible()
  await expect(page.getByText(/PID 000-000-001/).filter({ visible: true }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(land, /^What land is the block on\?/)).toHaveText(/Not answered/)
  await landOffer.getByRole('button', { name: 'Use' }).click()
  // Answered, it moves to the answered list, its evidence the read it rests on. The licence area,
  // read by the reach rules and by the area-based licences' exclusive rights, is asked beside it.
  await expect(question(land, /^Is the block in the area of an area-based licence/)).toHaveText(/Not answered/)
  await expect(question(land, /^What land is the block on\?/)).toHaveText(/Private land/)

  const licenceOffer = land.getByTestId('land-offer-licence-area')
  await expect(licenceOffer).toContainText('None of these')
  await licenceOffer.getByRole('button', { name: 'Use' }).click()
  // With both answered, the shared questions fold into the answered list.
  await expect(land.getByRole('button', { name: /^Whole block 2 answered/ })).toBeVisible()
  await expect(question(land, /^Is the block in the area of an area-based licence/)).toHaveCount(0)

  await choose(question(land, /^Is the block’s private land private managed forest land/), 'No')
  await choose(question(land, /^Is any timber on the block’s private land reserved/), 'No')
  await choose(question(land, /^Is the block’s private land adjacent to Crown land/), 'Yes')

  await expect(land).toContainText('FRPA’s forest practices do not reach this private land')
  await expect(land).toContainText('Private land beside Crown land: ascertain the boundaries')
  await expect(land).toContainText('Timber from private land carries that land’s timber mark')
  // FRPA's reach is settled as not triggered; four findings, and nothing left to answer. Outside an
  // area-based licence its holder's exclusive right does not apply.
  await expect(land).toContainText(
    '3 need review · 1 says a law applies · 0 need an answer · 3 not triggered · 5 do not apply',
  )

  // The review is listed by kind of instrument. Land status's WLPPR rule continues under Regulations,
  // and policy and letters raise nothing: they stand beside the findings they inform.
  const kinds = review.getByTestId('review-kind')
  await expect(kinds.locator('h4')).toHaveText(['Acts', 'Regulations', 'Orders', 'Policy and letters'])
  await expect(kinds.filter({ has: page.locator('h4', { hasText: 'Acts' }) })).toContainText(
    'rules also under Regulations',
  )
  const policy = review.locator('[data-testid="review-kind"][data-kind="policy"]')
  await expect(policy).toContainText('bind nobody on their own and raise no finding')
  await expect(policy.getByTestId('review-beside-findings')).toBeVisible()
})

test('First Nations ownership without reserve or treaty coverage offers no land and asks for title evidence', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubDataBc(page, 'First Nations')
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review' }).click()
  const review = await openAllRules(page)
  const land = review.getByRole('region', { name: 'BC land status of a block' })
  await openReviewView(page, 'Land')
  await page
    .getByTestId('block-planning-ground')
    .getByRole('button', { name: 'Read the instruments on this ground' })
    .click()
  const landOffer = land.getByTestId('land-offer-land')
  await openReviewView(page, 'Questions')
  await expect(landOffer).toContainText('First Nations ownership')
  await expect(landOffer).toContainText('the title decides whether this is private land')
  await expect(landOffer).toContainText('no land is offered')
  await expect(landOffer.getByRole('button', { name: 'Use' })).toHaveCount(0)
  await expect(question(land, /^What land is the block on\?/)).toHaveText(/Not answered/)
})
