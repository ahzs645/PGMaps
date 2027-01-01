import { expect, test } from '@playwright/test'

// Use a separate, disposable Chromium profile. Never shim document.modelContext in this test.
test.use({
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--enable-blink-features=WebMCP', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
})

test('Chromium discovers and invokes the booking tools on an example trip', async ({ page }) => {
  test.skip(!process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH, 'Requires a Chrome build with the WebMCP domain')
  test.setTimeout(60000)
  // Capture copies inside the test profile without touching the system clipboard.
  const copies: string[] = []
  await page.exposeFunction('recordCopy', (value: string) => copies.push(value))
  await page.addInitScript(() => {
    const testWindow = window as Window & { recordCopy?: (value: string) => Promise<void> }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: testWindow.recordCopy } })
  })
  await page.goto('/dev/trip-options/')
  await expect(page.getByRole('button', { name: 'Try the example' })).toBeVisible()
  // The experimental domain is newer than Playwright's generated CDP types.
  type Answer = { invocationId: string; status: string; output?: unknown; errorText?: string }
  const session = (await page.context().newCDPSession(page)) as unknown as {
    on(name: 'WebMCP.toolsAdded', handler: (event: { tools: { name: string; frameId: string }[] }) => void): void
    on(name: 'WebMCP.toolResponded', handler: (event: Answer) => void): void
    send(name: 'WebMCP.enable'): Promise<void>
    send(
      name: 'WebMCP.invokeTool',
      params: { frameId: string; toolName: string; input: Record<string, unknown> },
    ): Promise<{ invocationId: string }>
  }
  const tools = new Map<string, string>()
  const answers = new Map<string, Answer>()
  session.on('WebMCP.toolsAdded', ({ tools: added }) => {
    for (const tool of added) tools.set(tool.name, tool.frameId)
  })
  session.on('WebMCP.toolResponded', (answer) => answers.set(answer.invocationId, answer))
  await session.send('WebMCP.enable')
  async function invoke(toolName: string, input: Record<string, unknown> = {}) {
    await expect.poll(() => [...tools.keys()]).toContain(toolName)
    const { invocationId } = await session.send('WebMCP.invokeTool', { frameId: tools.get(toolName)!, toolName, input })
    await expect.poll(() => answers.has(invocationId)).toBe(true)
    const answer = answers.get(invocationId)!
    expect(answer.status, JSON.stringify(answer)).toBe('Completed')
    return answer.output
  }
  await invoke('trip_open', { id: 'example' })
  expect(await invoke('trip_list_bookings')).toMatchObject({
    stillToBook: expect.arrayContaining([expect.objectContaining({ key: 'buy/admission' })]),
  })
  const ticket = page.getByTestId('booking-buy/admission')
  const toggle = ticket.getByRole('button', { name: /Town admission/, expanded: false })
  await expect(toggle).toBeVisible()
  await expect(toggle).not.toContainText('left')
  await ticket.getByRole('button', { name: /Copy Town admission/ }).click()
  await expect.poll(() => copies[0]).toContain('Town admission')
  const stay = page.getByTestId('booking-stay/hotel')
  await stay.getByRole('button', { name: /^Copy / }).click()
  await expect.poll(() => copies[1]).toContain('2 nights')
  expect(copies[1]).not.toContain('Town admission')
  await invoke('trip_set_booking_needed', { key: 'buy/admission', needed: false })
  await expect(page.getByRole('heading', { name: 'No booking needed' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No booking needed' })).toBeVisible()
  expect(await invoke('trip_list_bookings')).toMatchObject({ noBookingNeeded: [{ key: 'buy/admission' }] })
  await ticket.getByRole('button', { name: /Town admission/, expanded: false }).click()
  await ticket.getByRole('button', { name: 'Restore to booking list' }).click()
  await expect(toggle).toBeVisible()
  await toggle.click()
  await ticket.getByRole('button', { name: 'I bought this' }).click()
  await expect(ticket.getByLabel('Paid so far')).toHaveCount(0)
  await ticket.getByRole('button', { name: 'Save purchase' }).click()
  await expect(ticket.getByRole('button', { name: /Paid/ })).toBeVisible()
  expect(await invoke('trip_list_bookings')).toMatchObject({ booked: [{ key: 'buy/admission', paid: 50 }] })

  // A guide is handed in as parts, and shown.
  expect(await invoke('trip_guide_brief', { about: 'Lakes' })).toMatchObject({
    brief: expect.stringContaining('trip-guide'),
  })
  const guide = {
    format: 'trip-guide',
    version: 1,
    id: 'made',
    title: 'Lakes to swim in',
    parts: [{ type: 'note', title: 'Cold water', text: 'Even in July.' }],
  }
  await invoke('trip_add_guide', { guide })
  expect(await invoke('trip_read_guide', { guide: 'made' })).toMatchObject({ parts: [{ type: 'note' }] })
  await expect(page.getByRole('dialog').getByText('Even in July.')).toBeVisible()
})
