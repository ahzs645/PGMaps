/**
 * A text field that hands its value over when the person leaves it or presses Enter, not at every
 * key: the stored value is trimmed, and writing it back mid-word would eat the space being typed.
 */
import type { InputHTMLAttributes, KeyboardEvent } from 'react'

type DraftFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'onBlur'> & {
  value: string
  onCommit: (value: string) => void
  multiline?: boolean
}

export function DraftField({ value, onCommit, multiline, required, maxLength, className, ...props }: DraftFieldProps) {
  const commit = (field: HTMLInputElement | HTMLTextAreaElement) => {
    const next = field.value.trim()
    if (required && !next) field.value = value
    else if (next !== value) onCommit(next)
  }
  // A value changed elsewhere (a merge, another tab) starts the field again from it.
  if (multiline)
    return (
      <textarea
        key={value}
        id={props.id}
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        rows={3}
        className={className}
        maxLength={maxLength}
        defaultValue={value}
        onBlur={(event) => commit(event.currentTarget)}
      />
    )
  return (
    <input
      key={value}
      {...props}
      className={className}
      maxLength={maxLength}
      defaultValue={value}
      onBlur={(event) => commit(event.currentTarget)}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}
