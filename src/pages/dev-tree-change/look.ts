import type { Fate } from '@/lib/treeChange/match'
import type { Canopy } from '@/lib/treeChange/types'

export const FATE_LOOK: Record<Fate, { label: string; color: string }> = {
  gone: { label: 'Gone', color: '#b2182b' },
  new: { label: 'New, or grown past 3 m', color: '#1b7837' },
  standing: { label: 'Standing in both', color: '#64748b' },
  unclear: { label: 'Cannot tell', color: '#7c3aed' },
}
export type Shading = 'change' | 'cover'
type Step = { color: string; upTo: number; label: string }

/** Points of the land under trees gained less those lost, red for less and green for more. */
export const SHADES: Record<Shading, Step[]> = {
  change: [
    { color: '#b2182b', upTo: -20, label: 'Down 20 points or more' },
    { color: '#ef8a62', upTo: -5, label: 'Down 5 to 20' },
    { color: '#e2e8f0', upTo: 5, label: 'Within 5' },
    { color: '#7fbf7b', upTo: 20, label: 'Up 5 to 20' },
    { color: '#1b7837', upTo: Infinity, label: 'Up 20 or more' },
  ],
  cover: [
    { color: '#f7fcf5', upTo: 10, label: 'Under 10%' },
    { color: '#c7e9c0', upTo: 30, label: '10% to 30%' },
    { color: '#74c476', upTo: 50, label: '30% to 50%' },
    { color: '#238b45', upTo: 70, label: '50% to 70%' },
    { color: '#00441b', upTo: Infinity, label: '70% or more' },
  ],
}
export const heightText = (height: number | null) => (height === null ? 'Not found' : `${height.toFixed(1)} m`)
export const treeName = (number: number) => `Tree ${number}`
export const shareText = (part: number, { looked }: Canopy) =>
  looked ? `${((100 * part) / looked).toFixed(1)}%` : 'Not surveyed'
