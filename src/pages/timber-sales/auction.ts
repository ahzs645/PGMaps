// A user can pin a plain-text copy of one result to the current workspace.
// Retain neither the full page nor bidder identifiers, deposits or losing bids.
export function readAuction(text: string, licence: string) {
  const headings = [...text.matchAll(/Timber Sale Status for\s+([A-Z0-9]+)\b/gi)]
  if (headings.length !== 1 || headings[0][1].toUpperCase() !== licence) {
    throw new Error(`Paste a single Timber Sale Status report for ${licence}, including its heading.`)
  }
  const date = /Auction Date[.:\s]+(?:\w+,\s*)?([a-z]+ \d{1,2}, \d{4})/i.exec(text)?.[1]
  const when = date ? Date.parse(date + ' UTC') : NaN
  if (!Number.isFinite(when)) throw new Error('Include the auction date from the report.')
  const statuses = text.split(/\bStatus:[.\s]*/i).slice(1)
  const status = statuses[0]?.split(/\r?\n|Client Number:/i)[0].trim()
  if (statuses.length !== 1 || !status || !/^[a-z -]+$/i.test(status))
    throw new Error('Only single-status auction reports can be pinned.')
  const award = /^awarded$/i.test(status) && /auction results have been approved/i.test(text)
  const rate = (pattern: RegExp) => {
    const value = pattern.exec(text)?.[1]
    const amount = value ? Number(value.replace(/,/g, '')) : NaN
    return Number.isFinite(amount) ? amount : null
  }
  return {
    date: new Date(when).toISOString().slice(0, 10),
    status,
    volume: rate(/\bVolume:[.\s]*([\d,]+(?:\.\d+)?)\s*\/?m[³3]/i),
    upset: rate(/Upset Rate:[.\s]*\$([\d,]+(?:\.\d+)?)\s*\/m[³3]/i),
    bonus: award ? rate(/Bonus Bid:[.\s]*\$([\d,]+(?:\.\d+)?)\s*\/m[³3]/i) : null,
    winner: award ? /Client Name:\s*([^\n\r]+?)(?=\s*Bonus Bid:|\r?\n|$)/i.exec(text)?.[1]?.trim() : null,
  }
}
export type Auction = ReturnType<typeof readAuction>
