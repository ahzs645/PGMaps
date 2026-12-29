// Manual publication from the repository root. The app serves only the finished PDF.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const source = 'docs/research/stream-planning/connected-drainage.md'
const html = execFileSync('pandoc', ['-f', 'gfm', '-t', 'html5', '--wrap=none', source], { encoding: 'utf8' })
const [intro, ...chapters] = html.split(/(?=<h2 )/)
const topics = [
  'Overview',
  'Terrain',
  'Boundary test',
  'BC practice',
  'Fish evidence',
  'Riparian classes',
  'Fieldwork',
  'Road design',
  'Validation',
  'Preliminary estimates',
  'Project inputs',
  'Rollout',
]
if (chapters.length !== topics.length) throw Error('Review print layout after changing chapters')

const css = `
@page { size: letter; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; font: 11.5pt/1.4 Arial, sans-serif; color: #203641; }
section { width: 8.5in; height: 11in; padding: .41in .60in .36in; display: flex; flex-direction: column; break-after: page }
section:last-child { break-after: auto }
header, footer { display: flex; align-items: center; justify-content: space-between; font-size: 9.5pt; color: #426373 }
header { padding-bottom: 11px; border-bottom: 2px solid #087865; margin-bottom: 23px; font-weight: bold; text-transform: uppercase; letter-spacing: 1.4px }
header b, a, h3 { color: #006958 }
footer { padding-top: 10px; border-top: 1px solid #aec4ca; margin-top: auto }
main { flex: none }
h1,h2,h3 { line-height: 1.12; margin: 0 0 .47em; letter-spacing: -.02em }
h1,h2,strong { color: #123047 }
h1 { font-size: 27pt }
h2 { font-size: 23pt }
h3, section:first-child h2 { font-size: 14.5pt; margin: 1em 0 .42em; color: #006958 }
p, ul, ol { margin: 0 0 .8em }
ul, ol { padding-left: 1.5em }
li { padding-left: .2em; margin-bottom: .65em }
li::marker { font-weight: bold; color: #007463 }
table { width:100%; border-spacing: 0; margin: 1em 0; font-size: .94em; line-height: 1.29; font-variant-numeric: tabular-nums }
td,th { vertical-align: top; text-align: left; padding: .55em .65em; border-bottom: 1px solid #d4e3e6 }
td:first-child { font-weight: bold; color: #14354c }
th { background: #153c51; color: white; font-size: .96em }
tr:nth-child(even) td { background: #f0f6f6 }
blockquote { margin: 1.05em 0; background: #e4f4ee; color: #134b46; border-left: 4px solid #118370; padding: .78em 1em; font-weight: bold }
blockquote p { margin: 0 }
a { text-underline-offset: 2px }
code { font-size: .9em }
main>:last-child { margin-bottom: 0 }
section:nth-child(2) svg { display: block; width: 100%; margin: 1em 0 }
section:nth-child(3) main>p:last-child, section:last-child main>p:last-child { font-size: 9.4pt; color: #426373 }
section:nth-child(6) th { white-space: nowrap }
section:nth-child(7) td:first-child { width: 24% }
section:nth-child(9) td:first-child { width: 23% }
.bar { width: 100%; background: #e2ebef; height: 6px; margin-top: .35em }
.bar span { display:block; height: 100%; background: #15806c }
`
// The schematic illustrates the arithmetic in the opening paragraph of chapter two.
const transfer = `<svg viewBox="0 0 700 102" role="img" aria-label="0.8 hectares from the west plus 0.4 locally gives 1.2 hectares at the road.">
<rect width="700" height="102" fill="#eaf4f0"/>
<path d="M310 0V102" stroke="#74928b" stroke-dasharray="5 4" stroke-width="2"/>
<path d="M564 0L596 102" stroke="#89989b" stroke-width="15"/>
<path d="M564 0L596 102" stroke="#fff" stroke-width="2" stroke-dasharray="6 4"/>
<path d="M22 55 Q77 70 112 54 T204 52 T310 55 Q380 72 466 57 T580 57 L681 64 M350 7 Q385 42 466 57" stroke="#0879a8" stroke-width="5" fill="none"/>
<path d="M298 45L320 57L296 64Z M671 55L691 65L669 72Z" fill="#0879a8"/>
<circle cx="582" cy="57" r="7" fill="#fff" stroke="#153c51" stroke-width="4"/>
<g font-size="15" font-family="Arial" fill="#153c51" font-weight="bold">
<text x="22" y="28">0.8 ha upstream</text><text x="396" y="23">+ 0.4 ha locally</text>
<text x="610" y="26">Road</text><text x="475" y="91">1.2 ha at crossing</text>
<text x="198" y="90" fill="#48645f">Tile boundary</text></g></svg>`

const pages = chapters
  .map(
    (chapter, i) => `<section>
<header><b>PGMaps &nbsp; / &nbsp; Forestry</b><span>${topics[i]}</span></header>
<main>${i === 0 ? intro : ''}${i === 1 ? chapter.replace('</p>', '</p>' + transfer) : chapter}</main>
<footer><span>BC forestry roads &nbsp; / &nbsp; Stream screening &nbsp; · &nbsp; December 2026</span>
<b>${String(i + 1).padStart(2, '0')} &nbsp; / &nbsp; ${chapters.length}</b></footer></section>`,
  )
  .join('')
const browser = await chromium.launch({ executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH })
try {
  const page = await browser.newPage()
  await page.setContent(
    '<title>Stream screening for BC forestry roads | PGMaps</title><style>' + css + '</style>' + pages,
  )
  await page.evaluate(() => {
    // Relative source links are for repository readers. Keep public references clickable.
    for (const a of document.querySelectorAll('a'))
      if (!a.getAttribute('href').startsWith('https://')) a.replaceWith(...a.childNodes)
    const values = [...document.querySelectorAll('section:nth-child(3) tbody td:last-child')]
    const max = Math.max(...values.map((el) => parseFloat(el.textContent)))
    for (const el of values) {
      const pct = (100 * parseFloat(el.textContent)) / max
      el.insertAdjacentHTML('beforeend', '<div class="bar"><span style="width:' + pct + '%"></span></div>')
    }
    for (const section of document.querySelectorAll('section')) {
      const main = section.querySelector('main')
      const footer = section.querySelector('footer')
      const available =
        section.clientHeight -
        parseFloat(getComputedStyle(section).paddingBottom) -
        footer.offsetHeight -
        (main.offsetTop - section.offsetTop) -
        18
      let size = 11.5
      while (main.offsetHeight > available && size > 10) main.style.fontSize = (size -= 0.125) + 'pt'
      if (main.offsetHeight > available)
        throw Error(
          'Shorten ' + section.querySelector('h2').innerText + ' by ' + (main.offsetHeight - available) + ' px',
        )
    }
  })
  await page.pdf({
    path: 'src/pages/dev-streams/reports/Stream-screening-guide.pdf',
    preferCSSPageSize: true,
    printBackground: true,
    tagged: true,
    outline: true,
  })
} finally {
  await browser.close()
}
