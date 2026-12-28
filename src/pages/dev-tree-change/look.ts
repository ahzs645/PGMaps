import type { Fate } from '@/lib/treeChange/match'

export const FATE_LOOK: Record<Fate, { label: string; one: string; color: string }> = {
  gone: { label: 'Gone', one: 'Gone by', color: '#b2182b' },
  new: { label: 'New, or grown past 3 m', one: 'First seen in', color: '#1b7837' },
  standing: { label: 'Standing in both', one: 'Standing in', color: '#64748b' },
  unclear: { label: 'Cannot tell', one: 'Cannot tell', color: '#7c3aed' },
}
export const heightText = (height: number | null) => (height === null ? 'Not found' : `${height.toFixed(1)} m`)
export const treeName = (number: number) => `Tree ${number}`
