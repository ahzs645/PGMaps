/**
 * Puts a saved map together as one HTML file: the reader's page (`viewer/`), MapLibre itself and the map's data, all
 * inside it, so it opens from a disk, an email or any web host (`docs/map-html.md`).
 */
import mapCss from 'maplibre-gl/dist/maplibre-gl.css?raw'
import viewerCss from './viewer/viewer.css?raw'
import analysis from './viewer/analysis.js?raw'
import clouds from './viewer/clouds.js?raw'
import grids from './viewer/grids.js?raw'
import page from './viewer/page.js?raw'
import viewer from './viewer/viewer.js?raw'
import { toBase64 } from './collect'
import type { MapHtmlPayload } from './model'

export const MAP_HTML_FILE = { description: 'Web page', extension: 'html', mime: 'text/html' }

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (mark) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[mark]!)

async function packed(content: string | Uint8Array): Promise<string> {
  const stream = new Blob([content as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))
  return toBase64(new Uint8Array(await new Response(stream).arrayBuffer()))
}

/** A file of MapLibre's as published. The source map stays behind: its address means nothing beside a saved page. */
const published = async (file: Promise<{ default: string }>) =>
  packed((await file).default.replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'))

/** The page's scripts as one module: what each takes from the others is already in it. */
export const viewerScript = () =>
  [page, grids, clouds, analysis, viewer]
    .join('\n')
    .replace(/^import [^;]*? from '\.\/[a-z]+\.js'\n/gm, '')
    .replace(/^export (?=const|function)/gm, '')

/** The shell around the packed parts. Kept apart so a test can read it without a browser. */
export function mapHtmlShell(
  { title, dark, css }: Pick<MapHtmlPayload, 'title' | 'dark' | 'css'>,
  parts: { map: string; engine: string; worker: string; data?: string },
): string {
  const store = (id: string, text: string) => `<script id="${id}" type="text/plain">${text}</script>`
  // A stylesheet or a script ends at the first closing tag it holds, wherever that is.
  const style = (text: string) => `<style>${text.replace(/<\/(style)/gi, '<\\/$1')}</style>`
  return `<!doctype html>
<html lang="en"${dark ? ' data-dark' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="generator" content="PGMaps">
<title>${escapeHtml(title)}</title>
${style(mapCss)}
${style(viewerCss)}
${style(css)}
</head>
<body>
<div id="maps">
<div id="map" role="region" aria-label="${escapeHtml(title)}"></div>
</div>
<section id="panel" class="card" aria-label="About this map and its layers">
<button type="button" id="panel-head" aria-controls="panel-body"><h1>${escapeHtml(title)}</h1></button>
<div id="panel-body"></div>
</section>
<section id="legend" class="card" aria-label="Legend" hidden>
<button type="button" id="legend-head" aria-controls="legend-body">Legend</button>
<div id="legend-body"><div id="figures"></div></div>
</section>
<div id="values" class="card" aria-hidden="true" hidden></div>
<div id="measure" class="card" role="group" aria-label="Measure" hidden></div>
<div id="problem" role="alert" hidden></div>
<noscript>This map needs JavaScript. Open the file in a web browser rather than a preview.</noscript>
${store('saved-map', parts.map)}
${store('saved-engine', parts.engine)}
${store('saved-worker', parts.worker)}${parts.data ? `\n${store('saved-data', parts.data)}` : ''}
<script type="module">
${viewerScript().replace(/<\/(script)/gi, '<\\/$1')}
</script>
</body>
</html>
`
}

export async function mapHtmlBlob(payload: MapHtmlPayload): Promise<Blob> {
  const { css, data, ...rest } = payload
  const [map, engine, worker, cells] = await Promise.all([
    packed(JSON.stringify({ ...rest, css: '' })),
    // As text, not by address: the development server rewrites a module it is asked for.
    published(import('maplibre-gl/dist/maplibre-gl.mjs?raw')),
    published(import('maplibre-gl/dist/maplibre-gl-worker.mjs?raw')),
    data.length ? packed(data) : undefined,
  ])
  return new Blob(
    [mapHtmlShell({ title: payload.title, dark: payload.dark, css }, { map, engine, worker, data: cells })],
    {
      type: 'text/html',
    },
  )
}
