import { Children, Fragment, createElement, isValidElement, type ReactNode } from 'react'
import type { StyledSelectProps } from './styled-select'

/** The real select never renders a component, so a component of options must fail here, not fill the list. */
function readable(children: ReactNode): ReactNode {
  Children.forEach(children, (child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return
    if (child.type === Fragment || child.type === 'optgroup') readable(child.props.children)
    else if (child.type !== 'option') throw Error('A styled select reads only <option> and <optgroup> elements.')
  })
  return children
}

/**
 * Stands in for `StyledSelect` in tests that render to static markup or without a DOM, where a closed
 * styled menu renders no options: a plain `<select>` with the same props and `<option>` children.
 * Mock the module with it: `vi.mock('@/components/ui/styled-select', async (actual) => ({ ...(await
 * actual()), StyledSelect: StyledSelectTestDouble }))`.
 */
export function StyledSelectTestDouble({
  onChange,
  onValueChange,
  options,
  children,
  contentClassName: _contentClassName,
  placeholder: _placeholder,
  searchable: _searchable,
  searchPlaceholder: _searchPlaceholder,
  triggerRef: _triggerRef,
  ...props
}: StyledSelectProps) {
  return createElement(
    'select',
    {
      ...props,
      onChange: (event: { target: { value: string; name?: string } }) => {
        const target = { value: event.target.value, name: event.target.name ?? props.name ?? '' }
        onChange?.({ target, currentTarget: target })
        onValueChange?.(target.value)
      },
    },
    options?.map((option) => createElement('option', { key: option.value, value: option.value }, option.label)) ??
      readable(children),
  )
}
