import { version, type HTMLAttributes } from 'react'

/**
 * Props that make an element inert while `on`, under React 18 and React 19 alike.
 *
 * React 18 does not know `inert`, so it writes an unknown attribute only when the value is a
 * string: `inert: ''` sets it and `inert: true` is dropped with a warning. React 19 knows it as a
 * boolean: `inert: true` sets it and `inert: ''` is dropped, leaving a hidden panel focusable with
 * nothing reported. The props are typed as empty so they spread under either version's types.
 */
const BOOLEAN_INERT = Number(version.split('.')[0]) >= 19

type NoProps = Pick<HTMLAttributes<HTMLElement>, never>

export function inertProps(on: boolean): NoProps {
  if (!on) return {}
  return (BOOLEAN_INERT ? { inert: true } : { inert: '' }) as NoProps
}
