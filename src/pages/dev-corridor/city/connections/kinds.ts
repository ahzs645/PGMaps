/** The Layers rows read from a public service when they are switched on. */
export const connectionKeys = ['services', 'districtEnergy', 'gas'] as const
export type ConnectionKey = (typeof connectionKeys)[number]
