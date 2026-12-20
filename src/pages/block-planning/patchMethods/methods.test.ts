import { expect, it } from 'vitest'
import { readPresets, scopeDescription, scopeNotice, standard } from './methods'

it('keeps regional references with saved methods and still reads unscoped methods', () => {
  const method = { name: 'Local rules', rules: standard }
  const scope = { district: 'Mackenzie', order: 'Order 1', plan: 'Plan 2', from: 2025, until: 2030 }
  const [legacy, current] = readPresets([method, { ...method, name: 'Local 2025', scope }])
  expect(legacy.scope).toBeUndefined()
  expect(scopeNotice(legacy.scope, 'Mackenzie', 2031)).toBe('')
  expect(scopeDescription(current.scope)).toBe('Mackenzie · Order 1 · Plan 2 · 2025–2030')
  expect(scopeNotice(current.scope, 'mackenzie', 2025)).toBe('')
  expect(scopeNotice(current.scope, 'Mackenzie', 2030)).toBe('')
  expect(scopeNotice(current.scope, 'Mackenzie', 2031)).toContain('Outside')
  expect(scopeNotice(current.scope, 'Prince George', 2025)).toContain('district')
  expect(() => readPresets([{ ...method, scope: { ...scope, from: 2031 } }])).toThrow()
})
