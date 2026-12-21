// Every mounted layer in a band is inserted just before its permanent ceiling.
// Native styles otherwise append a layer whenever its source finishes loading.
export const above = {
  imagery: 'pg-above-imagery',
  shapes: 'pg-above-shapes',
  reference: 'pg-above-reference',
  points: 'pg-above-points',
  pins: 'pg-above-pins',
} as const

export const referenceLine = { 'line-color': '#375673', 'line-width': 1, 'line-opacity': 0.68 } as const
export const referenceHalo = { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.52 } as const
