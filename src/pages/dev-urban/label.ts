export function readLabel(value: unknown, what: string, length = 100) {
  if (
    !(
      typeof value === 'string' &&
      value.trim().length &&
      value.length <= length &&
      !Array.from(value).some((character) => character.charCodeAt(0) < 32)
    )
  )
    throw new Error(`Use a ${what} between 1 and ${length} characters.`)
  return value.trim()
}
