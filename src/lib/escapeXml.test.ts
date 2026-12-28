import { describe, expect, it } from 'vitest'
import { DOMParser } from '@xmldom/xmldom'
import { escapeXml } from './escapeXml'

describe('escapeXml', () => {
  it('writes the five marks as entities', () => {
    expect(escapeXml(`R&D <"it's">`)).toBe('R&amp;D &lt;&quot;it&apos;s&quot;&gt;')
  })

  it('leaves out what XML cannot hold and keeps tabs, line ends and every script', () => {
    const vt = String.fromCharCode(0x0b)
    const nul = String.fromCharCode(0)
    expect(escapeXml(`Road${vt} 12${nul}\t\r\nLheidli T’enneh 🌲\ud800`)).toBe('Road 12\t\r\nLheidli T’enneh 🌲')
  })

  it('reads back as it was written', () => {
    const name = `Spur "A" & 'B' <north>`
    const doc = new DOMParser().parseFromString(`<r n="${escapeXml(name)}">${escapeXml(name)}</r>`, 'text/xml')
    expect(doc.documentElement?.getAttribute('n')).toBe(name)
    expect(doc.documentElement?.textContent).toBe(name)
  })

  it('takes a number, and nothing for null and undefined', () => {
    expect([escapeXml(12.5), escapeXml(null), escapeXml(undefined)]).toEqual(['12.5', '', ''])
  })
})
