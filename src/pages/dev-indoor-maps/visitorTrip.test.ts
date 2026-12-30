import { expect, it } from 'vitest'
import { withClosures } from './closureLink'
import { shippedRules } from './shippedRules'
import { campus, failedWorker, room, view, worker } from './visitorNetwork.testing'
import { visitorTrip } from './visitorTrip'
import type { TripRequest } from './planTrip'

const go = (options: Partial<TripRequest> = {}, signal = new AbortController().signal) =>
  visitorTrip(
    {
      view,
      campus,
      worker,
      from: campus.network.anchor('P01'),
      to: room('05-161'),
      profile: 'walk',
      outside: true,
      rules: shippedRules,
      ...options,
    },
    signal,
  )
const shut = {
  from: room('10-2014'),
  to: room('10-3012'),
  outside: false,
  rules: withClosures(shippedRules, [{ lift: 'Lift 10 West' }]),
}
it('keeps the modelled 50 mm sill for the access editor, clear of visitor instructions', async () => {
  const trip = await go({ from: room('04-126'), to: room('09-200'), profile: 'nosteps', outside: false })
  expect(trip.metres).toBeCloseTo(145.4, 1)
  expect(trip.checks).toContain('The west entrance to Building 09 has a 50 mm threshold.')
  expect(trip.warnings.join(' ')).not.toMatch(/50 mm|verify access on site/i)
  expect(trip.notices.map(({ text }) => text).join(' ')).not.toMatch(/50 mm|verify access on site/i)
})

it('compares two legal entrances, keeping measured distances in both directions', async () => {
  const trip = await go()
  expect(trip.metres).toBeCloseTo(303, 1)
  expect(trip.overview!.outsideMetres).toBeCloseTo(294.3, 1)
  expect(trip.alternative).toMatchObject({ doors: ['06-201'], shelter: true, label: '202 m less outside' })
  expect(trip.alternative?.current).toEqual({ label: 'Standard route', outside: '294.3 m outside', via: 'Door 05-165' })
  expect(trip.alternative!.metres).toBeCloseTo(320.7, 1)
  expect(trip.alternative!.outside).toBeCloseTo(92.6, 1)
  const winter = await go({ shelter: true })
  expect(winter.alternative).toMatchObject({ doors: ['05-165'], shelter: false, label: '18 m shorter' })
  expect(winter.alternative?.current.via).toBe(trip.alternative!.via)
  expect(winter.metres).toBe(trip.alternative!.metres)
  const back = await go({ from: room('05-161'), to: campus.network.anchor('P01'), shelter: true })
  expect(back.overview!.outsideMetres).toBeCloseTo(winter.overview!.outsideMetres, 1)
})
it('never offers an excluded door, invents an accessible outdoor walk or compares an unchecked fallback', async () => {
  const trip = await go({ excludedEntrances: new Set(['06-201']), shelter: true })
  expect(trip.overview?.doors.map((d) => d.name)).not.toContain('06-201')
  expect(trip.alternative?.doors ?? []).not.toContain('06-201')
  await expect(go({ profile: 'nosteps', shelter: true })).rejects.toThrow('Outdoor grades')
  expect((await go({ worker: undefined })).alternative).toBeUndefined()
  await expect(go(shut, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
})
it('explains a link restriction only when it changed this walk', async () => {
  const detour = await go(shut)
  expect(detour.detour).toContain('This link avoids Lift 10 West')
  expect(detour.detour).toContain('80.9 m')
  expect((await go({ ...shut, rules: shippedRules })).detour).toBeUndefined()
  await expect(go({ ...shut, worker: undefined })).rejects.toThrow('Cannot check')
})
it('will not send a visitor through a closed lift if the rules worker fails to start', async () => {
  for (const local of [false, true]) {
    const rules = withClosures(shippedRules, [local ? { lift: 'Lift 10 West', local: true } : { lift: 'Lift 10 West' }])
    await expect(go({ ...shut, rules, worker: failedWorker })).rejects.toThrow('Cannot check indoor closures')
    await expect(go({ rules, worker: failedWorker })).rejects.toThrow('Cannot check indoor closures')
  }
  const ordinary = await go({ ...shut, worker: failedWorker, rules: shippedRules })
  expect(ordinary.metres).toBeCloseTo(46.6, 1)
})
it('describes a personal lift exclusion as a choice and leaves campus rules unchanged', async () => {
  const usual = await go({ ...shut, rules: shippedRules })
  const personal = await go({ ...shut, rules: withClosures(shippedRules, [{ lift: 'Lift 10 West', local: true }]) })
  expect(personal.detour).toBe('You chose to avoid Lift 10 West for this trip. This adds 80.9 m to the usual route.')
  expect(personal.metres - usual.metres).toBeCloseTo(80.9, 1)
  expect((await go({ ...shut, rules: shippedRules })).metres).toBe(usual.metres)
})
