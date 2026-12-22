import { useEffect, useState } from 'react'

/** The value once it has stopped changing for `quietMs`, so a slider's drag draws its end, not every step. */
export function useSettled<T>(value: T, quietMs: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), quietMs)
    return () => clearTimeout(timer)
  }, [value, quietMs])
  return settled
}
