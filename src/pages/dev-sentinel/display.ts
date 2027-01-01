import { createScaleLegend, resolvePaletteScale } from '@pgmaps/geo-toolkit/scales'
import { classify, labels, type Sample } from './analysis'

const missingColor = '#adb6bf'
export const swatches = { bare: '#bd5326', mixed: '#f1c36b', green: '#16845f', unknown: missingColor }
export const greenScale = resolvePaletteScale({
  domain: [0, 100],
  colors: ['#b44820', '#e4863c', '#f3d266', '#aacf62', '#42ae71', '#087953'],
  classes: 6,
  missingColor,
})
export const greenLegend = createScaleLegend(greenScale, {
  title: 'Green share of usable months',
  missingLabel: 'Too few months',
})
export const bareScale = resolvePaletteScale({
  domain: [0, 366],
  classes: 6,
  classification: 'manual',
  breaks: [30, 60, 90, 120, 150],
  colors: ['#146d63', '#5bbba4', '#f1df80', '#f6aa56', '#db692c', '#a2381c'],
  missingColor,
})
export const nbrScale = resolvePaletteScale({
  domain: [-0.4, 0.8],
  colors: ['#ac4224', '#e7874d', '#f1cf8e', '#a6ceb0', '#418e80', '#155c55'],
  classes: 6,
  missingColor,
})

export function observation(sample: Sample | undefined, forest: boolean) {
  const state = classify(sample)
  if (!forest || sample?.nbr == null) return { color: swatches[state], label: labels[state] }
  return { color: nbrScale.colorForValue(sample.nbr), label: 'NBR ' + sample.nbr.toFixed(2) }
}
