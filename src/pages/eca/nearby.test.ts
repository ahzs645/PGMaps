import { expect, it } from 'vitest'
import type { Match } from './boundaries'
import { basinsToMeasure } from './nearby'

const match = (name: string, inside: number) => ({ name, inside }) as Match

it('measures every assessment watershed a block has a real part in, so a cut counts in each', () => {
  const main = match('Assessment watershed · A', 20)
  const part = match('Assessment watershed · B', 5)
  const sliver = match('Assessment watershed · C', 0.4)
  expect(basinsToMeasure([sliver, part, main])).toEqual([main, part])
  expect(basinsToMeasure([sliver])).toEqual([sliver])
})

it('falls back on one other boundary where no assessment watershed was read', () => {
  const [small, large] = [match('Named basin · A', 3), match('Named basin · B', 9)]
  expect(basinsToMeasure([small, large])).toEqual([large])
})
