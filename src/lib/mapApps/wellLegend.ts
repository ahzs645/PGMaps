export type BcerOrientation = 'horizontal' | 'vertical'
export function wellOrientation(value: string | null): BcerOrientation {
  return (value ?? '').toUpperCase().startsWith('H') ? 'horizontal' : 'vertical'
}
export const BCER_ORIENTATION_BUCKETS: Array<{ id: BcerOrientation; label: string; color: string }> = [
  { id: 'horizontal', label: 'Horizontal', color: '#f97316' },
  { id: 'vertical', label: 'Vertical', color: '#2563eb' },
]
