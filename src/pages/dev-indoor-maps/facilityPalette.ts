import type { FacilityLevel } from './facilityRoutes'
import { drawingColours, drawnColour, type IndoorLegendEntry } from './presentation'

// Both floor renderers recognise the visitor palette. Keep the use and
// the inspection label independent of the main campus room of that colour.
const colours = drawingColours.rooms
export const washroomColour = '#bce7f1'
// Of their own, as they are turf and red rubber in real materials.
const turfColour = '#a2d9be'
const trackColour = '#e5bab0'
export const facilityUses = {
  lab: [colours.lab, 'Lab'],
  office: [colours.office, 'Office'],
  other: [colours.other, 'Room'],
  washroom: [washroomColour, 'Washroom'],
  gym: [colours.meeting, 'Gymnasium'],
  field: [turfColour, 'Field house'],
  change: [washroomColour, 'Change room'],
  desk: [colours.retail, 'Reception'],
  fitness: [colours.teaching, 'Weight room'],
  clinic: [colours.lab, 'Physiotherapy and sport medicine'],
  court: [colours.meeting, 'Squash court'],
  track: [trackColour, 'Training track'],
} as const

export type FacilityUse = keyof typeof facilityUses

const legend: Record<FacilityLevel, [FacilityUse, string][]> = {
  '11-1': [
    ['lab', 'Labs and research'],
    ['other', 'Other rooms'],
    ['washroom', 'Washrooms'],
  ],
  '11-2': [
    ['office', 'Offices'],
    ['washroom', 'Washrooms'],
  ],
  '14-1': [
    ['field', 'Field house'],
    ['gym', 'Gymnasium'],
    ['change', 'Change rooms'],
  ],
  '14-2': [
    ['desk', 'Reception'],
    ['fitness', 'Fitness and training'],
    ['court', 'Squash courts'],
    ['clinic', 'Physiotherapy and sport medicine'],
    ['office', 'Offices'],
    ['washroom', 'Washrooms'],
  ],
  '14-3': [
    ['track', 'Training track'],
    ['fitness', 'Cardio equipment'],
    ['gym', 'Multipurpose gyms'],
  ],
}

export function facilityLegend(level: string, dark: boolean): IndoorLegendEntry[] {
  if (!Object.prototype.hasOwnProperty.call(legend, level)) return []
  return legend[level as FacilityLevel].map(([use, label]) => ({
    id: 'room-' + use,
    label,
    symbol: 'area',
    colour: drawnColour(facilityUses[use][0], dark),
  }))
}
