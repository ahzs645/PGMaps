/** Human transcription review for the scanned first page. Never a finding of applicability. */
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const ancientForest = 'bc.pg.ancient-forest-ogma.2009'
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const provisions = z
  .array(z.object({ id: z.string().min(1), page: z.literal(1), quotes: z.array(z.string().min(1)).length(2) }))
  .length(3)
const transcription = z.object({ source: z.literal(ancientForest), url: z.url(), provisions })
export function scanPacket(raw: unknown, pdfSha256: string) {
  const { source, url, provisions: rows } = transcription.parse(raw)
  if (rows.map((row) => row.id).join(',') !== '1,2,3') throw Error('Review the changed order structure.')
  return {
    source,
    url,
    pdfSha256: digest.parse(pdfSha256),
    transcriptionSha256: sha(rows),
    provisions: rows,
    reviewedBy: '',
    reviewedOn: '',
    evidenceReference: '',
    confirmedAllSix: false,
  }
}
const review = transcription
  .extend({
    pdfSha256: digest,
    transcriptionSha256: digest,
    reviewedBy: z.string().trim().min(2),
    reviewedOn: z.iso.date(),
    evidenceReference: z.string().trim().min(4),
    confirmedAllSix: z.literal(true),
  })
  .strict()

export function scanProof(raw: unknown, text: unknown, pdfSha256: string, day: string) {
  const parsed = review.safeParse(raw)
  const expected = scanPacket(text, pdfSha256)
  if (
    !parsed.success ||
    parsed.data.reviewedOn > day ||
    parsed.data.reviewedOn < '2009-02-03' ||
    parsed.data.url !== expected.url ||
    parsed.data.pdfSha256 !== expected.pdfSha256 ||
    parsed.data.transcriptionSha256 !== expected.transcriptionSha256 ||
    sha(parsed.data.provisions) !== expected.transcriptionSha256
  )
    throw Error('Missing, invalid or outdated Ancient Forest scan review.')
  return {
    source: expected.source,
    url: expected.url,
    pdfSha256,
    transcriptionSha256: expected.transcriptionSha256,
    reviewSha256: sha(parsed.data),
    reviewedOn: parsed.data.reviewedOn,
  }
}
