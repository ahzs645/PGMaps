import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { FormField, NullableNumberField, NumberField, SelectField, StyledSelect } from './form-field'
import { AppSelect } from './select'
import { provideWindowTimers } from '@/lib/testing/windowTimers'

// Radix Select clears a timer through `window` when it unmounts (`src/lib/testing/windowTimers.ts`).
provideWindowTimers()

describe('shared field interactions', () => {
  it('keeps a unitless numeric input directly inside its label and deduplicates its help reference', () => {
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<NumberField label="Station (m)" value={2} onValueChange={vi.fn()} hint="Station along the road" />)
    })
    const root = view!.root,
      input = root.findByType('input')
    expect(input.parent?.type).toBe('label')
    expect(input.parent?.findAllByType('span')[0].children).toEqual(['Station (m)'])
    const helpId = input.props['aria-describedby']
    expect(helpId.split(/\s+/)).toHaveLength(1)
    expect(root.findByProps({ id: helpId }).children).toEqual(['Station along the road'])
    act(() => view!.unmount())
  })

  it('retains the flex row for a unit or an explicitly styled row', () => {
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<NumberField label="Length" value={2} onValueChange={vi.fn()} unit="m" />)
    })
    expect(view!.root.findByType('input').parent?.type).toBe('span')
    expect(
      view!.root
        .findByType('input')
        .parent?.findAllByType('span')
        .some((span) => span.children.length === 1 && span.children[0] === 'm'),
    ).toBe(true)
    act(() => {
      view!.update(<NumberField label="Length" value={2} onValueChange={vi.fn()} rowClassName="mt-1" />)
    })
    expect(view!.root.findByType('input').parent?.props.className).toContain('mt-1')
    act(() => view!.unmount())
  })

  it('preserves source precision when a field is focused and blurred without editing', () => {
    const onValueChange = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<NumberField label="Source value" value={0.123456789} onValueChange={onValueChange} />)
    })
    const input = view!.root.findByType('input')
    expect(input.props.value).toBe('0.123456789')
    act(() => input.props.onBlur())
    expect(onValueChange).not.toHaveBeenCalled()
    act(() => view!.unmount())
  })

  it('steps an out-of-bounds draft before clamping the final value', () => {
    const onValueChange = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <NumberField
          label="Road offset"
          value={2}
          onValueChange={onValueChange}
          min={0}
          max={10}
          stepMode="increment"
        />,
      )
    })
    const input = () => view!.root.findByType('input')
    act(() => input().props.onChange({ target: { value: '-5' } }))
    act(() => input().props.onKeyDown({ key: 'ArrowUp', preventDefault: vi.fn() }))
    expect(onValueChange).toHaveBeenLastCalledWith(0)
    act(() => view!.unmount())
  })

  it('lets the browser apply native arrow steps and receives the resulting change normally', () => {
    const onValueChange = vi.fn(),
      preventDefault = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <NumberField label="Native diameter" value={0.15} onValueChange={onValueChange} min={0.1} step={0.1} />,
      )
    })
    const input = () => view!.root.findByType('input')
    act(() => input().props.onKeyDown({ key: 'ArrowDown', preventDefault }))
    expect(preventDefault).not.toHaveBeenCalled()
    expect(onValueChange).not.toHaveBeenCalled()
    // The actual browser aligns 0.15 to the min/step grid and dispatches change.
    act(() => input().props.onChange({ target: { value: '0.1' } }))
    expect(onValueChange).toHaveBeenLastCalledWith(0.1)
    act(() => view!.unmount())
  })

  it('keeps required drafts editable, clamps on commit and accepts an external reset', () => {
    const onValueChange = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(<NumberField label="Length" value={2} onValueChange={onValueChange} min={1} max={10} />)
    })
    const input = () => view!.root.findByType('input')
    act(() => input().props.onChange({ target: { value: '' } }))
    expect(onValueChange).not.toHaveBeenCalled()
    expect(input().props.value).toBe('')
    act(() => input().props.onChange({ target: { value: '15' } }))
    expect(onValueChange).not.toHaveBeenCalled()
    act(() => input().props.onBlur())
    expect(onValueChange).toHaveBeenLastCalledWith(10)
    act(() => view!.update(<NumberField label="Length" value={4} onValueChange={onValueChange} min={1} max={10} />))
    expect(input().props.value).toBe('4')
    act(() => view!.unmount())
  })

  it('distinguishes a nullable blank and an advisory bound', () => {
    const onValueChange = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <NullableNumberField label="Observed" value={4} onValueChange={onValueChange} max={10} clampOn="never" />,
      )
    })
    const input = () => view!.root.findByType('input')
    act(() => input().props.onChange({ target: { value: '' } }))
    expect(onValueChange).toHaveBeenLastCalledWith(null)
    act(() => input().props.onChange({ target: { value: '15' } }))
    expect(onValueChange).toHaveBeenLastCalledWith(15)
    act(() => view!.unmount())
  })

  it('defers expensive changes until commit and steps with the keyboard', () => {
    const onValueChange = vi.fn(),
      onCommit = vi.fn(),
      preventDefault = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <NumberField
          label="Threshold"
          value={2}
          onValueChange={onValueChange}
          onCommit={onCommit}
          updateOn="commit"
          stepMode="increment"
          step={0.25}
        />,
      )
    })
    const input = () => view!.root.findByType('input')
    act(() => input().props.onChange({ target: { value: '3' } }))
    act(() => input().props.onKeyDown({ key: 'ArrowUp', preventDefault }))
    expect(preventDefault).toHaveBeenCalled()
    expect(onValueChange).not.toHaveBeenCalled()
    expect(input().props.value).toBe('3.25')
    act(() => input().props.onKeyDown({ key: 'Enter' }))
    expect(onValueChange).toHaveBeenLastCalledWith(3.25)
    expect(onCommit).toHaveBeenCalledTimes(1)
    act(() => input().props.onBlur())
    expect(onCommit).toHaveBeenCalledTimes(1)
    act(() => view!.unmount())
  })

  it('associates help and errors without including a hint button in the label', () => {
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <FormField label="Area" error="Enter an area" hintAction={<button>About area</button>}>
          <input />
        </FormField>,
      )
    })
    const root = view!.root,
      input = root.findByType('input'),
      label = root.findByType('label')
    expect(label.props.htmlFor).toBe(input.props.id)
    expect(root.findByProps({ role: 'alert' }).props.id).toBe(input.props['aria-describedby'])
    expect(input.props['aria-invalid']).toBe(true)
    expect(label.findAllByType('button')).toHaveLength(0)
    act(() => view!.unmount())
  })

  describe('a hint action beside the label', () => {
    // The label line that holds the label and the action (`FieldLabelRow`).
    const rowOf = (root: ReturnType<typeof create>['root']) => root.findByProps({ 'data-field-label-row': '' })
    const actionOf = (root: ReturnType<typeof create>['root']) => root.findByProps({ 'data-field-hint-action': '' })

    it('puts the action right after the label text, outside the label, on a direct input', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <FormField label="Area" hint="In hectares" hintAction={<button>About area</button>}>
            <input />
          </FormField>,
        )
      })
      const root = view!.root,
        input = root.findByType('input'),
        label = root.findByType('label'),
        row = rowOf(root)
      expect(label.props.htmlFor).toBe(input.props.id)
      expect(label.children).toEqual(['Area'])
      expect(label.findAllByType('button')).toHaveLength(0)
      // Label first, then the action, in one row; the input is not in the row.
      expect(row.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['label', 'span'])
      expect(row.children[1]).toBe(actionOf(root))
      expect(actionOf(root).findByType('button').children).toEqual(['About area'])
      expect(row.findAllByType('input')).toHaveLength(0)
      // Positioned by the row, not by the caller: no absolute placement is needed.
      expect(row.props.className).toContain('items-center')
      expect(root.findByProps({ id: input.props['aria-describedby'] }).children).toEqual(['In hectares'])
      act(() => view!.unmount())
    })

    it('keeps a compound control without an id named by its wrapping label', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <FormField label="Checked by" hintAction={<button>About checked by</button>}>
            <span>
              <input />
            </span>
          </FormField>,
        )
      })
      const root = view!.root
      const wrapping = root.findByType('label')
      // The input's name is still the label's text, read from a screen-reader-only copy; the visible text beside the
      // action is hidden from screen readers so it is not read twice.
      expect(wrapping.findByType('input')).toBeTruthy()
      expect(wrapping.findByProps({ className: 'sr-only' }).children).toEqual(['Checked by'])
      expect(wrapping.findAllByType('button')).toHaveLength(0)
      const visible = rowOf(root).findByProps({ 'aria-hidden': 'true' })
      expect(visible.children).toEqual(['Checked by'])
      expect(rowOf(root).findByType('button').children).toEqual(['About checked by'])
      act(() => view!.unmount())
    })

    it('names a group by the label in its row', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <FormField label="Range" group hintAction={<button>About range</button>}>
            <input />
            <input />
          </FormField>,
        )
      })
      const root = view!.root,
        group = root.findByProps({ role: 'group' })
      expect(root.findByProps({ id: group.props['aria-labelledby'] }).children).toEqual(['Range'])
      expect(rowOf(root).findByType('button').children).toEqual(['About range'])
      act(() => view!.unmount())
    })

    it('names a number field by its visible label, with the action outside every label', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <NumberField
            label="Crop factor"
            value={1}
            onValueChange={vi.fn()}
            unit="×"
            hint="1 for full frame"
            fieldClassName="col-span-2"
            hintAction={<button>About the crop factor</button>}
          />,
        )
      })
      const root = view!.root,
        input = root.findByType('input'),
        row = rowOf(root),
        visible = row.findByType('label')
      expect(visible.props.htmlFor).toBe(input.props.id)
      expect(input.props['aria-labelledby']).toBe(visible.props.id)
      expect(visible.children).toEqual(['Crop factor'])
      for (const label of root.findAllByType('label')) expect(label.findAllByType('button')).toHaveLength(0)
      expect(row.children[1]).toBe(actionOf(root))
      // The field keeps its unit, its help and its own classes on the outside box.
      expect(root.findAll((node) => node.children.length === 1 && node.children[0] === '×').length).toBeGreaterThan(0)
      expect(root.findByProps({ id: input.props['aria-describedby'] }).children).toEqual(['1 for full frame'])
      const outer = root.find((node) => node.type === 'div' && String(node.props.className).includes('col-span-2'))
      expect(outer.findAllByProps({ 'data-field-label-row': '' })).toHaveLength(1)
      expect(outer.findByType('input')).toBe(input)
      act(() => view!.unmount())
    })

    it('leaves a caller-given name on a number field alone', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <NullableNumberField
            label="Speed"
            aria-label="Design speed"
            value={null}
            onValueChange={vi.fn()}
            hintAction={<button>About speed</button>}
          />,
        )
      })
      const input = view!.root.findByType('input')
      expect(input.props['aria-label']).toBe('Design speed')
      expect(input.props['aria-labelledby']).toBeUndefined()
      act(() => view!.unmount())
    })

    it("puts a dropdown's action beside its label", () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <SelectField
            label="Eye"
            id="eye"
            value="a"
            onValueChange={vi.fn()}
            hintAction={<button>About the eye</button>}
          >
            <option value="a">A</option>
          </SelectField>,
        )
      })
      const root = view!.root,
        label = rowOf(root).findByType('label')
      expect(label.props.htmlFor).toBe('eye')
      expect(label.findAllByType('button')).toHaveLength(0)
      expect(rowOf(root).children[1]).toBe(actionOf(root))
      act(() => view!.unmount())
    })

    it('draws a field without an action, or with its label hidden, as before', () => {
      let view: ReturnType<typeof create>
      act(() => {
        view = create(
          <NumberField
            label="Station"
            value={2}
            onValueChange={vi.fn()}
            hideLabel
            hintAction={<button>About</button>}
          />,
        )
      })
      expect(view!.root.findAllByProps({ 'data-field-label-row': '' })).toHaveLength(0)
      expect(view!.root.findByType('input').parent?.type).toBe('label')
      expect(view!.root.findAllByType('button')).toHaveLength(0)
      act(() => view!.unmount())
    })
  })

  it('passes select props, option children and explicit label associations to the styled dropdown', () => {
    const change = vi.fn()
    let view: ReturnType<typeof create>
    act(() => {
      view = create(
        <SelectField label="Source" id="source" value="a" onChange={change} disabled hint="Choose a release">
          <option value="a">A</option>
        </SelectField>,
      )
    })
    const select = view!.root.findByType(AppSelect)
    expect(select.props.disabled).toBe(true)
    expect(select.props.id).toBe('source')
    expect(select.props.options).toEqual([expect.objectContaining({ value: 'a', label: 'A' })])
    expect(view!.root.findByType('label').props.htmlFor).toBe('source')
    expect(select.props.triggerAriaDescribedBy).toBe('source-description')
    expect(view!.root.findByType(StyledSelect).props.onChange).toBe(change)
    act(() => view!.unmount())
  })
})
