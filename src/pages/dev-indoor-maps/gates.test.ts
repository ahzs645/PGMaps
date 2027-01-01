import { expect, it } from 'vitest'
import { gateIsOpen, momentOf, readGateChoice } from './gates'
import { parseHours } from './openHours'

const hours = parseHours({
  week: { tue: [['09:00', '16:00']], wed: [['09:00', '16:00']] },
  source: 'https://example.org/',
  checked: '2026-12-27',
})
const at = (time: string) => gateIsOpen('hours', hours, momentOf(time))

it('goes by the hours of its shop, by the clock of the campus', () => {
  expect(at('2026-12-22T09:16:00')).toBe(true)
  expect(at('2026-12-22 08:59:30')).toBe(false)
  expect(at('2026-12-23T07:21')).toBe(false)
  // The same minute, written for another zone.
  expect(at('2026-12-22T17:16:00Z')).toBe(true)
})
it('is open where nothing is known', () => {
  for (const time of [undefined, '', 'some day']) expect(gateIsOpen('hours', hours, momentOf(time))).toBe(true)
  expect(gateIsOpen('hours', undefined, new Date(0))).toBe(true)
})
it('is as somebody chose, whatever the hour', () => {
  const noon = momentOf('2026-12-22T12:00')
  expect([gateIsOpen('shut', hours, noon), gateIsOpen('open', hours, undefined)]).toEqual([false, true])
  expect(['open', 'shut', 'ajar', null].map(readGateChoice)).toEqual(['open', 'shut', 'hours', 'hours'])
})
