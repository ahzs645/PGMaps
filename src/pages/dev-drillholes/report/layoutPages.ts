import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { reportPage } from '@/lib/drillholes/evidence'

/**
 * Word stores a physical PDF page as w:anchor. The pinned layout reader resolves the external
 * relationship alone. Give just that reader complete ARIS URLs. Do not change the saved Word file.
 */
export function withPdfPages(docx: Uint8Array, report: string): Uint8Array {
  const files = unzipSync(docx)
  const main = 'word/document.xml'
  const rels = 'word/_rels/document.xml.rels'
  const targets = new Map<string, string>()
  const xml = strFromU8(files[main]).replace(/<w:hyperlink\b[^>]*>/g, (tag) => {
    const key = tag.match(/\br:id="([^"]+)"/)?.[1]
    const page = tag.match(/\bw:anchor="(page=\d+)"/)?.[1]
    if (!key || !page) return tag
    if (targets.has(key) && targets.get(key) !== page) throw Error('Two source pages share one link.')
    targets.set(key, page)
    return tag.replace(/\s+w:anchor="page=\d+"/, '')
  })
  if (!targets.size) return docx
  const relationships = strFromU8(files[rels]).replace(/<Relationship\b[^>]*>/g, (tag) => {
    const key = tag.match(/\bId="([^"]+)"/)?.[1]
    if (!key || !targets.has(key)) return tag
    const base = tag.match(/\bTarget="([^"]+)"/)?.[1]
    const url = reportPage(report, base + '#' + targets.get(key))
    if (!url) throw Error('Cannot verify an archive page in this report.')
    targets.delete(key)
    return tag.replace(`Target="${base}"`, `Target="${url}"`)
  })
  if (targets.size) throw Error('A source page is missing its Word link.')
  files[main] = strToU8(xml)
  files[rels] = strToU8(relationships)
  return zipSync(files, { level: 0 })
}
