import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { FileFields } from './FileFields'
import type { FileOptions } from './localCloud'

vi.mock('../DisplayControls', () => ({ SELECT: '' }))

const field = (name: string, offset: number, type = 6) => ({ name, offset, type, scale: 1, shift: 0 })
const fields = [
  field('PredInstance_SAT', 30),
  field('PredSemantic_SAT', 34, 1),
  field('PredInstance_FM', 35),
  field('PredScore_FM', 39, 9),
  field('label', 43),
  field('Curvature', 47, 9),
]

it('lists the models it found, and passes on only what someone changes', () => {
  let options: FileOptions = { normalized: false }
  const report = vi.fn((next: FileOptions) => void (options = next))
  function Dialog() {
    const [value, change] = useState<FileOptions>({ normalized: false })
    return (
      <FileFields
        fields={fields}
        options={value}
        onChange={(next) => {
          change(next)
          report(next)
        }}
      />
    )
  }
  let ui!: ReactTestRenderer
  act(() => void (ui = create(<Dialog />)))
  const boxes = () => ui.root.findAllByType(CheckboxField).map(({ props }) => props)
  const selects = () => ui.root.findAllByType(StyledSelect).map(({ props }) => props)
  const text = () => JSON.stringify(ui.toJSON())
  expect(boxes().map(({ label, description, checked }) => [label, description, checked])).toEqual([
    ['ForestMamba', 'PredInstance_FM · with confidence', true],
    ['SegmentAnyTree', 'PredInstance_SAT · with tree parts', true],
  ])
  expect(text()).toContain('label, Curvature')
  // Untouched, the reader decides by the same names.
  expect(report).not.toHaveBeenCalled()

  act(() => boxes()[1].onCheckedChange(false))
  expect(options.segments).toEqual([35])
  expect(text()).toContain('PredInstance_SAT, PredSemantic_SAT, label, Curvature')
  // Measurements are not offered as IDs.
  expect(text()).not.toContain('"children":["Curvature"]')
  act(() => selects()[0].onChange({ target: { value: '43' } }))
  expect(options.segments).toEqual([35, 43])
  expect(boxes().map(({ label, checked }) => [label, checked])).toEqual([
    ['ForestMamba', true],
    ['SegmentAnyTree', false],
    ['label', true],
  ])
  act(() =>
    selects()
      .at(-1)!
      .onChange({ target: { value: '-1' } }),
  )
  expect(options.groundId).toBe(-1)
})
