import { describe, expect, it } from 'vitest'
import { mapHtmlShell } from './document'

describe('mapHtmlShell', () => {
  const shell = mapHtmlShell(
    { title: 'Parks <b> & "trails"', dark: true, css: '.a{content:"</style><script>x</script>"}' },
    { map: 'TUFQ', engine: 'RU5H', worker: 'V09S' },
  )

  it('writes the title as text', () => {
    expect(shell).toContain('<title>Parks &lt;b&gt; &amp; &quot;trails&quot;</title>')
    expect(shell).not.toContain('Parks <b>')
  })

  it('lets nothing inside a style or script end it early', () => {
    expect(shell.match(/<\/style>/g)).toHaveLength(3)
    expect(shell.match(/<style>/g)).toHaveLength(3)
    const module = shell.slice(shell.indexOf('<script type="module">'))
    expect(module.match(/<\/script>/g)).toHaveLength(1)
  })

  it('asks for no stylesheet or script from anywhere else', () => {
    expect(shell).not.toMatch(/<script[^>]+src=|<link\b|@import/)
    for (const id of ['saved-map', 'saved-engine', 'saved-worker']) expect(shell).toContain(`<script id="${id}"`)
    expect(shell).toContain('data-dark')
  })
})
