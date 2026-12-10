import { downloadText } from '@/lib/download'
import type { Shape } from '@/lib/geo/albersOverlay'
import { drawParcelComparisonMap } from './parcelComparisonCanvas'
import type { ComparisonSide, ParcelComparison } from './parcelComparison'
import type { ParcelReviewItem } from './parcelReviewEvidence'
import type { BylawLink } from './sources'

const escaped = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const link = ({ label, url }: BylawLink) =>
  /^https?:\/\//i.test(url) ? `<a href="${escaped(url)}">${escaped(label)}</a>` : escaped(label)
const percent = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 1 })
const sqm = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

export function parcelReportHtml(input: {
  address: string
  pid: string | null
  share: string
  comparison: ParcelComparison
  review: ParcelReviewItem[]
  clauses: BylawLink[]
  maps: [string, string]
  madeAt: string
  overlayLabel?: string
}) {
  const { address, pid, share, comparison, review, clauses, maps, madeAt, overlayLabel } = input
  const mapsHtml = [comparison.earlier, comparison.later]
    .map(
      (side, index) =>
        `<figure><h2>${escaped(side.label)}</h2><p>${escaped(side.date)}</p>
      ${maps[index].startsWith('data:image/png;base64,') ? `<img src="${escaped(maps[index])}" alt="Mapped ${index ? 'later' : 'earlier'} parcel outlines">` : ''}
      <figcaption>${escaped(side.parcels.length ? [...new Set(side.zoning.map(({ code }) => code))].join(', ') || 'No mapped zoning found in the selected footprint' : 'No matching or overlapping parcel footprint in this observation. Verify the earlier outline from the registered plan and dated exhibit.')}
      <ul>${side.sources.map((source) => `<li>${link(source)}</li>`).join('')}</ul></figcaption></figure>`,
    )
    .join('')
  const overlapRows = comparison.overlaps
    .map(
      (entry) =>
        `<tr><td>${escaped(entry.earlierLabel)}</td><td>${escaped(entry.laterLabel)}</td><td>${sqm.format(entry.area)} m²</td>
      <td>${percent.format(entry.earlierShare)} / ${percent.format(entry.laterShare)}</td><td>${escaped(entry.basis)}</td></tr>`,
    )
    .join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Parcel review · ${escaped(address)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;color:#162332;margin:2rem auto;max-width:1000px;padding:0 1rem}
h1,h2,h3{line-height:1.2}h2{font-size:1.15rem}figure{margin:0;min-width:0}img{width:100%;border:1px solid #bcc6cf}
.maps{display:grid;grid-template-columns:1fr 1fr;gap:1rem}li{margin:.3rem 0}table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid #bcc6cf;text-align:left;padding:.4rem}a{color:#154780;overflow-wrap:anywhere}
section{margin:1.5rem 0}@media(max-width:560px){.maps{grid-template-columns:1fr}}@media print{body{margin:0}figure{break-inside:avoid}}</style>
<main><h1>${escaped(address || 'Prince George parcel')}</h1>
<p>${pid ? `PID ${escaped(pid)} · ` : ''}Prepared ${escaped(madeAt)} · ${link({ url: share, label: 'Open comparison in PGMaps' })}</p>
<div class="maps">${mapsHtml}</div>
${overlayLabel ? `<p>Dashed outline · ${escaped(overlayLabel)}</p>` : ''}
<section><h2>Mapped overlaps</h2>
<p>Geometry overlaps support parcel research. Confirm legal succession using the registered plan and title records.</p>
${overlapRows ? `<table><thead><tr><th>Earlier footprint</th><th>Later footprint</th><th>Overlap</th><th>Earlier / later share</th><th>Evidence</th></tr></thead><tbody>${overlapRows}</tbody></table>` : '<p>No qualifying overlap in the selected comparison.</p>'}</section>
<section><h2>Bylaw provisions and adopted records</h2><ul>${clauses.map((source) => `<li>${link(source)}</li>`).join('')}</ul></section>
<section><h2>Open review flags</h2>${
    review.length
      ? review
          .map(
            (item) => `<article><h3>${escaped(item.title)}</h3>
${item.details.map((detail) => `<p>${escaped(detail)}</p>`).join('')}
<p><strong>Next evidence</strong> ${escaped(item.nextEvidence)}</p>
<p>${item.sources.map(link).join(' · ')}</p></article>`,
          )
          .join('')
      : '<p>No review flags reported by the available screens.</p>'
  }</section></main></html>`
}

export function downloadParcelReport(
  input: Omit<Parameters<typeof parcelReportHtml>[0], 'maps'>,
  overlay?: Shape | null,
) {
  const extent = [...input.comparison.earlier.parcels, ...input.comparison.later.parcels].map(
    ({ geometry }) => geometry,
  )
  const render = (side: ComparisonSide, highlight?: Shape | null) => {
    const canvas = document.createElement('canvas')
    canvas.width = 620
    canvas.height = 380
    drawParcelComparisonMap(canvas, side, extent, highlight)
    return canvas.toDataURL('image/png')
  }
  downloadText(
    parcelReportHtml({
      ...input,
      maps: [render(input.comparison.earlier), render(input.comparison.later, overlay)],
    }),
    `pgmaps-parcel-${input.pid ?? 'report'}.html`,
    'text/html;charset=utf-8',
  )
}
